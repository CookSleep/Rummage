//! 命令行的输出：给人看的本地化文本，以及 `--json`（字段同 `rummage-proto`，带协议版本号 `protocol`）。
//! JSON 把非 ASCII 字符转义为 `\uXXXX`：Windows PowerShell 5.1 按控制台代码页（中文系统为 936）解码外部程序的输出，
//! 直接读取 UTF-8 可能出现乱码，纯 ASCII 在任何代码页下都不变，`ConvertFrom-Json` 再还原原文。
use std::fmt::Write as _;
use std::io;
use std::path::Path;

use chrono::{Local, TimeZone};
use rummage_proto::{
    FileInfo, IndexState, IndexStatus, Language, PROTOCOL_VERSION, PauseReason, RootInfo,
    SearchHit, SegmentPreview, SelftestStatus, SemanticUnavailable,
};
use serde::Serialize;

use crate::manage::{clock, progress_pct};

pub struct Results<'a> {
    pub hits: &'a [SearchHit],
    pub took_ms: u64,
    pub partial: bool,
    pub semantic_unavailable: bool,
    pub unavailable: Option<SemanticUnavailable>,
    /// 没有显示的匹配度较低的结果数；只数核心按数量上限返回的那些，实际可能更多，所以是“至少”
    pub weak_omitted: usize,
    /// 以图搜图
    pub image: bool,
}

pub struct Status<'a> {
    pub core_version: &'a str,
    pub onboarded: bool,
    pub index: &'a IndexStatus,
    pub roots: &'a [RootInfo],
}

/// 非 ASCII 字符写成 `\uXXXX`（超出基本平面的写成代理对），其余同 serde_json 的紧凑格式
struct Ascii;

impl serde_json::ser::Formatter for Ascii {
    fn write_string_fragment<W: ?Sized + io::Write>(
        &mut self,
        w: &mut W,
        fragment: &str,
    ) -> io::Result<()> {
        for c in fragment.chars() {
            if c.is_ascii() {
                w.write_all(&[c as u8])?;
                continue;
            }
            let mut buf = [0u16; 2];
            for u in c.encode_utf16(&mut buf) {
                write!(w, "\\u{u:04x}")?;
            }
        }
        Ok(())
    }
}

pub fn ascii_json(v: &impl Serialize) -> String {
    let mut out = Vec::new();
    let mut ser = serde_json::Serializer::with_formatter(&mut out, Ascii);
    v.serialize(&mut ser)
        .expect("输出的值只含字符串键的映射和可序列化的值，序列化不会失败");
    String::from_utf8(out).expect("非 ASCII 字符都已转义")
}

pub fn kind_label(lang: Language, kind: &str) -> &'static str {
    match kind {
        "document" => lang.text("文档", "Document", "Документ"),
        "image" => lang.text("图片", "Image", "Изображение"),
        "audio" => lang.text("音频", "Audio", "Аудио"),
        "video" => lang.text("视频", "Video", "Видео"),
        _ => lang.text("其他", "Other", "Прочее"),
    }
}

pub fn format_size(lang: Language, bytes: i64) -> String {
    if bytes < 1024 {
        return format!("{bytes} {}", lang.text("B", "B", "Б"));
    }
    let mut v = bytes as f64 / 1024.0;
    let units = if lang == Language::Ru {
        ["КБ", "МБ", "ГБ", "ТБ"]
    } else {
        ["KB", "MB", "GB", "TB"]
    };
    let mut unit = units[0];
    for next in &units[1..] {
        if v < 1024.0 {
            break;
        }
        v /= 1024.0;
        unit = next;
    }
    let size = format!("{v:.1} {unit}");
    if lang == Language::Ru {
        size.replace('.', ",")
    } else {
        size
    }
}

/// 本地日期，形如 2026-01-05
pub(crate) fn format_date(ms: i64) -> String {
    Local
        .timestamp_millis_opt(ms)
        .single()
        .map_or_else(String::new, |t| t.format("%Y-%m-%d").to_string())
}

