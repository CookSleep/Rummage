//! `media` 协议只接受索引中的 ID 或以图搜图的令牌。`/thumb/<id>?v=<版本>` 是核心生成的缩略图（WebP），地址带文件的修改时间与大小，
//! 内容变了地址就变，因此长期缓存；`/frame/<id>/<毫秒>?v=<版本>` 是视频这一刻的画面、`/crop/<片段 ID>?v=<版本>`
//! 是长图命中那一段的裁剪图，同样由核心生成并缓存；`/image/<id>` 是预览用的原图，不缓存，只提供
//! WebView2 能直接显示的格式，其他格式退回缩略图，非图片文件不提供；`/play/<id>` 是应用内播放的音视频，
//! 只提供 WebView2 能直接播放的格式（`play_mime`），按 HTTP Range 每次读一段。
//! 读取原图与音视频前的占位文件检查与读取在同一个阻塞任务中。
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use rummage_proto::{Reply, Request, params};
use tauri::http::{Response, StatusCode, header};
use tauri::{AppHandle, Manager, Runtime};

use crate::core::{self, file_info, unexpected};
use crate::image_query::ImageTokens;

/// WebView2 能直接显示的图片格式及其 MIME 类型；其他格式预览时退回缩略图
fn web_mime(ext: &str) -> Option<&'static str> {
    Some(match ext {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        _ => return None,
    })
}

/// WebView2 能直接播放的音视频格式及其 MIME 类型；对应前端 `src/lib/media.ts` 的 `PLAYABLE`。
/// mkv、avi、wmv 等不在其中，预览时只显示画面与时间段。`.mov` 多为 H.264，按 MP4 交给 WebView 试播
fn play_mime(ext: &str) -> Option<&'static str> {
    Some(match ext {
        "mp4" | "m4v" | "mov" => "video/mp4",
        "webm" => "video/webm",
        "ogv" => "video/ogg",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "aac" => "audio/aac",
        "wav" => "audio/wav",
        "ogg" | "oga" | "opus" => "audio/ogg",
        "flac" => "audio/flac",
        _ => return None,
    })
}

/// 应用内播放时每次响应的最大字节数：WebView 按需再要后面的部分
const PLAY_CHUNK: u64 = 2 * 1024 * 1024;

/// 解析 `Range: bytes=起-止`（含两端，可省略一端），返回要读的 `[起, 止]`，不超过 `PLAY_CHUNK`；
/// 没有 Range 时从头读。超出文件末尾或写法不支持（多段等）时为空
fn byte_range(range: Option<&str>, len: u64) -> Option<(u64, u64)> {
    let (start, end) = match range {
        None => (0, len.checked_sub(1)?),
        Some(r) => {
            let (a, b) = r.trim().strip_prefix("bytes=")?.split_once('-')?;
            let (a, b) = (a.trim(), b.trim());
            match (a.is_empty(), b.is_empty()) {
                // 最后 n 个字节
                (true, false) => {
                    let n: u64 = b.parse().ok()?;
                    (len.checked_sub(n.min(len))?, len.checked_sub(1)?)
                }
                (false, _) => {
                    let start: u64 = a.parse().ok()?;
                    let end = if b.is_empty() {
                        u64::MAX
                    } else {
                        b.parse().ok()?
                    };
                    (start, end.min(len.checked_sub(1)?))
                }
                (true, true) => return None,
            }
        }
    };
    if start >= len || start > end {
        return None;
    }
    Some((start, end.min(start.saturating_add(PLAY_CHUNK - 1))))
}

/// 读出文件的一段，返回（内容, 起点, 文件长度）；读取前紧接着做占位文件检查。范围不成立时错误为 `None`
fn read_range(path: &Path, range: Option<&str>) -> Result<(Vec<u8>, u64, u64), Option<String>> {
    rummage_index::ensure_local(path).map_err(|err| Some(crate::core::file_error(err).message))?;
    let mut file = std::fs::File::open(path).map_err(|err| {
        Some(crate::i18n::localized!(
            "无法打开：{err}",
            "Could not open the file. {err}",
            "Не удалось открыть файл. {err}"
        ))
    })?;
    let len = file
        .metadata()
        .map_err(|err| {
            Some(crate::i18n::localized!(
                "无法读取大小：{err}",
                "Could not read the file size. {err}",
                "Не удалось определить размер файла. {err}"
            ))
        })?
        .len();
    let (start, end) = byte_range(range, len).ok_or(None)?;
    let mut buf = vec![0; (end - start + 1) as usize];
    file.seek(SeekFrom::Start(start))
        .and_then(|_| file.read_exact(&mut buf))
        .map_err(|err| {
            Some(crate::i18n::localized!(
                "无法读取：{err}",
                "Could not read the file. {err}",
                "Не удалось прочитать файл. {err}"
            ))
        })?;
    Ok((buf, start, len))
}

