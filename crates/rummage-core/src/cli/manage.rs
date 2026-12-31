//! 命令行中查看与操作应用的子命令：`folders`、`settings`、`pause`、`resume`、`failed`，
//! 与 MCP 的 `list_folders` 等工具一一对应，判断逻辑见 `crate::manage`。
//! - 文件夹路径的相对路径按本进程的当前目录转成绝对路径；移除、修改时必须是已索引的文件夹（同 `--folder`）。
//! - 添加的校验（必须是存在的本地文件夹、不能与已有的互相包含等）由核心做，与界面添加时一致。
//! - 输出：本地化文本，或 `--json`（带协议版本号 `protocol`，非 ASCII 字符转义，同 `output`）。
#[cfg(test)]
mod tests;

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::fmt::Write as _;
use std::path::{Path, PathBuf};

use chrono::{Local, TimeZone};
use rummage_proto::{
    FailedFile, Group, IndexStatus, Language, PROTOCOL_VERSION, ParamDef, ParamValue, Reply,
    Request, RootInfo, params, whole_drive,
};
use serde::Serialize;

use super::output::{ascii_json, kind_label, pause_text};
use super::{Args, Cmd, Outcome, Session, emit, parse_kinds, unexpected, utf8};
use crate::manage::{
    CONTENT_KINDS, MAX_PAUSE_MIN, current, enabled_kinds, find_root, kind_changes, parse_value,
    progress_pct, range_text, rebuild_kinds, value_text,
};

/// `failed` 最多列出的文件数（最近失败的在前）
const FAILED_SHOWN: u32 = 100;