/// “第 3 页”“第 3–4 页”
fn span(
    lang: Language,
    v: &serde_json::Value,
    start: &str,
    end: &str,
    unit: &str,
    en: &str,
    (ru, plural): (&str, &str),
) -> Option<String> {
    let a = v.get(start)?.as_u64().filter(|n| *n > 0)?;
    Some(match v.get(end).and_then(|e| e.as_u64()) {
        Some(b) if b != a => localized!(
            lang,
            "第 {a}–{b} {unit}",
            "{en}s {a}–{b}",
            "{plural} {a}–{b}"
        ),
        _ => localized!(lang, "第 {a} {unit}", "{en} {a}", "{ru} {a}"),
    })
}

/// 命中位置（同界面 `src/lib/format.ts` 的 `locatorText`），没有可显示的位置时为空
pub fn locator_text(lang: Language, locator_json: &str) -> String {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(locator_json) else {
        return String::new();
    };
    let time = match (
        v.get("start_ms").and_then(|t| t.as_u64()),
        v.get("end_ms").and_then(|t| t.as_u64()),
    ) {
        (Some(a), Some(b)) => Some(format!("{}–{}", clock(a), clock(b))),
        _ => None,
    };
    if let Some(e) = v.get("embed") {
        let what = match e.get("kind").and_then(|k| k.as_str()) {
            Some("image") => lang.text("图片", "Image", "Изображение"),
            Some("audio") => lang.text("音频", "Audio", "Аудио"),
            Some("video") => lang.text("视频", "Video", "Видео"),
            _ => lang.text("内容", "Content", "Содержимое"),
        };
        let at = if let Some(p) = e.get("page").and_then(|p| p.as_u64()) {
            localized!(
                lang,
                "第 {p} 页中的{what}",
                "{what} on page {p}",
                "{what} на странице {p}"
            )
        } else if let Some(p) = e.get("slide").and_then(|p| p.as_u64()) {
            localized!(
                lang,
                "第 {p} 张幻灯片中的{what}",
                "{what} on slide {p}",
                "{what} на слайде {p}"
            )
        } else if let Some(s) = e.get("sheet").and_then(|s| s.as_str()) {
            localized!(
                lang,
                "工作表“{s}”中的{what}",
                "{what} in sheet “{s}”",
                "{what} на листе «{s}»"
            )
        } else {
            localized!(
                lang,
                "文档中的{what}",
                "{what} in the document",
                "{what} в документе"
            )
        };
        return [Some(at), time]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join(" ");
    }
    if let Some(t) = time {
        return t;
    }
    if v.get("region").is_some() {
        return lang
            .text(
                "长图中的一段",
                "Part of a long image",
                "Фрагмент длинного изображения",
            )
            .into();
    }
    let at = span(
        lang,
        &v,
        "page_start",
        "page_end",
        "页",
        "page",
        ("стр.", "стр."),
    )
    .or_else(|| {
        span(
            lang,
            &v,
            "slide_start",
            "slide_end",
            "张幻灯片",
            "slide",
            ("слайд", "слайды"),
        )
    });
    let heading = v
        .get("heading")
        .and_then(|h| h.as_str())
        .filter(|h| !h.is_empty())
        .map(String::from);
    let lines = span(
        lang,
        &v,
        "line_start",
        "line_end",
        "行",
        "line",
        ("строка", "строки"),
    );
    [at, heading, lines]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join(" · ")
}

