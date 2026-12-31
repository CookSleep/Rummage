//! 模型下载与断点续传，按仓库核对文件列表，按条目读取 QNN 运行库。
//! - 下载源：Hugging Face（默认）、魔搭或用户填写的与 Hugging Face 兼容的地址；地址钉定仓库提交
//!   （`resolve/<提交>/<文件名>`），仓库、提交与已知哈希表都在 `rummage_embed::space` 与 `npu`。每个文件带自己的仓库与提交
//!   （`Pinned`）：Android 的 LiteRT 模型与分词器在两个仓库中。魔搭上的仓库同名，提交号另记。
//! - 高通 NPU 的 QNN 运行库（`rummage_embed::npu`）从 Maven Central 的 AAR 中取：不下载整个包，按记下的位置用 HTTP Range
//!   先取条目的本地文件头（得到文件名与扩展字段的长度），再取压缩数据，解压（deflate）到 `.part`，核对大小与 SHA-256 后改名。
//!   不走 Hugging Face 的下载源，同样跟随代理设置；文件小（每个不超过约 5 MB），不续传。
//! - 下载前读取钉定提交的文件列表（Hugging Face 为 `/api/models/<仓库>/tree/<提交>` 的 `lfs.oid`，魔搭为
//!   `/api/v1/models/<仓库>/repo/files` 的 `Sha256`）取文件大小与 SHA-256，与已知表核对，不一致时拒绝
//!   （下载源可能不同步或内容被替换，向量空间也按已知哈希计算）；接口不可用（返回错误状态或内容无法解析）时直接用已知表。
//!   连不上下载源时直接报错，不再请求文件。
//! - 已有的文件先核对大小与 SHA-256，正确的跳过，全部正确时不联网（开发版数据目录中已有的模型不会被重新下载或覆盖）。
//! - 断点续传：写入同目录的 `<文件名>.part`；续传前先对已下载的部分计算哈希，再用 HTTP `Range` 请求剩下的部分，
//!   服务器不支持 Range（返回 200），或 206 回复的 Content-Range 起点与已下载的长度不符时，删掉 `.part` 从头下载。完成后核对大小与 SHA-256，通过才改名为正式文件（同一目录内改名，
//!   原子替换），不通过时删除 `.part` 并报错。取消或网络中断时保留 `.part`，下次续传。
use std::fs::{self, File, OpenOptions};
use std::io::{self, ErrorKind, Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use reqwest::header::{CONTENT_RANGE, RANGE};
use reqwest::{Client, StatusCode, Url};
use rummage_embed::npu::{self, QnnEntry};
use rummage_embed::space::ModelFile;
use rummage_proto::ModelTaskPhase;
use sha2::{Digest, Sha256};

use super::files::{hash_file, hex, rename_error, valid, write_error};
use super::{Error, Hub, NetworkError, Pinned, Progress, Reporter};
use crate::proxy::Route;

const USER_AGENT: &str = concat!("rummage/", env!("CARGO_PKG_VERSION"));
const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
/// 读取响应时超过这么久没有收到数据就判为超时
const READ_TIMEOUT: Duration = Duration::from_secs(30);
/// 取消标志的检查间隔
const CANCEL_POLL: Duration = Duration::from_millis(200);

/// 等到取消标志被设置
async fn cancelled(cancel: &AtomicBool) {
    while !cancel.load(Ordering::Relaxed) {
        tokio::time::sleep(CANCEL_POLL).await;
    }
}

/// 下载 `files` 到 `dir`（`<数据目录>\models\<子目录>`），再从 QNN 包中取出 `qnn` 到 `qnn_dir`（见模块说明），
/// 已正确的文件跳过
#[allow(clippy::too_many_arguments)]
pub fn download(
    hub: &Hub,
    files: &[Pinned],
    dir: &Path,
    qnn: &[&'static QnnEntry],
    qnn_dir: &Path,
    route: &Route,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(&Progress),
) -> Result<(), Error> {
    let mut rep = Reporter::new(progress, files.len() + qnn.len());
    let mut todo = Vec::new();
    for (i, f) in files.iter().enumerate() {
        rep.start(ModelTaskPhase::Checking, f.file, i, 0);
        if !valid(&dir.join(f.file.name), f.file, cancel, &mut rep)? {
            todo.push((i, *f));
        }
    }
    let mut qnn_todo = Vec::new();
    for (i, e) in qnn.iter().enumerate() {
        rep.start(ModelTaskPhase::Checking, &e.file, files.len() + i, 0);
        if !valid(&qnn_dir.join(e.file.name), &e.file, cancel, &mut rep)? {
            qnn_todo.push((files.len() + i, *e));
        }
    }
    if todo.is_empty() && qnn_todo.is_empty() {
        return Ok(());
    }
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|err| {
            log::error!("无法创建下载用的运行时：{err}");
            Error::Runtime
        })?;
    rt.block_on(async {
        let builder = Client::builder()
            .user_agent(USER_AGENT)
            .connect_timeout(CONNECT_TIMEOUT)
            .read_timeout(READ_TIMEOUT);
        let client = route
            .apply(builder)
            .and_then(|b| b.build())
            .map_err(|err| {
                log::error!("无法创建下载用的网络客户端：{err}");
                Error::Client
            })?;
        if !todo.is_empty() {
            fs::create_dir_all(dir).map_err(write_error)?;
        }
        // 每个仓库只读一次文件列表
        let mut lists: Vec<(&str, Option<Vec<Remote>>)> = Vec::new();
        for (i, f) in todo {
            let known = lists.iter().position(|(repo, _)| *repo == f.repo);
            let list = match known {
                Some(k) => &lists[k].1,
                None => {
                    rep.start(ModelTaskPhase::Preparing, f.file, i, 0);
                    let info = remote_info(&client, route, hub, &f, cancel).await?;
                    lists.push((f.repo, info));
                    &lists[lists.len() - 1].1
                }
            };
            if let Some(list) = list {
                check_remote(list, f.file)?;
            }
            let url = Url::parse(&hub.file_url(&f)).map_err(|_| Error::InvalidUrl)?;
            let part = dir.join(format!("{}.part", f.file.name));
            fetch(&client, route, &url, f.file, &part, i, cancel, &mut rep).await?;
            fs::rename(&part, dir.join(f.file.name)).map_err(rename_error)?;
        }
        if !qnn_todo.is_empty() {
            fs::create_dir_all(qnn_dir).map_err(write_error)?;
        }
        for (i, e) in qnn_todo {
            let part = qnn_dir.join(format!("{}.part", e.file.name));
            fetch_qnn(&client, route, e, &part, i, cancel, &mut rep).await?;
            fs::rename(&part, qnn_dir.join(e.file.name)).map_err(rename_error)?;
        }
        Ok(())
    })
}

/// 用 HTTP Range 取 `[start, start + len)`；须回 206 且起点相符
async fn range(
    client: &Client,
    url: &Url,
    proxied: bool,
    start: u64,
    len: u64,
    cancel: &AtomicBool,
) -> Result<Vec<u8>, Error> {
    let req = client
        .get(url.clone())
        .header(RANGE, format!("bytes={start}-{}", start + len - 1));
    let resp = tokio::select! {
        r = req.send() => r.map_err(|err| net_error(&err, proxied))?,
        () = cancelled(cancel) => return Err(Error::Cancelled),
    };
    let status = resp.status();
    if !status.is_success() {
        log::warn!("下载 NPU 运行库时 Maven Central 返回 {status}");
        return Err(status_error(status));
    }
    if status != StatusCode::PARTIAL_CONTENT || range_start(&resp) != Some(start) {
        log::warn!("下载 NPU 运行库时 Maven Central 没有按请求返回部分内容（{status}）。");
        return Err(Error::QnnRange);
    }
    let body = tokio::select! {
        b = resp.bytes() => b.map_err(|err| net_error(&err, proxied))?,
        () = cancelled(cancel) => return Err(Error::Cancelled),
    };
    if body.len() as u64 != len {
        return Err(Error::QnnInterrupted);
    }
    Ok(body.to_vec())
}

/// 从 QNN 包中取出一个条目，解压到 `part` 并核对（见模块说明）
async fn fetch_qnn(
    client: &Client,
    route: &Route,
    entry: &'static QnnEntry,
    part: &Path,
    index: usize,
    cancel: &AtomicBool,
    rep: &mut Reporter<'_>,
) -> Result<(), Error> {
    let url = Url::parse(npu::QNN_URL).expect("内置的地址格式正确");
    let proxied = route.proxies(&url);
    rep.start(ModelTaskPhase::Downloading, &entry.file, index, 0);
    // 本地文件头 30 字节：签名、……、文件名长度（26）、扩展字段长度（28）
    let head = range(client, &url, proxied, entry.offset, 30, cancel).await?;
    let le16 = |i: usize| u64::from(u16::from_le_bytes([head[i], head[i + 1]]));
    if head[..4] != *b"PK\x03\x04" {
        log::warn!("QNN 包中 {} 的位置不是本地文件头。", entry.file.name);
        return Err(Error::QnnHeader);
    }
    let data = entry.offset + 30 + le16(26) + le16(28);
    let packed = range(client, &url, proxied, data, entry.compressed, cancel).await?;
    rep.advance(entry.file.size / 2);
    let mut raw = Vec::with_capacity(entry.file.size as usize);
    flate2::read::DeflateDecoder::new(&packed[..])
        .take(entry.file.size + 1)
        .read_to_end(&mut raw)
        .map_err(|err| {
            log::warn!("无法解压 QNN 包中的 {}：{err}", entry.file.name);
            Error::QnnCorrupt
        })?;
    if raw.len() as u64 != entry.file.size || hex(&Sha256::digest(&raw)) != entry.file.sha256 {
        return Err(Error::QnnChecksum(entry.file.name));
    }
    let mut out = File::create(part).map_err(write_error)?;
    out.write_all(&raw).map_err(write_error)?;
    out.sync_all().map_err(write_error)?;
    rep.advance(entry.file.size);
    Ok(())
}

/// 文件列表接口中的一项：(路径, 大小, SHA-256)
type Remote = (String, u64, String);

/// 读取钉定提交的文件列表。`Ok(None)`：接口不可用（错误状态、内容无法解析），改用已知表；连不上下载源时返回错误
async fn remote_info(
    client: &Client,
    route: &Route,
    hub: &Hub,
    pinned: &Pinned,
    cancel: &AtomicBool,
) -> Result<Option<Vec<Remote>>, Error> {
    let Ok(url) = Url::parse(&hub.list_url(pinned)) else {
        return Err(Error::InvalidUrl);
    };
    let send = async {
        let resp = client.get(url.clone()).send().await?;
        if !resp.status().is_success() {
            log::warn!(
                "下载源的文件列表接口返回 {}，改用内置的文件信息。",
                resp.status()
            );
            return Ok(None);
        }
        resp.bytes().await.map(Some)
    };
    let body = tokio::select! {
        r = send => r.map_err(|err| net_error(&err, route.proxies(&url)))?,
        () = cancelled(cancel) => return Err(Error::Cancelled),
    };
    let Some(body) = body else {
        return Ok(None);
    };
    let list = serde_json::from_slice::<serde_json::Value>(&body)
        .ok()
        .and_then(|v| match hub {
            Hub::HuggingFace(_) => {
                let list = v.as_array()?.iter().filter_map(|e| {
                    // 非 LFS 的小文件没有 lfs 字段，跳过
                    let lfs = e.get("lfs")?;
                    Some((
                        e.get("path")?.as_str()?.to_string(),
                        lfs.get("size")?.as_u64()?,
                        lfs.get("oid")?.as_str()?.to_lowercase(),
                    ))
                });
                Some(list.collect::<Vec<_>>())
            }
            // 出错时以 `Code` 为准；目录项的 `Sha256` 为空，跳过
            Hub::ModelScope(_) => {
                if v.get("Code")?.as_u64()? != 200 {
                    return None;
                }
                let files = v.get("Data")?.get("Files")?.as_array()?;
                let list = files.iter().filter_map(|e| {
                    let sha = e.get("Sha256")?.as_str().filter(|s| !s.is_empty())?;
                    Some((
                        e.get("Path")?.as_str()?.to_string(),
                        e.get("Size")?.as_u64()?,
                        sha.to_lowercase(),
                    ))
                });
                Some(list.collect::<Vec<_>>())
            }
        });
    if list.is_none() {
        log::warn!("无法解析下载源的文件列表，改用内置的文件信息。");
    }
    Ok(list)
}

/// 下载源列出的文件信息须与已知表一致
fn check_remote(list: &[Remote], file: &ModelFile) -> Result<(), Error> {
    match list.iter().find(|(path, _, _)| path == file.name) {
        Some((_, size, sha)) if *size != file.size || sha != file.sha256 => {
            log::warn!(
                "下载源列出的 {} 为 {size} 字节、SHA-256 {sha}，与内置记录不一致。",
                file.name
            );
            Err(Error::RemoteMismatch(file.name))
        }
        Some(_) => Ok(()),
        None => {
            log::warn!(
                "下载源的文件列表中没有 {}，按内置的文件信息校验。",
                file.name
            );
            Ok(())
        }
    }
}

/// 206 回复中 Content-Range 的起点
fn range_start(resp: &reqwest::Response) -> Option<u64> {
    let v = resp.headers().get(CONTENT_RANGE)?.to_str().ok()?;
    v.strip_prefix("bytes ")?.split('-').next()?.parse().ok()
}

/// 下载一个文件到 `part`，续传已有的部分；完成并校验通过后返回，`.part` 由调用方改名
#[allow(clippy::too_many_arguments)]
async fn fetch(
    client: &Client,
    route: &Route,
    url: &Url,
    file: &'static ModelFile,
    part: &Path,
    index: usize,
    cancel: &AtomicBool,
    rep: &mut Reporter<'_>,
) -> Result<(), Error> {
    let proxied = route.proxies(url);
    let mut have = fs::metadata(part).map_or(0, |m| m.len());
    if have > file.size {
        fs::remove_file(part).map_err(write_error)?;
        have = 0;
    }
    let mut hasher = Sha256::new();
    if have > 0 {
        rep.start(ModelTaskPhase::Checking, file, index, 0);
        (hasher, have) = hash_file(part, cancel, rep)?;
    }
    if have < file.size {
        // 续传的回复不对时删掉 `.part` 再从头请求一次；从头请求时不带 Range，最多再循环一次
        let mut resp = loop {
            let mut req = client.get(url.clone());
            if have > 0 {
                req = req.header(RANGE, format!("bytes={have}-"));
            }
            let resp = tokio::select! {
                r = req.send() => r.map_err(|err| net_error(&err, proxied))?,
                () = cancelled(cancel) => return Err(Error::Cancelled),
            };
            let status = resp.status();
            // 已下载的部分无效（文件在服务器上变了）：删掉，下次从头下载
            if status == StatusCode::RANGE_NOT_SATISFIABLE {
                fs::remove_file(part).map_err(write_error)?;
                return Err(Error::RangeNotSupported);
            }
            if !status.is_success() {
                log::warn!("下载 {} 时下载源返回 {status}", file.name);
                return Err(status_error(status));
            }
            if status == StatusCode::PARTIAL_CONTENT && range_start(&resp) != Some(have) {
                if have == 0 {
                    log::warn!("下载 {} 时下载源返回了没有请求过的部分内容。", file.name);
                    return Err(Error::InvalidRange);
                }
                log::warn!(
                    "下载源返回的续传位置与已下载的 {have} 字节不符，从头下载 {}。",
                    file.name
                );
                drop(resp);
                fs::remove_file(part).map_err(write_error)?;
                have = 0;
                hasher = Sha256::new();
                continue;
            }
            break resp;
        };
        let resume = have > 0 && resp.status() == StatusCode::PARTIAL_CONTENT;
        let mut out = if resume {
            OpenOptions::new().append(true).open(part)
        } else {
            have = 0;
            hasher = Sha256::new();
            File::create(part)
        }
        .map_err(write_error)?;
        rep.start(ModelTaskPhase::Downloading, file, index, have);
        loop {
            let chunk = tokio::select! {
                c = resp.chunk() => c.map_err(|err| net_error(&err, proxied))?,
                () = cancelled(cancel) => return Err(Error::Cancelled),
            };
            let Some(chunk) = chunk else {
                break;
            };
            if have + chunk.len() as u64 > file.size {
                drop(out);
                fs::remove_file(part).map_err(write_error)?;
                return Err(Error::TooLarge(file.name));
            }
            out.write_all(&chunk).map_err(write_error)?;
            hasher.update(&chunk);
            have += chunk.len() as u64;
            rep.advance(have);
        }
        out.sync_all().map_err(write_error)?;
    }
    if have != file.size {
        return Err(Error::Incomplete {
            file: file.name,
            have,
            size: file.size,
        });
    }
    if hex(&hasher.finalize()) != file.sha256 {
        fs::remove_file(part).map_err(write_error)?;
        return Err(Error::Checksum(file.name));
    }
    Ok(())
}

pub(super) fn status_error(status: StatusCode) -> Error {
    let code = status.as_u16();
    match code {
        404 => Error::NotFound,
        401 | 403 => Error::Forbidden(code),
        407 => Error::ProxyAuth,
        429 => Error::RateLimited,
        500..=599 => Error::Server(code),
        _ => Error::Http(code),
    }
}

/// 网络错误的分类。`proxied` 为这次请求经过自定义代理；
/// 跟随系统时不知道是否经过代理，只能从 reqwest 的隧道错误判断
fn net_error(err: &reqwest::Error, proxied: bool) -> Error {
    let mut chain = err.to_string();
    let mut kind = None;
    let mut code = None;
    let mut source = std::error::Error::source(err);
    while let Some(e) = source {
        chain.push_str(": ");
        chain.push_str(&e.to_string());
        if let Some(io) = e.downcast_ref::<io::Error>() {
            kind = kind.or(Some(io.kind()));
            code = code.or(io.raw_os_error());
        }
        source = e.source();
    }
    log::warn!("下载模型时网络出错：{chain}");
    let lower = chain.to_lowercase();
    let tls = ["certificate", "tls", "handshake", "corrupt message"]
        .iter()
        .any(|s| lower.contains(s));

    let reason = if lower.contains("proxy authorization required") {
        NetworkError::ProxyAuth
    } else if lower.contains("tunnel error: unsuccessful") {
        NetworkError::Tunnel
    } else if lower.contains("tunnel error: failed to create underlying connection")
        || (proxied && err.is_connect() && !tls)
    {
        NetworkError::ProxyConnect
    } else if err.is_timeout() || kind == Some(ErrorKind::TimedOut) {
        NetworkError::Timeout
    } else if lower.contains("dns error") {
        NetworkError::Dns
    } else if kind == Some(ErrorKind::ConnectionRefused) {
        NetworkError::Refused
    } else if matches!(
        kind,
        Some(ErrorKind::ConnectionReset | ErrorKind::ConnectionAborted)
    ) {
        NetworkError::Reset
    } else if lower.contains("connection closed before message completed") {
        NetworkError::Closed
    } else if tls {
        NetworkError::Tls
    } else if err.is_redirect() {
        NetworkError::Redirect
    } else {
        NetworkError::Other
    };
    Error::Network { reason, code }
}