/// `cmd` 为 `folders`、`settings`、`pause`、`resume` 或 `failed`
pub(super) fn parse(
    lang: Language,
    cmd: &str,
    args: impl IntoIterator<Item = OsString>,
) -> Result<Args, String> {
    let mut args = args.into_iter();
    let mut json = false;
    let mut data_dir = None;
    let mut words = Vec::new();
    let mut kinds: Option<Vec<String>> = None;
    let mut excludes: Option<Vec<String>> = None;
    let mut minutes = None;
    let mut no_exclude = false;
    while let Some(arg) = args.next() {
        let flag = arg.to_string_lossy().into_owned();
        if !flag.starts_with("--") {
            words.push(utf8(lang, arg, lang.text("参数", "argument", "аргумент"))?);
            continue;
        }
        if flag == "--json" {
            json = true;
            continue;
        }
        // 清空排除规则；Windows PowerShell 5.1 不把空字符串参数传给外部程序，`--exclude ""` 在那里用不了
        if flag == "--no-exclude" && cmd == "folders" {
            no_exclude = true;
            excludes.get_or_insert_default();
            continue;
        }
        let known = flag == "--data-dir"
            || (cmd == "folders" && matches!(flag.as_str(), "--types" | "--exclude"))
            || (cmd == "pause" && flag == "--minutes");
        if !known {
            return Err(localized!(
                lang,
                "无法识别的参数：{flag}。",
                "Unknown argument: {flag}.",
                "Неизвестный аргумент: {flag}."
            ));
        }
        let value = args.next().ok_or_else(|| {
            localized!(
                lang,
                "{flag} 后面缺少值。",
                "Missing value for {flag}.",
                "Не указано значение для {flag}."
            )
        })?;
        match flag.as_str() {
            "--data-dir" => data_dir = Some(PathBuf::from(value)),
            "--types" => {
                let all: Vec<_> = CONTENT_KINDS.iter().map(|c| c.0).collect();
                let list = kinds.get_or_insert_default();
                for k in parse_kinds(utf8(lang, value, &flag)?.split([',', '，']), &all).map_err(
                    |k| {
                        localized!(
                            lang,
                            "无法识别的类型“{k}”，可选：{}。",
                            "Unknown type \"{k}\". Choose from {}.",
                            "Неизвестный тип \"{k}\". Допустимые типы: {}.",
                            all.join(lang.text("、", ", ", ", "))
                        )
                    },
                )? {
                    if !list.contains(&k) {
                        list.push(k);
                    }
                }
            }
            "--exclude" => excludes
                .get_or_insert_default()
                .push(utf8(lang, value, &flag)?),
            _ => {
                minutes = Some(
                    utf8(lang, value, &flag)?
                        .trim()
                        .parse()
                        .ok()
                        .filter(|n| (1..=MAX_PAUSE_MIN).contains(n))
                        .ok_or(localized!(
                            lang,
                            "--minutes 应为 1–{MAX_PAUSE_MIN} 的整数。",
                            "--minutes must be an integer from 1 to {MAX_PAUSE_MIN}.",
                            "Для --minutes укажите целое число от 1 до {MAX_PAUSE_MIN}."
                        ))?,
                );
            }
        }
    }
    if kinds.as_ref().is_some_and(|k| k.is_empty()) {
        return Err(lang
            .text(
                "--types 至少给出一种类型。",
                "Give at least one file type with --types.",
                "Укажите хотя бы один тип файлов в --types.",
            )
            .into());
    }
    if no_exclude && excludes.as_ref().is_some_and(|e| !e.is_empty()) {
        return Err(lang
            .text(
                "--no-exclude 与 --exclude 不能同时使用。",
                "--no-exclude and --exclude cannot be used together.",
                "Параметры --no-exclude и --exclude несовместимы.",
            )
            .into());
    }
    let mut words = words.into_iter();
    let sub = words.next();
    let mut path = |what: &str| {
        words.next().map(PathBuf::from).ok_or(localized!(
            lang,
            "folders {what} 需要一个文件夹路径。",
            "folders {what} requires a folder path.",
            "Для folders {what} укажите путь к папке."
        ))
    };
    let setting = |key: &str| {
        params::def(key).ok_or_else(|| {
            localized!(
                lang,
                "没有名为“{key}”的参数，可用 settings 查看全部。",
                "Unknown setting \"{key}\". Run settings to list all keys.",
                "Неизвестный параметр \"{key}\". Команда settings выводит список всех ключей."
            )
        })
    };
    let cmd = match (cmd, sub.as_deref()) {
        ("folders", None) => Cmd::Folders,
        ("folders", Some("add")) => Cmd::AddFolder {
            path: path("add")?,
            kinds: kinds.take(),
            excludes: excludes.take(),
        },
        ("folders", Some("set")) => {
            let path = path("set")?;
            if kinds.is_none() && excludes.is_none() {
                return Err(lang
                    .text(
                        "folders set 需要 --types 或 --exclude。",
                        "folders set requires --types, --exclude or --no-exclude.",
                        "Для folders set укажите --types, --exclude или --no-exclude.",
                    )
                    .into());
            }
            Cmd::SetFolder {
                path,
                kinds: kinds.take(),
                excludes: excludes.take(),
            }
        }
        ("folders", Some("remove")) => Cmd::RemoveFolder(path("remove")?),
        ("settings", None) => Cmd::Settings(None),
        ("settings", Some("set")) => {
            let (Some(key), Some(value)) = (words.next(), words.next()) else {
                return Err(
                    lang.text("settings set 需要参数的键和值，例如 settings set chunk_tokens 256。", "settings set requires a key and a value. Example: settings set chunk_tokens 256.", "Для settings set укажите ключ и значение. Например: settings set chunk_tokens 256.").into(),
                );
            };
            let d = setting(&key)?;
            let value = parse_value(d, &value)
                .and_then(|v| params::validate(&key, &v).ok())
                .ok_or_else(|| {
                    localized!(
                        lang,
                        "“{}”的值应为{}。",
                        "Invalid value for {}. Expected {}.",
                        "Неверное значение параметра «{}». Ожидается {}.",
                        d.text(lang).label,
                        range_text(d, lang)
                    )
                })?;
            Cmd::SetSetting { key, value }
        }
        ("settings", Some(key)) => Cmd::Settings(Some(setting(key)?.key.to_string())),
        ("pause", None) => Cmd::Pause(minutes),
        ("resume", None) => Cmd::Resume,
        ("failed", None) => Cmd::Failed,
        ("failed", Some("retry")) => Cmd::RetryFailed,
        (_, Some(word)) => {
            return Err(localized!(
                lang,
                "无法识别的参数：{word}。",
                "Unknown argument: {word}.",
                "Неизвестный аргумент: {word}."
            ));
        }
        (cmd, None) => unreachable!("main 只把 COMMANDS 中的子命令交给 parse：{cmd}"),
    };
    if let Some(word) = words.next() {
        return Err(localized!(
            lang,
            "无法识别的参数：{word}。",
            "Unknown argument: {word}.",
            "Неизвестный аргумент: {word}."
        ));
    }
    if kinds.is_some() || excludes.is_some() {
        return Err(lang
            .text(
                "--types、--exclude、--no-exclude 只能用于 folders add 与 folders set。",
                "Use --types, --exclude and --no-exclude only with folders add or folders set.",
                "Используйте --types, --exclude и --no-exclude только с folders add или folders set.",
            )
            .into());
    }
    Ok(Args {
        cmd,
        json,
        data_dir,
    })
}