/// 语义检索不可用时的说明（同界面的 `unavailableText`）
pub(crate) fn unavailable_text(
    lang: Language,
    reason: Option<SemanticUnavailable>,
    image: bool,
) -> &'static str {
    match (reason, image) {
        (Some(SemanticUnavailable::Paused), true) => lang.text(
            "正在检测设备或下载模型（或尚未完成首次设置），完成后才能以图搜图。",
            "Image search is unavailable until Rummage finishes its device check, model download or first-run setup.",
            "Поиск по изображению станет доступен после завершения проверки устройств, загрузки модели или первоначальной настройки.",
        ),
        (Some(SemanticUnavailable::Paused), false) => lang.text(
            "正在检测设备或下载模型（或尚未完成首次设置），完成前只显示文件名或正文中含有搜索词的结果。",
            "Content search is paused (device check, model download or first-run setup in progress); only file-name and exact-word matches are shown.",
            "Поиск по содержимому приостановлен на время проверки устройств, загрузки модели или первоначальной настройки. Показаны только совпадения по имени файла и точные совпадения в тексте.",
        ),
        (Some(SemanticUnavailable::NoModel), true) => lang.text(
            "尚未下载文字模型，无法以图搜图。可在 Rummage 的 设置 → 模型 中下载或导入。",
            "Image search needs the text model, which is not installed (download or import it in Rummage settings → Models).",
            "Для поиска по изображению нужна текстовая модель. Скачайте или импортируйте её в разделе «Настройки → Модели».",
        ),
        (Some(SemanticUnavailable::NoModel), false) => lang.text(
            "尚未下载文字模型，只显示文件名或正文中含有搜索词的结果。可在 Rummage 的 设置 → 模型 中下载或导入。",
            "Content search needs the text model, which is not installed (download or import it in Rummage settings → Models); only file-name and exact-word matches are shown.",
            "Текстовая модель не установлена. Показаны только совпадения по имени файла и точные совпадения в тексте. Скачайте или импортируйте модель в разделе «Настройки → Модели».",
        ),
        (Some(SemanticUnavailable::ImagesOff), true) => lang.text(
            "尚未选择按内容查找图片，无法以图搜图。可在 Rummage 的 设置 → 文件夹 中勾选“图片”。",
            "Image search is off: images are not indexed by content (Rummage settings → Folders → file types).",
            "Поиск по изображению отключён. Включите индексацию изображений в разделе «Настройки → Папки».",
        ),
        (Some(SemanticUnavailable::NoMmproj), true) => lang.text(
            "尚未下载图片与音视频模型，无法以图搜图。可在 Rummage 的 设置 → 模型 中下载或导入。",
            "Image search needs the image/audio/video model, which is not installed (download or import it in Rummage settings → Models).",
            "Для поиска по изображению нужна модель для изображений, аудио и видео. Скачайте или импортируйте её в разделе «Настройки → Модели».",
        ),
        (Some(SemanticUnavailable::QueryTooLong), true) => lang.text(
            "搜索内容过长，请缩短后再试。",
            "The image search description is too long; shorten it and search again.",
            "Описание для поиска по изображению слишком длинное. Сократите его и повторите поиск.",
        ),
        (Some(SemanticUnavailable::QueryTooLong), false) => lang.text(
            "搜索内容过长，只显示文件名或正文中含有搜索词的结果。请缩短后再试。",
            "The query is too long for content search; shorten it and search again. Only file-name and exact-word matches are shown.",
            "Запрос слишком длинный для поиска по содержимому. Показаны только совпадения по имени файла и точные совпадения в тексте. Сократите запрос и повторите поиск.",
        ),
        (_, true) => lang.text(
            "内容识别无法使用，无法以图搜图。请重新启动 Rummage。",
            "Image search is unavailable; ask the user to restart Rummage.",
            "Поиск по изображению недоступен. Перезапустите Rummage.",
        ),
        (_, false) => lang.text(
            "内容识别无法使用，只显示文件名或正文中含有搜索词的结果。",
            "Content search is unavailable; only file-name and exact-word matches are shown.",
            "Поиск по содержимому недоступен. Показаны только совпадения по имени файла и точные совпадения в тексте.",
        ),
    }
}

fn match_text(lang: Language, hit: &SearchHit) -> Vec<&'static str> {
    let mut parts = Vec::new();
    if hit.cosine.is_some() {
        parts.push(lang.text("内容相近", "Similar content", "Похожее содержимое"));
    }
    if hit.name_hit {
        parts.push(lang.text(
            "文件名含搜索词",
            "File name match",
            "Совпадение в имени файла",
        ));
    }
    if !hit.text_segments.is_empty() {
        parts.push(lang.text("正文含搜索词", "Text match", "Совпадение в тексте"));
    }
    parts
}