async fn play<R: Runtime>(
    app: &AppHandle<R>,
    file_id: i64,
    range: Option<String>,
) -> Response<Vec<u8>> {
    let info = match file_info(app, file_id).await {
        Ok(info) => info,
        Err(err) => return not_found(&err.message),
    };
    let mime = match play_mime(&info.ext) {
        Some(m) if matches!(info.kind.as_str(), "audio" | "video") => m,
        _ => {
            return not_found(crate::i18n::t(
                "应用内不能播放这种格式。",
                "This format cannot be played in Rummage.",
                "Rummage не поддерживает воспроизведение этого формата.",
            ));
        }
    };
    if info.missing {
        return not_found(crate::i18n::t(
            "找不到文件所在的文件夹。",
            "The folder containing this file is missing.",
            "Папка с этим файлом не найдена.",
        ));
    }
    if info.offline {
        return not_found(crate::i18n::t(
            "文件所在的设备未连接。",
            "The device containing this file is disconnected.",
            "Устройство с этим файлом отключено.",
        ));
    }
    let res = tauri::async_runtime::spawn_blocking(move || {
        read_range(Path::new(&info.path), range.as_deref())
    })
    .await
    .unwrap_or_else(|err| Err(Some(err.to_string())));
    match res {
        Ok((bytes, start, len)) => Response::builder()
            .status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_TYPE, mime)
            .header(header::ACCEPT_RANGES, "bytes")
            .header(
                header::CONTENT_RANGE,
                format!("bytes {start}-{}/{len}", start + bytes.len() as u64 - 1),
            )
            .header(header::CACHE_CONTROL, "no-store")
            .body(bytes)
            .expect("头都是合法值"),
        Err(None) => Response::builder()
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .body(Vec::new())
            .expect("状态码是合法常量"),
        Err(Some(msg)) => {
            log::debug!("播放 {file_id} 失败：{msg}");
            not_found(&msg)
        }
    }
}

fn not_found(msg: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(StatusCode::NOT_FOUND)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .body(msg.as_bytes().to_vec())
        .expect("状态码与头都是合法常量")
}

/// `cache` 为 `Cache-Control` 的值
fn image(mime: &str, cache: &str, bytes: Vec<u8>) -> Response<Vec<u8>> {
    Response::builder()
        .header(header::CONTENT_TYPE, mime)
        .header(header::CACHE_CONTROL, cache)
        .body(bytes)
        .expect("头都是合法值")
}

/// 在阻塞线程中读取整个文件；`user_file` 为 true 时是用户的文件，读取前紧接着做占位文件检查
async fn read(path: String, user_file: bool) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if user_file {
            rummage_index::ensure_local(Path::new(&path))
                .map_err(|err| crate::core::file_error(err).message)?;
        }
        std::fs::read(&path).map_err(|err| {
            crate::i18n::localized!(
                "无法读取 \"{path}\"：{err}",
                "Could not read \"{path}\". {err}",
                "Не удалось прочитать \"{path}\". {err}"
            )
        })
    })
    .await
    .map_err(|err| err.to_string())?
}

/// 核心生成的缩略图、视频画面帧或长图裁剪图
async fn cached_image<R: Runtime>(app: &AppHandle<R>, body: Request) -> Result<Vec<u8>, String> {
    match core::request(app, body).await {
        Ok(Reply::Thumbnail { path }) => read(path, false).await,
        Ok(other) => Err(unexpected(&other).message),
        Err(err) => Err(err.message),
    }
}

async fn max_image_bytes<R: Runtime>(app: &AppHandle<R>) -> Result<u64, String> {
    match core::request(app, Request::GetParams).await {
        Ok(Reply::Params { values }) => Ok(params::max_image_bytes(&values)),
        Ok(other) => Err(unexpected(&other).message),
        Err(err) => Err(err.message),
    }
}