fn absolute(lang: Language, p: &Path) -> Result<String, String> {
    std::path::absolute(p)
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(|_| {
            localized!(
                lang,
                "无法识别路径 \"{}\"。",
                "Invalid path \"{}\".",
                "Неверный путь \"{}\".",
                p.display()
            )
        })
}

/// “文档、图片”；一种都没有时为“无（只按文件名搜索）”
fn kinds_text(lang: Language, kinds: &[&str]) -> String {
    if kinds.is_empty() {
        return lang
            .text(
                "无（只按文件名搜索）",
                "None (file names only)",
                "Нет (поиск только по именам файлов)",
            )
            .into();
    }
    kinds
        .iter()
        .map(|k| kind_label(lang, k))
        .collect::<Vec<_>>()
        .join(lang.text("、", ", ", ", "))
}

fn excludes_text(lang: Language, rules: &[String]) -> String {
    if rules.is_empty() {
        return lang.text("无", "None", "Нет").into();
    }
    rules.join(lang.text("、", ", ", ", "))
}

/// 整个磁盘或存储（`whole_drive`）的提醒
const WHOLE_DRIVE_NOTE: &str = "这是整个磁盘或存储。Rummage 不是为全盘索引设计的，系统与程序文件大多只能按文件名搜索，文件过多会拖慢建立索引和搜索，建议用 folders remove 移除它，只添加需要搜索的文件夹。";

const WHOLE_DRIVE_RU: &str = "Если добавить весь диск, индексация и поиск могут занять больше времени. Большинство системных и программных файлов можно найти только по имени. Удалите диск из индекса командой folders remove и добавьте только нужные папки.";
const WHOLE_DRIVE_EN: &str = "Indexing an entire drive can slow down indexing and search. Most system and program files are searchable by name only. Use folders remove and add only the folders you need.";