pub fn search_text(lang: Language, r: &Results) -> String {
    let mut out = String::new();
    if r.semantic_unavailable {
        let _ = writeln!(out, "{}", unavailable_text(lang, r.unavailable, r.image));
    }
    if r.partial {
        out.push_str(lang.text(
            "索引尚未完成，结果可能不完整。\n",
            "Indexing is still in progress. Results may be incomplete.\n",
            "Индексация ещё не завершена. Результаты могут быть неполными.\n",
        ));
    }
    if r.hits.is_empty() {
        out.push_str(lang.text(
            "没有找到相关的文件。",
            "No matching files.",
            "Подходящих файлов не найдено.",
        ));
    } else {
        let _ = write_localized!(
            out,
            lang,
            "找到 {} 个结果：\n",
            "Results: {}\n",
            "Результатов: {}\n",
            r.hits.len()
        );
    }
    for (i, h) in r.hits.iter().enumerate() {
        let mut head = format!("{}. {}  {}", i + 1, h.name, kind_label(lang, &h.kind));
        if let Some(p) = h.match_pct {
            let _ = write_localized!(
                head,
                lang,
                "  匹配度 {p}%",
                "  Match {p}%",
                "  Совпадение: {p}%"
            );
        }
        let _ = write!(out, "\n{head}\n   {}\n", h.path);
        let mut info = vec![
            localized!(
                lang,
                "修改于 {}",
                "Modified {}",
                "Дата изменения: {}",
                format_date(h.mtime)
            ),
            format_size(lang, h.size),
        ];
        if h.missing {
            info.push(
                lang.text("找不到所在的文件夹", "Folder not found", "Папка не найдена")
                    .into(),
            );
        } else if h.offline {
            info.push(
                lang.text("设备未连接", "Device disconnected", "Устройство отключено")
                    .into(),
            );
        } else if h.cloud {
            info.push(
                lang.text("仅在云端", "Cloud only", "Только в облаке")
                    .into(),
            );
        }
        info.extend(match_text(lang, h).into_iter().map(String::from));
        if let Some(s) = &h.snippet {
            info.push(localized!(
                lang,
                "命中 ID {}",
                "Hit ID {}",
                "ID совпадения: {}",
                s.segment_id
            ));
        }
        let _ = write!(out, "   {}", info.join(" · "));
        // 位置单独一行，免得没有匹配度时被看成匹配度
        if let Some(loc) = h
            .segments
            .first()
            .map(|s| locator_text(lang, &s.locator_json))
            && !loc.is_empty()
        {
            let _ = write_localized!(
                out,
                lang,
                "\n   位置：{loc}",
                "\n   Location: {loc}",
                "\n   Расположение: {loc}"
            );
        }
        if let Some(s) = &h.snippet {
            let _ = write_localized!(out, lang, "\n   “{}”", "\n   “{}”", "\n   «{}»", s.text);
        }
        out.push('\n');
    }
    if r.weak_omitted > 0 {
        let _ = write_localized!(
            out,
            lang,
            "\n另有至少 {} 个匹配度较低的结果，加 --include-weak 显示。",
            "\nLower matches omitted: at least {}. Use --include-weak to show them.",
            "\nСкрыто менее точных совпадений: не менее {}. Добавьте --include-weak, чтобы показать их.",
            r.weak_omitted
        );
    }
    out.trim_end().to_string()
}

/// `search --json` 的输出，字段同 `Reply::Results`，另加协议版本与省略的低相关结果数
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SearchOut<'a> {
    protocol: u32,
    hits: &'a [SearchHit],
    took_ms: u64,
    partial: bool,
    semantic_unavailable: bool,
    unavailable: Option<SemanticUnavailable>,
    /// 没有列出的匹配度较低的结果，至少这么多（只数核心按数量上限返回的那些）
    weak_omitted: usize,
}