/// 以图搜图的查询图片，用于搜索框标记的悬停预览；WebView 不能直接显示的格式和超过图片大小上限的不提供
async fn query_image<R: Runtime>(
    app: &AppHandle<R>,
    token: u64,
) -> Result<(&'static str, Vec<u8>), String> {
    let path = app
        .state::<ImageTokens>()
        .path(token)
        .ok_or(crate::i18n::t(
            "这张图片已失效。",
            "This image is no longer available.",
            "Изображение больше недоступно.",
        ))?;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let mime = web_mime(&ext).ok_or(crate::i18n::t(
        "无法预览这种格式的图片。",
        "This image format cannot be previewed.",
        "Предпросмотр изображений этого формата не поддерживается.",
    ))?;
    let size = tokio::fs::metadata(&path)
        .await
        .map_err(|err| {
            crate::i18n::localized!(
                "无法读取大小：{err}",
                "Could not read the file size. {err}",
                "Не удалось определить размер файла. {err}"
            )
        })?
        .len();
    if size > max_image_bytes(app).await? {
        return Err(crate::i18n::t(
            "图片太大，不预览。",
            "This image is too large to preview.",
            "Изображение слишком велико для предпросмотра.",
        )
        .into());
    }
    Ok((mime, read(path.to_string_lossy().into_owned(), true).await?))
}

async fn original<R: Runtime>(
    app: &AppHandle<R>,
    file_id: i64,
) -> Result<(&'static str, Vec<u8>), String> {
    let info = file_info(app, file_id).await.map_err(|err| err.message)?;
    if info.kind != "image" {
        return Err(crate::i18n::t(
            "只能预览图片。",
            "Only images can be previewed.",
            "Предпросмотр доступен только для изображений.",
        )
        .into());
    }
    let thumb = async || {
        let thumb = cached_image(app, Request::Thumbnail { file_id }).await?;
        Ok(("image/webp", thumb))
    };
    let Some(mime) = web_mime(&info.ext) else {
        return thumb().await;
    };
    // 超过图片大小上限的也用缩略图，不把整个大文件经界面送进 WebView
    if info.size.max(0) as u64 > max_image_bytes(app).await? {
        return thumb().await;
    }
    if info.missing {
        return Err(crate::i18n::t(
            "找不到文件所在的文件夹。",
            "The folder containing this file is missing.",
            "Папка с этим файлом не найдена.",
        )
        .into());
    }
    if info.offline {
        return Err(crate::i18n::t(
            "文件所在的设备未连接。",
            "The device containing this file is disconnected.",
            "Устройство с этим файлом отключено.",
        )
        .into());
    }
    Ok((mime, read(info.path, true).await?))
}

/// `media` 协议的地址
#[derive(Debug, PartialEq, Eq)]
enum Route {
    Thumb(i64),
    Image(i64),
    Play(i64),
    /// 文件 ID 与毫秒
    Frame(i64, u64),
    /// 片段 ID
    Crop(i64),
    /// 以图搜图的令牌
    Query(u64),
}

/// 拆出 `/thumb/<文件 ID>`、`/image/<文件 ID>`、`/play/<文件 ID>`、`/frame/<文件 ID>/<毫秒>`、`/crop/<片段 ID>`、`/query/<令牌>`
fn route(path: &str) -> Option<Route> {
    let mut parts = path.strip_prefix('/')?.split('/');
    let name = parts.next()?;
    let id: i64 = parts.next()?.parse().ok()?;
    let ms = parts.next();
    if parts.next().is_some() {
        return None;
    }
    Some(match (name, ms) {
        ("thumb", None) => Route::Thumb(id),
        ("image", None) => Route::Image(id),
        ("play", None) => Route::Play(id),
        ("crop", None) => Route::Crop(id),
        ("query", None) => Route::Query(u64::try_from(id).ok()?),
        ("frame", Some(ms)) => Route::Frame(id, ms.parse().ok()?),
        _ => return None,
    })
}