pub fn folders_text(
    lang: Language,
    kinds: &[&str],
    roots: &[RootInfo],
    index: Option<&IndexStatus>,
) -> String {
    let mut out = localized!(
        lang,
        "识别内容的文件类型：{}（所有文件夹共用）",
        "Content recognition: {} (all folders)",
        "Распознавание содержимого: {} (для всех папок)",
        kinds_text(lang, kinds)
    );
    if let Some(i) = index {
        let pct = progress_pct(i);
        let _ = write_localized!(
            out,
            lang,
            "\n索引进度：{} / {}（{pct}%），失败 {}",
            "\nIndexing progress: {} / {} ({pct}%), failed: {}",
            "\nХод индексации: {} из {} ({pct}%), ошибок: {}",
            i.done + i.failed,
            i.total,
            i.failed
        );
        if let Some(p) = &i.paused {
            let _ = write_localized!(out, lang, "，{}", ", {}", ", {}", pause_text(lang, p));
        }
    }
    if roots.is_empty() {
        out.push_str(lang.text(
            "\n还没有已索引的文件夹，可用 folders add <文件夹> 添加。",
            "\nNo indexed folders yet. Use folders add <folder>.",
            "\nПока нет проиндексированных папок. Используйте folders add <папка>.",
        ));
        return out;
    }
    out.push_str(lang.text(
        "\n已索引的文件夹：",
        "\nIndexed folders:",
        "\nПроиндексированные папки:",
    ));
    for r in roots {
        let note = if r.missing {
            lang.text("找不到文件夹", "Folder not found", "Папка не найдена")
                .to_string()
        } else if r.offline {
            lang.text("设备未连接", "Device disconnected", "Устройство отключено")
                .to_string()
        } else if r.scanning {
            lang.text("正在统计文件", "Counting files", "Подсчёт файлов")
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
        if !r.excludes.is_empty() {
            let _ = write_localized!(
                out,
                lang,
                "\n    排除：{}",
                "\n    Exclusions: {}",
                "\n    Исключения: {}",
                excludes_text(lang, &r.excludes)
            );
        }
        if whole_drive(&r.path) {
            let _ = write_localized!(
                out,
                lang,
                "\n    注意：{}",
                "\n    Note: {}",
                "\n    Примечание: {}",
                lang.text(WHOLE_DRIVE_NOTE, WHOLE_DRIVE_EN, WHOLE_DRIVE_RU)
            );
        }
    }
    out
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FoldersOut<'a> {
    protocol: u32,
    kinds: &'a [&'a str],
    roots: &'a [RootInfo],
    index: Option<&'a IndexStatus>,
}

/// 操作的结果：一句说明，添加、修改文件夹时附上该文件夹
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DoneOut<'a> {
    protocol: u32,
    message: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    root: Option<&'a RootInfo>,
}

fn done_json(message: &str, root: Option<&RootInfo>) -> String {
    ascii_json(&DoneOut {
        protocol: PROTOCOL_VERSION,
        message,
        root,
    })
}

fn group_text(lang: Language, g: Group) -> &'static str {
    match g {
        Group::Search => lang.text(
            "搜索（修改后立即生效）",
            "Search (applies immediately)",
            "Поиск (изменения вступают в силу сразу)",
        ),
        Group::Index => lang.text("索引", "Indexing", "Индексация"),
        Group::Resource => lang.text(
            "资源占用（修改后立即生效）",
            "Resource use (applies immediately)",
            "Использование ресурсов (изменения вступают в силу сразу)",
        ),
        Group::Advanced => lang.text("高级", "Advanced", "Дополнительно"),
    }
}

fn setting_text(lang: Language, out: &mut String, d: &ParamDef, value: ParamValue) {
    let _ = write_localized!(
        out,
        lang,
        "\n  {} = {}（默认 {}，{}",
        "\n  {} = {} (default {}, {}",
        "\n  {} = {} (по умолчанию {}, {}",
        d.key,
        value_text(d, value, lang),
        value_text(d, (d.default)(), lang),
        range_text(d, lang)
    );
    if d.affects_index {
        let _ = write_localized!(
            out,
            lang,
            "，修改后重建{}的索引",
            ", changing this rebuilds the index for {}",
            ", при изменении индекс перестраивается для следующих типов: {}",
            kinds_text(lang, d.index_kinds)
        );
    }
    let text = d.text(lang);
    let _ = write_localized!(
        out,
        lang,
        "）\n    {}：{}",
        ")\n    {}: {}",
        ")\n    {}: {}",
        text.label,
        text.help
    );
}