pub fn search_json(r: &Results) -> String {
    ascii_json(&SearchOut {
        protocol: PROTOCOL_VERSION,
        hits: r.hits,
        took_ms: r.took_ms,
        partial: r.partial,
        semantic_unavailable: r.semantic_unavailable,
        unavailable: r.unavailable,
        weak_omitted: r.weak_omitted,
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportOut<'a> {
    protocol: u32,
    path: &'a Path,
    count: usize,
    partial: bool,
    semantic_unavailable: bool,
    unavailable: Option<SemanticUnavailable>,
    weak_omitted: usize,
}

/// `--output` 保存后输出的说明，提示与结果文本相同
pub fn export_text(lang: Language, r: &Results, path: &Path, json: bool) -> String {
    if json {
        return ascii_json(&ExportOut {
            protocol: PROTOCOL_VERSION,
            path,
            count: r.hits.len(),
            partial: r.partial,
            semantic_unavailable: r.semantic_unavailable,
            unavailable: r.unavailable,
            weak_omitted: r.weak_omitted,
        });
    }
    let mut out = String::new();
    if r.semantic_unavailable {
        let _ = writeln!(out, "{}", unavailable_text(lang, r.unavailable, r.image));
    }
    if r.partial {
        out.push_str(lang.text(
            "索引尚未完成，结果可能不完整。\n",
            "Indexing is still in progress. Results may be incomplete.\n",
            "Индексация ещё не завершена. Результаты могут быть неполными.\n",
        ));
    }
    let _ = write_localized!(
        out,
        lang,
        "已将 {} 个结果保存到 \"{}\"。",
        "Results saved: {}. Output file: \"{}\".",
        "Сохранено результатов: {}. Файл: \"{}\".",
        r.hits.len(),
        path.display()
    );
    if r.weak_omitted > 0 {
        let _ = write_localized!(
            out,
            lang,
            "\n另有至少 {} 个匹配度较低的结果没有保存，加 --include-weak 一并保存。",
            "\nLower matches omitted: at least {}. Use --include-weak to save them.",
            "\nПропущено менее точных совпадений: не менее {}. Добавьте --include-weak, чтобы сохранить их.",
            r.weak_omitted
        );
    }
    out
}

/// `--folder` 不是已索引的文件夹时的错误，列出全部已索引的文件夹
pub fn not_a_root(lang: Language, folder: &Path, roots: &[RootInfo]) -> String {
    if roots.is_empty() {
        return localized!(
            lang,
            "\"{}\" 不是已索引的文件夹。还没有已索引的文件夹，请先在 Rummage 中添加。",
            "\"{}\" is not indexed. Add a folder in Rummage first.",
            "Папка \"{}\" не проиндексирована. Сначала добавьте папку в Rummage.",
            folder.display()
        );
    }
    let list: Vec<_> = roots.iter().map(|r| format!("  {}", r.path)).collect();
    localized!(
        lang,
        "\"{}\" 不是已索引的文件夹。已索引的文件夹：\n{}",
        "\"{}\" is not an indexed folder. Indexed folders:\n{}",
        "Папка \"{}\" не проиндексирована. Проиндексированные папки:\n{}",
        folder.display(),
        list.join("\n")
    )
}

/// `search --folder` 不在任何已索引的文件夹中时的错误，列出全部已索引的文件夹
pub fn not_in_root(lang: Language, folder: &Path, roots: &[RootInfo]) -> String {
    if roots.is_empty() {
        return localized!(
            lang,
            "\"{}\" 不在已索引的文件夹中。还没有已索引的文件夹，请先在 Rummage 中添加。",
            "\"{}\" is outside all indexed folders. Add a folder in Rummage first.",
            "Путь \"{}\" находится вне проиндексированных папок. Сначала добавьте папку в Rummage.",
            folder.display()
        );
    }
    let list: Vec<_> = roots.iter().map(|r| format!("  {}", r.path)).collect();
    localized!(
        lang,
        "\"{}\" 不在已索引的文件夹中。已索引的文件夹：\n{}",
        "\"{}\" is outside all indexed folders. Indexed folders:\n{}",
        "Путь \"{}\" находится вне проиндексированных папок. Проиндексированные папки:\n{}",
        folder.display(),
        list.join("\n")
    )
}

pub(crate) fn pause_text(lang: Language, p: &PauseReason) -> String {
    match p {
        PauseReason::Manual { until: None } => lang.text("已手动暂停", "Paused manually", "Приостановлено вручную").into(),
        PauseReason::Manual { until: Some(t) } => {
            let at = Local
                .timestamp_millis_opt(*t)
                .single()
                .map_or_else(String::new, |t| t.format("%Y-%m-%d %H:%M").to_string());
            localized!(
                lang,
                "已手动暂停，到 {at} 恢复",
                "Paused manually until {at}", "Приостановлено вручную до {at}"
            )
        }
        PauseReason::Sleeping => lang
            .text(
                "系统即将睡眠或刚唤醒，稍后继续",
                "System sleeping or waking up, resuming shortly",
                "Система переходит в спящий режим или выходит из него. Индексация скоро возобновится",
            )
            .into(),
        PauseReason::DiskLow { .. } => lang
            .text("磁盘空间不足，已暂停", "Paused due to low disk space", "Пауза из-за нехватки места на диске")
            .into(),
        PauseReason::Quota => lang
            .text(
                "已达到系统每天 6 小时的后台运行上限",
                "Daily 6-hour background limit reached", "Исчерпан суточный лимит фоновой работы (6 ч)",
            )
            .into(),
        PauseReason::Hot => lang
            .text("手机温度过高，已暂停", "Paused while the phone cools down", "Пауза до остывания телефона")
            .into(),
        PauseReason::Battery => lang
            .text("未接电源，已暂停", "Paused on battery power", "Пауза при работе от батареи")
            .into(),
        PauseReason::LowBattery => lang
            .text("电量低，已暂停", "Paused due to low battery", "Пауза из-за низкого заряда батареи")
            .into(),
        PauseReason::ScreenOn => lang
            .text("屏幕亮着，已暂停", "Paused while the screen is on", "Пауза при включённом экране")
            .into(),
        PauseReason::Fullscreen => lang
            .text(
                "有全屏程序在运行，已暂停",
                "Paused while a full-screen app is running", "Пауза в полноэкранном режиме",
            )
            .into(),
    }
}

/// 剩余时间（同界面的 `formatDuration`）
fn duration_text(lang: Language, sec: u64) -> String {
    if sec < 60 {
        return lang
            .text("不到 1 分钟", "less than a minute", "меньше минуты")
            .into();
    }
    let min = (sec as f64 / 60.0).round() as u64;
    if min < 60 {
        return localized!(lang, "约 {min} 分钟", "about {min} min", "около {min} мин");
    }
    if min < 24 * 60 {
        let m = min % 60;
        return localized!(
            lang,
            "约 {} 小时{}",
            "about {} h{}",
            "около {} ч{}",
            min / 60,
            if m > 0 {
                localized!(lang, " {m} 分钟", " {m} min", " {m} мин")
            } else {
                String::new()
            }
        );
    }
    let h = min / 60 % 24;
    localized!(
        lang,
        "约 {} 天{}",
        "about {} d{}",
        "около {} дн.{}",
        min / 1440,
        if h > 0 {
            localized!(lang, " {h} 小时", " {h} h", " {h} ч")
        } else {
            String::new()
        }
    )
}

pub fn status_text(lang: Language, s: &Status, check: &SelftestStatus) -> String {
    let i = s.index;
    let mut out = format!("Rummage {}\n", s.core_version);
    if !s.onboarded {
        out.push_str(lang.text(
            "尚未完成首次设置，请先打开 Rummage。\n",
            "Open Rummage to finish initial setup.\n",
            "Откройте Rummage, чтобы завершить первоначальную настройку.\n",
        ));
    }
    let state = match i.state {
        IndexState::Idle if i.pending == 0 => {
            lang.text("索引已完成", "Indexing complete", "Индексация завершена").to_string()
        }
        IndexState::Idle | IndexState::Running => lang.text("正在建立索引", "Indexing", "Индексация").to_string(),
        IndexState::NoModel => lang
            .text(
                "缺少文字模型，请在 Rummage 中下载或导入",
                "Text model missing. Download or import it in Rummage",
                "Текстовая модель не установлена. Скачайте или импортируйте её в Rummage",
            )
            .to_string(),
        IndexState::NoMmproj => lang
            .text(
                "缺少图片与音视频模型，请在 Rummage 中下载或导入",
                "Image, audio and video model missing. Download or import it in Rummage",
                "Модель для изображений, аудио и видео не установлена. Скачайте или импортируйте её в Rummage",
            )
            .to_string(),
        // 后面可能接括号，去掉末尾的句号；兜底与界面的 IndexHint 一致
        IndexState::Error => super::messages::index(i, lang)
            .trim_end_matches(['。', '.'])
            .to_string(),
    };
    let _ = write_localized!(
        out,
        lang,
        "状态：{state}",
        "Status: {state}",
        "Состояние: {state}"
    );
    if let Some(p) = &i.paused {
        let _ = write_localized!(out, lang, "（{}）", " ({})", " ({})", pause_text(lang, p));
    }
    let pct = progress_pct(i);
    let _ = write_localized!(
        out,
        lang,
        "\n进度：{} / {}（{pct}%），失败 {}",
        "\nProgress: {} / {} ({pct}%), failed: {}",
        "\nОбработано: {} из {} ({pct}%), ошибок: {}",
        i.done + i.failed,
        i.total,
        i.failed
    );
    if let Some(eta) = i.eta_s {
        let _ = write_localized!(
            out,
            lang,
            "，剩余{}",
            ", {} remaining",
            ", осталось {}",
            duration_text(lang, eta)
        );
    }
    for (kind, c) in &i.by_kind {
        let _ = write!(
            out,
            "\n  {} {} / {}",
            kind_label(lang, kind),
            c.done + c.failed,
            c.total
        );
    }
    if let Some(r) = &i.rebuild {
        let _ = write_localized!(
            out,
            lang,
            "\n按新设置重建：{} / {}",
            "\nRebuilding with new settings: {} / {}",
            "\nПерестроение индекса с новыми настройками: {} из {}",
            r.done,
            r.total
        );
    }
    let _ = write_localized!(
        out,
        lang,
        "\n内容识别设备：{}",
        "\nContent recognition device: {}",
        "\nУстройство распознавания содержимого: {}",
        i.backend
            .as_deref()
            .unwrap_or(lang.text("未启动", "Not started", "Не запущено"))
    );
    super::messages::device_notes(&mut out, check, lang);
    if s.roots.is_empty() {
        out.push_str(lang.text(
            "\n还没有已索引的文件夹，请在 Rummage 中添加。",
            "\nNo indexed folders yet. Add a folder in Rummage.",
            "\nПока нет проиндексированных папок. Добавьте папку в Rummage.",
        ));
        return out;
    }
    out.push_str(lang.text(
        "\n已索引的文件夹：",
        "\nIndexed folders:",
        "\nПроиндексированные папки:",
    ));
    for r in s.roots {
        let note = if r.missing {
            lang.text("找不到文件夹", "Folder not found", "Папка не найдена")
                .to_string()
        } else if r.offline {
            lang.text("设备未连接", "Device disconnected", "Устройство отключено")
                .to_string()
        } else {
            localized!(lang, "{} 个文件", "Files: {}", "Файлов: {}", r.files)
        };
        let _ = write_localized!(
            out,
            lang,
            "\n  {}（{note}）",
            "\n  {} ({note})",
            "\n  {} ({note})",
            r.path
        );
    }
    out
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StatusOut<'a> {
    protocol: u32,
    core_version: &'a str,
    onboarded: bool,
    index: &'a IndexStatus,
    roots: &'a [RootInfo],
}

pub fn status_json(s: &Status) -> String {
    ascii_json(&StatusOut {
        protocol: PROTOCOL_VERSION,
        core_version: s.core_version,
        onboarded: s.onboarded,
        index: s.index,
        roots: s.roots,
    })
}

pub fn context_text(lang: Language, file: Option<&FileInfo>, seg: &SegmentPreview) -> String {
    let mut out = String::new();
    let loc = locator_text(lang, &seg.locator_json);
    if let Some(f) = file {
        out.push_str(&f.name);
        if !loc.is_empty() {
            let _ = write_localized!(out, lang, "（{loc}）", " ({loc})", " ({loc})");
        }
        let _ = write!(out, "\n{}\n", f.path);
    } else if !loc.is_empty() {
        let _ = writeln!(out, "{loc}");
    }
    for (label, text) in [
        (lang.text("前文", "Before", "До совпадения"), &seg.before),
        (lang.text("命中", "Hit", "Совпадение"), &seg.text),
        (lang.text("后文", "After", "После совпадения"), &seg.after),
    ] {
        if let Some(t) = text {
            let _ = write!(out, "\n[{label}]\n{}\n", t.trim());
        }
    }
    out.trim_end().to_string()
}

#[derive(Serialize)]
struct ContextOut<'a> {
    protocol: u32,
    file: Option<&'a FileInfo>,
    segment: &'a SegmentPreview,
}

pub fn context_json(file: Option<&FileInfo>, seg: &SegmentPreview) -> String {
    ascii_json(&ContextOut {
        protocol: PROTOCOL_VERSION,
        file,
        segment: seg,
    })
}