/// `media` 协议的请求处理；`path` 不含查询串（版本号只用于区分缓存），`range` 为请求的 `Range` 头
pub async fn respond<R: Runtime>(
    app: AppHandle<R>,
    path: String,
    range: Option<String>,
) -> Response<Vec<u8>> {
    // 核心生成的图片地址带版本号，内容变了地址就变
    let forever = |b| ("image/webp", "max-age=31536000, immutable", b);
    let res = match route(&path) {
        Some(Route::Thumb(id)) => cached_image(&app, Request::Thumbnail { file_id: id })
            .await
            .map(forever),
        Some(Route::Frame(id, ms)) => cached_image(&app, Request::VideoFrame { file_id: id, ms })
            .await
            .map(forever),
        Some(Route::Crop(id)) => cached_image(&app, Request::RegionThumb { segment_id: id })
            .await
            .map(forever),
        // 原图的地址只有文件 ID，内容可能变化，不缓存
        Some(Route::Image(id)) => original(&app, id)
            .await
            .map(|(mime, b)| (mime, "no-store", b)),
        // 令牌对应的路径不变，但图片可能被改过
        Some(Route::Query(token)) => query_image(&app, token)
            .await
            .map(|(mime, b)| (mime, "no-store", b)),
        Some(Route::Play(id)) => return play(&app, id, range).await,
        None => {
            return not_found(crate::i18n::t(
                "地址不正确。",
                "Invalid address.",
                "Неверный адрес.",
            ));
        }
    };
    match res {
        Ok((mime, cache, bytes)) => image(mime, cache, bytes),
        Err(msg) => {
            log::debug!("media 协议请求 {path} 失败：{msg}");
            not_found(&msg)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranges() {
        let mb = PLAY_CHUNK;
        assert_eq!(byte_range(None, 100), Some((0, 99)));
        assert_eq!(byte_range(Some("bytes=0-"), 100), Some((0, 99)));
        assert_eq!(byte_range(Some("bytes=10-19"), 100), Some((10, 19)));
        assert_eq!(byte_range(Some("bytes=90-200"), 100), Some((90, 99)));
        assert_eq!(byte_range(Some("bytes=-10"), 100), Some((90, 99)));
        assert_eq!(byte_range(Some("bytes=-500"), 100), Some((0, 99)));
        // 每次最多一段
        assert_eq!(byte_range(Some("bytes=0-"), 10 * mb), Some((0, mb - 1)));
        assert_eq!(byte_range(None, 10 * mb), Some((0, mb - 1)));
        for bad in [
            "bytes=100-",
            "bytes=5-2",
            "bytes=-",
            "bytes=a-",
            "items=0-1",
            "bytes=0-1,5-6",
        ] {
            assert_eq!(byte_range(Some(bad), 100), None, "{bad}");
        }
        assert_eq!(byte_range(None, 0), None);
    }

    #[test]
    fn read_ranges_of_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.mp3");
        std::fs::write(&path, (0u8..100).collect::<Vec<_>>()).unwrap();
        let (bytes, start, len) = read_range(&path, Some("bytes=10-14")).unwrap();
        assert_eq!((bytes, start, len), (vec![10, 11, 12, 13, 14], 10, 100));
        assert!(matches!(read_range(&path, Some("bytes=200-")), Err(None)));
        assert!(matches!(
            read_range(&dir.path().join("无.mp3"), None),
            Err(Some(_))
        ));
    }

    #[test]
    fn playable_formats() {
        assert_eq!(play_mime("mp4"), Some("video/mp4"));
        assert_eq!(play_mime("mp3"), Some("audio/mpeg"));
        assert_eq!(play_mime("mkv"), None);
        assert_eq!(play_mime("avi"), None);
    }

    #[test]
    fn web_formats() {
        assert_eq!(web_mime("jpg"), Some("image/jpeg"));
        assert_eq!(web_mime("avif"), Some("image/avif"));
        assert_eq!(web_mime("heic"), None);
        assert_eq!(web_mime("tif"), None);
    }

    #[test]
    fn media_routes() {
        assert_eq!(route("/thumb/12"), Some(Route::Thumb(12)));
        assert_eq!(route("/image/3"), Some(Route::Image(3)));
        assert_eq!(route("/play/4"), Some(Route::Play(4)));
        assert_eq!(route("/frame/5/192500"), Some(Route::Frame(5, 192_500)));
        assert_eq!(route("/crop/6"), Some(Route::Crop(6)));
        assert_eq!(route("/query/7"), Some(Route::Query(7)));
        for path in [
            "/query/-1",
            "/frame/5",
            "/frame/5/-1",
            "/frame/5/1/2",
            "/thumb/1/2",
            "/play/C:%5Ca.mp4",
            "/",
            "/thumb",
            "/thumb/",
            "/thumb/x",
            "/other/1",
            "/thumb/1/2",
            "/../1",
            "thumb/1",
            "/image/C:%5Ca.jpg",
        ] {
            assert_eq!(route(path), None, "{path}");
        }
    }
}