/// 全部参数，按分组
pub fn settings_text(lang: Language, values: &BTreeMap<String, ParamValue>) -> String {
    let mut out = String::new();
    for g in [
        Group::Search,
        Group::Index,
        Group::Resource,
        Group::Advanced,
    ] {
        let _ = write!(out, "\n{}", group_text(lang, g));
        for d in params::PARAMS.iter().filter(|d| d.group == g && d.shown()) {
            setting_text(lang, &mut out, d, current(values, d));
        }
        out.push('\n');
    }
    out.trim().to_string()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SettingOut {
    #[serde(flatten)]
    def: params::LocalizedParamDef,
    basis: &'static str,
    value: ParamValue,
}

#[derive(Serialize)]
struct SettingsOut {
    protocol: u32,
    settings: Vec<SettingOut>,
}

fn settings_json(
    lang: Language,
    defs: &[&ParamDef],
    values: &BTreeMap<String, ParamValue>,
) -> String {
    ascii_json(&SettingsOut {
        protocol: PROTOCOL_VERSION,
        settings: defs
            .iter()
            .map(|d| SettingOut {
                def: d.localized(lang),
                basis: d.basis,
                value: current(values, d),
            })
            .collect(),
    })
}

/// 修改参数后的说明；`changed` 为假时值没有变化，`rebuild` 为要重建的种类
pub fn set_text(
    lang: Language,
    d: &ParamDef,
    value: ParamValue,
    changed: bool,
    rebuild: &[&str],
) -> String {
    let shown = value_text(d, value, lang);
    if !changed {
        return localized!(
            lang,
            "{}（{}）已是 {shown}，没有变化。",
            "{} ({}) is already set to {shown}.",
            "Для {} ({}) уже задано значение {shown}.",
            d.key,
            d.text(lang).label
        );
    }
    let mut out = localized!(
        lang,
        "已将 {}（{}）设为 {shown}。",
        "Set {} ({}) to {shown}.",
        "Для {} ({}) задано значение {shown}.",
        d.key,
        d.text(lang).label
    );
    if !rebuild.is_empty() {
        let _ = write_localized!(
            out,
            lang,
            "将按新设置重建{}的索引，重建期间旧索引仍可搜索。",
            " Rummage will rebuild the index for {}. The existing index stays searchable during the rebuild.",
            " Rummage перестроит индекс для следующих типов файлов: {}. Во время перестроения поиск по старому индексу останется доступен.",
            kinds_text(lang, rebuild)
        );
    } else if d.affects_index {
        out.push_str(lang.text(
            "视频识别方式不是“自定义”，此项暂不生效。",
            " This setting only applies in Custom video recognition mode.",
            " Этот параметр действует только в режиме распознавания видео «Пользовательский».",
        ));
    }
    if d.key == "selftest_min_cosine" {
        out.push_str(lang.text(
            "新的通过标准在 Rummage 的 设置 → 设备 中重新检测后生效。",
            " Run the device check again in Settings → Device to apply the new threshold.",
            " Чтобы применить новый порог, повторите проверку в разделе «Настройки → Устройства».",
        ));
    }
    out
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SetOut<'a> {
    protocol: u32,
    key: &'a str,
    value: ParamValue,
    changed: bool,
    rebuild: &'a [&'a str],
    message: &'a str,
}

pub fn failed_text(lang: Language, files: &[FailedFile], total: u64, retryable: u64) -> String {
    if total == 0 {
        return lang
            .text(
                "没有建立索引失败的文件。",
                "No files failed to index.",
                "Ошибок индексации файлов нет.",
            )
            .into();
    }
    let mut out = localized!(
        lang,
        "共 {total} 个文件建立索引失败，其中 {retryable} 个可以重试：",
        "Files that failed to index: {total} ({retryable} can be retried)",
        "Файлов с ошибками индексации: {total}. Доступно для повторной индексации: {retryable}."
    );
    for f in files {
        let _ = write!(out, "\n  {}", f.path);
        if !f.retryable {
            out.push_str(lang.text(
                "（加密文档，不能重试）",
                " (encrypted document, cannot retry)",
                " (документ зашифрован, повторная попытка невозможна)",
            ));
        }
        let _ = write!(out, "\n    {}", super::messages::failure(f, lang));
    }
    if total > files.len() as u64 {
        let _ = write_localized!(
            out,
            lang,
            "\n只列出了最近的 {} 个。",
            "\nShowing the {} most recent.",
            "\nПоказаны последние записи: {}.",
            files.len()
        );
    }
    out
}

#[derive(Serialize)]
struct FailedOut<'a> {
    protocol: u32,
    total: u64,
    retryable: u64,
    files: &'a [FailedFile],
}

async fn params_of(s: &mut Session) -> Result<BTreeMap<String, ParamValue>, String> {
    let Reply::Params { values } = s.request(Request::GetParams).await? else {
        return Err(unexpected(s.lang));
    };
    Ok(values)
}

async fn roots_of(s: &mut Session) -> Result<Vec<RootInfo>, String> {
    let Reply::Roots { roots } = s.request(Request::ListRoots).await? else {
        return Err(unexpected(s.lang));
    };
    Ok(roots)
}

/// 已索引的文件夹；不是时的错误列出全部已索引的文件夹
async fn root_of(s: &mut Session, path: &Path) -> Result<RootInfo, String> {
    let roots = roots_of(s).await?;
    let path = absolute(s.lang, path)?;
    find_root(&roots, &path)
        .cloned()
        .ok_or_else(|| super::output::not_a_root(s.lang, Path::new(&path), &roots))
}

/// 把识别内容的类型改为 `kinds`，返回改后开启的类型
async fn set_kinds(s: &mut Session, kinds: Option<&[String]>) -> Result<Vec<&'static str>, String> {
    let values = params_of(s).await?;
    let Some(kinds) = kinds else {
        return Ok(enabled_kinds(&values));
    };
    for (key, value) in kind_changes(&values, kinds) {
        let body = Request::SetParam {
            key: key.into(),
            value,
        };
        s.request(body).await?;
    }
    Ok(CONTENT_KINDS
        .iter()
        .map(|c| c.0)
        .filter(|k| kinds.iter().any(|w| w == k))
        .collect())
}

fn print(lang: Language, text: &str) -> Result<(), String> {
    emit(text).map_err(|err| {
        localized!(
            lang,
            "无法输出结果：{err}",
            "Could not write output: {err}",
            "Не удалось вывести результат: {err}"
        )
    })
}

pub(super) async fn run(s: &mut Session, cmd: Cmd, json: bool) -> Result<Outcome, String> {
    match cmd {
        Cmd::Folders => {
            let values = params_of(s).await?;
            let roots = roots_of(s).await?;
            // 索引尚未启动时只是没有进度
            let index = match s.request(Request::IndexStatus).await {
                Ok(Reply::Index(i)) => Some(i),
                _ => None,
            };
            let kinds = enabled_kinds(&values);
            print(
                s.lang,
                &if json {
                    ascii_json(&FoldersOut {
                        protocol: PROTOCOL_VERSION,
                        kinds: &kinds,
                        roots: &roots,
                        index: index.as_ref(),
                    })
                } else {
                    folders_text(s.lang, &kinds, &roots, index.as_ref())
                },
            )?;
            Ok(if roots.is_empty() {
                Outcome::Empty
            } else {
                Outcome::Found
            })
        }
        Cmd::AddFolder {
            path,
            kinds,
            excludes,
        } => {
            let body = Request::AddRoot {
                path: absolute(s.lang, &path)?,
                excludes: excludes.unwrap_or_default(),
            };
            // 路径是后台服务规范化后的，搜索的 --folder 要用它
            let Reply::Root { root } = s.request(body).await? else {
                return Err(unexpected(s.lang));
            };
            let kinds = set_kinds(s, kinds.as_deref()).await.map_err(|err| {
                localized!(
                    s.lang,
                    "文件夹已添加，但文件类型未能保存：{err}",
                    "Folder added, but file types could not be saved: {err}",
                    "Папка добавлена, но сохранить типы файлов не удалось: {err}"
                )
            })?;
            let mut msg = localized!(
                s.lang,
                "已添加 {}，正在后台扫描并建立索引。\n排除规则：{}\n识别内容的文件类型：{}（所有文件夹共用）",
                "Added {}. Scanning and indexing in the background.\nExclusions: {}\nContent recognition: {} (all folders)",
                "Добавлена папка {}. Сканирование и индексация выполняются в фоновом режиме.\nИсключения: {}\nРаспознавание содержимого: {} (для всех папок)",
                root.path,
                excludes_text(s.lang, &root.excludes),
                kinds_text(s.lang, &kinds)
            );
            if whole_drive(&root.path) {
                let _ = write_localized!(
                    msg,
                    s.lang,
                    "\n注意：{}",
                    "\nNote: {}",
                    "\nПримечание: {}",
                    s.lang
                        .text(WHOLE_DRIVE_NOTE, WHOLE_DRIVE_EN, WHOLE_DRIVE_RU)
                );
            }
            print(
                s.lang,
                &if json {
                    done_json(&msg, Some(&root))
                } else {
                    msg
                },
            )?;
            Ok(Outcome::Found)
        }
        Cmd::SetFolder {
            path,
            kinds,
            excludes,
        } => {
            let mut root = root_of(s, &path).await?;
            if let Some(excludes) = excludes {
                let body = Request::SetRootExcludes {
                    id: root.id,
                    excludes,
                    skip_nomedia: None,
                };
                s.request(body).await?;
                root = root_of(s, Path::new(&root.path)).await?;
            }
            let kinds = set_kinds(s, kinds.as_deref()).await?;
            let msg = localized!(
                s.lang,
                "已更新 {}，将按新设置重新扫描。\n排除规则：{}\n识别内容的文件类型：{}（所有文件夹共用）",
                "Updated {}. Rummage will rescan with the new settings.\nExclusions: {}\nContent recognition: {} (all folders)",
                "Настройки папки {} обновлены. Rummage повторит сканирование с новыми настройками.\nИсключения: {}\nРаспознавание содержимого: {} (для всех папок)",
                root.path,
                excludes_text(s.lang, &root.excludes),
                kinds_text(s.lang, &kinds)
            );
            print(
                s.lang,
                &if json {
                    done_json(&msg, Some(&root))
                } else {
                    msg
                },
            )?;
            Ok(Outcome::Found)
        }
        Cmd::RemoveFolder(path) => {
            let root = root_of(s, &path).await?;
            s.request(Request::RemoveRoot { id: root.id }).await?;
            let msg = localized!(
                s.lang,
                "已移除 {} 的索引，文件本身没有删除。",
                "Removed {} from the index. All files were kept.",
                "Папка {} удалена из индекса. Все файлы сохранены.",
                root.path
            );
            print(s.lang, &if json { done_json(&msg, None) } else { msg })?;
            Ok(Outcome::Found)
        }
        Cmd::Settings(key) => {
            let values = params_of(s).await?;
            let defs: Vec<&ParamDef> = match &key {
                Some(k) => vec![params::def(k).expect("解析命令时已校验参数名")],
                None => params::PARAMS.iter().filter(|d| d.shown()).collect(),
            };
            let text = if json {
                settings_json(s.lang, &defs, &values)
            } else if key.is_some() {
                let mut out = String::new();
                setting_text(s.lang, &mut out, defs[0], current(&values, defs[0]));
                out.trim_start().to_string()
            } else {
                settings_text(s.lang, &values)
            };
            print(s.lang, &text)?;
            Ok(Outcome::Found)
        }
        Cmd::SetSetting { key, value: parsed } => {
            let d = params::def(&key).expect("解析命令时已校验参数名");
            let before = params_of(s).await?;
            let changed = before.get(d.key) != Some(&parsed);
            let rebuild = rebuild_kinds(d.key, &before, parsed);
            let mut msg = set_text(s.lang, d, parsed, changed, rebuild);
            if changed {
                let body = Request::SetParam {
                    key: key.clone(),
                    value: parsed,
                };
                if let Reply::DoneWithWarning { message, .. } = s.request(body).await? {
                    let _ = write!(
                        msg,
                        "\n{}",
                        s.lang.text(
                            &message,
                            crate::manage::REBUILD_WARNING,
                            crate::manage::REBUILD_WARNING_RU
                        )
                    );
                }
            }
            print(
                s.lang,
                &if json {
                    ascii_json(&SetOut {
                        protocol: PROTOCOL_VERSION,
                        key: d.key,
                        value: parsed,
                        changed,
                        rebuild,
                        message: &msg,
                    })
                } else {
                    msg
                },
            )?;
            Ok(Outcome::Found)
        }
        Cmd::Pause(minutes) => {
            let until = minutes.map(|m| Local::now().timestamp_millis() + i64::from(m) * 60_000);
            s.request(Request::PauseIndexing { until }).await?;
            let msg = match until.and_then(|t| Local.timestamp_millis_opt(t).single()) {
                Some(t) => localized!(s.lang, "已暂停建立索引，到 {} 自动恢复。暂停期间照常可以搜索。", "Indexing paused until {}. Search remains available.", "Индексация приостановлена до {}. Поиск доступен.",
                    t.format("%Y-%m-%d %H:%M")
                ),
                None => {
                    s.lang.text("已暂停建立索引，直到执行 resume 或在 Rummage 中恢复。暂停期间照常可以搜索。", "Indexing paused. Run resume or resume in Rummage. Search remains available.", "Индексация приостановлена. Для продолжения выполните resume или возобновите индексацию в Rummage. Поиск доступен.")
                        .into()
                }
            };
            print(s.lang, &if json { done_json(&msg, None) } else { msg })?;
            Ok(Outcome::Found)
        }
        Cmd::Resume => {
            s.request(Request::ResumeIndexing).await?;
            let msg = s.lang.text("已恢复建立索引。未接电源、全屏或磁盘空间不足时仍会按设置自动暂停。", "Indexing resumed. It may pause automatically on battery power, in full-screen mode or when disk space is low.", "Индексация возобновлена. Она может автоматически приостанавливаться при работе от батареи, в полноэкранном режиме или при нехватке места на диске.");
            print(
                s.lang,
                &if json {
                    done_json(msg, None)
                } else {
                    msg.into()
                },
            )?;
            Ok(Outcome::Found)
        }
        Cmd::Failed => {
            let body = Request::FailedFiles {
                after: None,
                limit: FAILED_SHOWN,
            };
            let Reply::FailedFiles {
                files,
                total,
                retryable,
            } = s.request(body).await?
            else {
                return Err(unexpected(s.lang));
            };
            print(
                s.lang,
                &if json {
                    ascii_json(&FailedOut {
                        protocol: PROTOCOL_VERSION,
                        total,
                        retryable,
                        files: &files,
                    })
                } else {
                    failed_text(s.lang, &files, total, retryable)
                },
            )?;
            Ok(if total == 0 {
                Outcome::Empty
            } else {
                Outcome::Found
            })
        }
        Cmd::RetryFailed => {
            let body = Request::FailedFiles {
                after: None,
                limit: 1,
            };
            let Reply::FailedFiles {
                total, retryable, ..
            } = s.request(body).await?
            else {
                return Err(unexpected(s.lang));
            };
            if retryable > 0 {
                s.request(Request::RetryAllFailed).await?;
            }
            let mut msg = if retryable == 0 {
                s.lang
                    .text(
                        "没有可以重试的失败文件。",
                        "No failed files can be retried.",
                        "Нет файлов, для которых можно повторить индексацию.",
                    )
                    .to_string()
            } else {
                localized!(
                    s.lang,
                    "已将 {retryable} 个失败的文件重新排队建立索引。",
                    "Files queued for another indexing attempt: {retryable}.",
                    "В очередь на повторную индексацию добавлено файлов: {retryable}."
                )
            };
            if total > retryable {
                let _ = write_localized!(
                    msg,
                    s.lang,
                    "另有 {} 个加密文档不能重试。",
                    " Encrypted documents that cannot be retried: {}.",
                    " Зашифрованных документов, для которых повторная попытка невозможна: {}.",
                    total - retryable
                );
            }
            print(s.lang, &if json { done_json(&msg, None) } else { msg })?;
            Ok(if retryable == 0 {
                Outcome::Empty
            } else {
                Outcome::Found
            })
        }
        Cmd::Search(_) | Cmd::Status | Cmd::Context(_) => {
            unreachable!("search、status、context 由 cli::run 处理")
        }
    }
}
