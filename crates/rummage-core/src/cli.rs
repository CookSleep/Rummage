//! 命令行子命令 `search`、`status`、`context`，以及查看与操作应用的 `folders`、`settings`、`pause`、`resume`、`failed`
//! （`manage`）：解析参数，连接核心（未运行时拉起，
//! `client::connect_or_start`），发出与界面相同的请求，再按 `output` 输出给人看的文本或 `--json`。
//! - 数据目录：`--data-dir` 指定（必须已有 `index.db`），否则用 `rummage_datadir::locate`（只解析、不迁移）。
//! - 每次运行新建一个 IPC 连接，用完即退出；搜索不计入搜索历史（不发 `AddHistory`）。
//! - `--image` 与 `--folder` 的相对路径按本进程的当前目录转成绝对路径（核心的当前目录不同）。
//!   `--folder` 可重复，每个是已索引的文件夹或其中的子文件夹，由核心定位（`LocateFolder`，不区分大小写），搜索范围取并集。
//! - 日期写成 `YYYY-MM-DD`，按本地时区，`--since` 从当天 0 点起，`--until` 到当天结束，都包含当天。
//! - 退出码：0 有结果或操作成功，1 没有结果（含命中已失效、命中没有文字、没有失败的文件），2 出错（用法错误、
//!   连不上核心、请求被拒绝）。
//! - 不记录日志：本进程不初始化日志，查询文本只出现在发给核心的请求中。
//! - 输出到 stdout 一律经过 `emit`（`emitln!`），读取方关闭管道时按正常结束处理，不像 `println!` 那样 panic。

/// 同 `println!`，但经过 `emit`；输出失败（读取方关闭管道以外的错误）时忽略，与 stdout 不可用时一样
macro_rules! emitln {
    () => {{
        let _ = $crate::cli::emit("");
    }};
    ($($arg:tt)*) => {{
        let _ = $crate::cli::emit(&format!($($arg)*));
    }};
}

macro_rules! localized {
    ($lang:expr, $zh:literal, $en:literal, $ru:literal $(, $arg:expr)* $(,)?) => {
        match $lang {
            rummage_proto::Language::ZhCn => format!($zh $(, $arg)*),
            rummage_proto::Language::En => format!($en $(, $arg)*),
            rummage_proto::Language::Ru => format!($ru $(, $arg)*),
        }
    };
}

/// 中文沿用原始错误消息，其他语言根据结构化原因生成。
macro_rules! translated {
    ($lang:expr, $en:expr, $ru:expr $(,)?) => {
        if $lang == rummage_proto::Language::Ru { $ru } else { $en }
    };
    ($lang:expr, $en:literal, $ru:literal, $($arg:expr),+ $(,)?) => {
        if $lang == rummage_proto::Language::Ru {
            format!($ru, $($arg),+)
        } else {
            format!($en, $($arg),+)
        }
    };
}

macro_rules! write_localized {
    ($out:expr, $lang:expr, $zh:literal, $en:literal, $ru:literal $(, $arg:expr)* $(,)?) => {
        match $lang {
            rummage_proto::Language::ZhCn => write!($out, $zh $(, $arg)*),
            rummage_proto::Language::En => write!($out, $en $(, $arg)*),
            rummage_proto::Language::Ru => write!($out, $ru $(, $arg)*),
        }
    };
}

pub(crate) mod export;
pub(crate) mod language;
mod manage;
pub(crate) mod messages;
pub(crate) mod output;
#[cfg(test)]
mod tests;

use std::ffi::OsString;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use chrono::{Days, Local, NaiveDate, TimeZone};
use rummage_core::client::{self, Client, ConnectError};
use rummage_proto::{Language, ParamKind, ParamValue, Reply, Request, params};

fn bad_output(lang: Language) -> String {
    lang.text(
        "--output 的文件扩展名应为 .csv、.json 或 .txt。",
        "--output requires a .csv, .json or .txt file.",
        "Для --output укажите файл с расширением .csv, .json или .txt.",
    )
    .into()
}

pub(crate) const KINDS: [&str; 5] = ["document", "image", "audio", "video", "other"];

/// 文件类型的英文名，核心的其他类型都记作 `other`（MCP 与导出共用）
pub(crate) fn kind_name(kind: &str) -> &str {
    match kind {
        "document" | "image" | "audio" | "video" => kind,
        _ => "other",
    }
}

/// 文件类型列表（命令行与 MCP 共用）：不区分大小写，跳过空项，去重；有不在 `allowed` 中的类型时返回这一项
pub(crate) fn parse_kinds<'a>(
    items: impl IntoIterator<Item = &'a str>,
    allowed: &[&str],
) -> Result<Vec<String>, String> {
    let mut out: Vec<String> = Vec::new();
    for k in items {
        let k = k.trim().to_lowercase();
        if k.is_empty() {
            continue;
        }
        if !allowed.contains(&k.as_str()) {
            return Err(k);
        }
        if !out.contains(&k) {
            out.push(k);
        }
    }
    Ok(out)
}

/// 参数 `result_limit` 的范围：上限即 `--limit` 的上限；核心不接受低于下限的数量，更少时按下限取回后再截断
pub(crate) fn limit_range() -> (u32, u32) {
    match params::def("result_limit").map(|d| d.kind) {
        Some(ParamKind::Int { min, max }) => (min as u32, max as u32),
        _ => unreachable!("result_limit 登记为整数参数"),
    }
}

pub fn usage(lang: Language) -> String {
    let max = limit_range().1;
    let pause = crate::manage::MAX_PAUSE_MIN;
    if lang == Language::Ru {
        return format!(
            "Использование:
  rummage-core search [<запрос>] [--image <изображение>] [--type <тип,...>] [--folder <папка>]
                      [--since <дата>] [--until <дата>] [--limit <число>] [--include-weak]
                      [--output <файл>] [--json]
  rummage-core status [--json]
  rummage-core context <ID совпадения> [--json]
  rummage-core folders [--json]                     Папки, типы файлов и ход индексации
  rummage-core folders add <папка> [--types <типы>] [--exclude <правило>]... [--json]
  rummage-core folders set <папка> [--types <типы>] [--exclude <правило>]... [--no-exclude] [--json]
  rummage-core folders remove <папка> [--json]      Удалить папку из индекса, сохранив файлы
  rummage-core settings [<ключ>] [--json]           Значения, диапазоны, настройки по умолчанию и влияние на индекс
  rummage-core settings set <ключ> <значение> [--json]
  rummage-core pause [--minutes <минуты>] [--json]  Приостановить индексацию
  rummage-core resume [--json]                      Возобновить индексацию
  rummage-core failed [--json]                      Файлы с ошибками индексации и причины ошибок
  rummage-core failed retry [--json]                Повторить индексацию всех доступных для повтора файлов
  rummage-core mcp                                  Запустить сервер MCP через stdio

  Ищите файлы по описанию или ключевым словам. Для поиска похожих изображений используйте --image с описанием или без него.
  Типы файлов перечисляйте через запятую: document, image, audio, video, other (поиск только по имени).
  Команда status показывает проиндексированные папки. Для поиска в нескольких папках или подпапках повторите --folder.
  Даты указывайте в формате ГГГГ-ММ-ДД по местному времени. Обе даты включаются целиком. Лимит: 1–{max} (по умолчанию 20).
  --include-weak показывает менее точные совпадения. В выводе --json символы вне ASCII записываются как \\uXXXX.
  --output сохраняет результаты в новый файл .csv, .json или .txt (в .txt по одному пути на строку).
  Передайте команде context ID совпадения из результатов search, чтобы увидеть найденный текст и соседние абзацы.
  --types задаёт типы файлов для всех папок (document, image, audio, video). Для каждого правила в формате .gitignore повторите --exclude.
  Команда folders set с --exclude заменяет все правила исключения. Для их очистки используйте --no-exclude.
  В settings set для переключателей укажите true или false, для именованных вариантов можно указать название.
  Команда pause приостанавливает индексацию на 1–{pause} мин или до команды resume. Поиск остаётся доступен.
  Чтобы указать папку данных, используйте --data-dir <папка>.
  Параметр --lang <auto|zh-CN|en|ru> или --lang=<auto|zh-CN|en|ru> можно указать до или после команды.
  auto выбирает язык системы. Если опустить --lang, после подключения будет использован язык из настроек.
  Коды выхода: 0 — есть результаты или операция выполнена, 1 — нет результатов, 2 — ошибка."
        );
    }
    if lang == Language::En {
        return format!(
            "Usage:
  rummage-core search [<query>] [--image <image>] [--type <type,...>] [--folder <folder>]
                      [--since <date>] [--until <date>] [--limit <count>] [--include-weak]
                      [--output <file>] [--json]
  rummage-core status [--json]
  rummage-core context <hit ID> [--json]
  rummage-core folders [--json]                     List indexed folders, file types and progress
  rummage-core folders add <folder> [--types <types>] [--exclude <rule>]... [--json]
  rummage-core folders set <folder> [--types <types>] [--exclude <rule>]... [--no-exclude] [--json]
  rummage-core folders remove <folder> [--json]     Remove the index and keep the files
  rummage-core settings [<key>] [--json]            Show values, defaults, ranges and index impact
  rummage-core settings set <key> <value> [--json]
  rummage-core pause [--minutes <minutes>] [--json]
  rummage-core resume [--json]
  rummage-core failed [--json]                      Show files that failed to index and why
  rummage-core failed retry [--json]                Retry all eligible files
  rummage-core mcp                                  Run the MCP server over stdio

  Search by description or keywords. Use --image with or without a description to find similar images.
  Separate types with commas. Use document, image, audio, video or other (file name only).
  Use status to list indexed folders. Repeat --folder to search several folders or subfolders.
  Dates use YYYY-MM-DD in local time and include the whole day. The limit is 1–{max} (default 20).
  --include-weak shows lower matches. --json escapes non-ASCII characters as \\uXXXX.
  --output saves results to a new .csv, .json or .txt file (one path per line for .txt).
  Use a hit ID from search with context to show the matching text and surrounding paragraphs.
  --types applies to all folders (document, image, audio, video). Repeat --exclude for .gitignore rules.
  folders set replaces all rules when given --exclude. Use --no-exclude to clear them.
  settings set accepts true or false for switches and names for named options.
  Pause indexing for 1–{pause} minutes or until resume. Search remains available.
  Use --data-dir <directory> to specify the data directory.
  --lang <auto|zh-CN|en|ru> or --lang=<auto|zh-CN|en|ru> may appear before or after a command.
  auto uses the system language. Omit --lang to use the saved preference once connected.
  Exit codes are 0 for results or success, 1 for no results and 2 for errors."
        );
    }
    format!(
        "用法：
  rummage-core search [<查询>] [--image <图片>] [--type <类型,…>] [--folder <文件夹>]
                      [--since <日期>] [--until <日期>] [--limit <数量>] [--include-weak]
                      [--output <文件>] [--json]
  rummage-core status [--json]
  rummage-core context <命中 ID> [--json]
  rummage-core folders [--json]                   已索引的文件夹、识别内容的文件类型与进度
  rummage-core folders add <文件夹> [--types <类型,…>] [--exclude <规则>]… [--json]
  rummage-core folders set <文件夹> [--types <类型,…>] [--exclude <规则>]… [--no-exclude] [--json]
  rummage-core folders remove <文件夹> [--json]   只移除索引，不删除文件
  rummage-core settings [<键>] [--json]           查看参数：当前值、默认值、范围、是否影响索引
  rummage-core settings set <键> <值> [--json]
  rummage-core pause [--minutes <分钟>] [--json]  暂停建立索引
  rummage-core resume [--json]
  rummage-core failed [--json]                    建立索引失败的文件与原因
  rummage-core failed retry [--json]              重试全部失败的文件
  rummage-core mcp                        以 stdio 方式运行 MCP 服务，供 AI 客户端调用

  按内容搜索已索引的文件。查询可以是一句描述，也可以是关键词；--image 以图搜图，可同时给出文字描述。
  类型：document、image、audio、video、other（只按文件名索引的文件），多个用逗号分隔。
  文件夹：已索引的文件夹或其中的子文件夹，可重复给出多个，已索引的文件夹可用 status 查看。日期：YYYY-MM-DD，本地时间，包含当天。数量：1–{max}，默认 20。
  --include-weak 同时显示匹配度较低的结果；--json 输出 JSON（非 ASCII 字符转义为 \\uXXXX）。
  --output 把结果保存到新文件，格式按扩展名：.csv、.json 或 .txt（每行一个路径）。
  命中 ID 见 search 的结果，context 输出该处已索引的正文与前后段落。
  folders 的 --types 为识别内容的文件类型（document、image、audio、video），所有文件夹共用这一设置；
  --exclude 每次给一条排除规则（写法同 .gitignore），可重复；folders set 给出 --exclude 时整体替换原有的规则，
  --no-exclude 清空。settings set 的值：开关写 true 或 false，有名称的选项可写名称。
  pause 的分钟数为 1–{pause}，不给时一直暂停到 resume；暂停期间照常可以搜索。
  以上命令都可以加 --data-dir <目录> 指定数据目录。
  子命令前后都可加 --lang <auto|zh-CN|en|ru> 或 --lang=<auto|zh-CN|en|ru>。auto 跟随系统，省略时连接后使用已保存的语言。
  退出码：0 有结果或操作成功，1 没有结果，2 出错。"
    )
}

#[derive(Debug, Clone, PartialEq)]
pub struct SearchArgs {
    pub text: Option<String>,
    pub image: Option<PathBuf>,
    pub kinds: Vec<String>,
    /// 为空表示不限
    pub folders: Vec<PathBuf>,
    pub since: Option<NaiveDate>,
    pub until: Option<NaiveDate>,
    pub limit: u32,
    pub include_weak: bool,
    pub output: Option<PathBuf>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Cmd {
    Search(SearchArgs),
    Status,
    Context(i64),
    Folders,
    /// `kinds`、`excludes` 为空表示不改（添加时排除规则为空）
    AddFolder {
        path: PathBuf,
        kinds: Option<Vec<String>>,
        excludes: Option<Vec<String>>,
    },
    SetFolder {
        path: PathBuf,
        kinds: Option<Vec<String>>,
        excludes: Option<Vec<String>>,
    },
    RemoveFolder(PathBuf),
    /// 为空时列出全部参数
    Settings(Option<String>),
    SetSetting {
        key: String,
        value: ParamValue,
    },
    /// 暂停的分钟数，为空时一直暂停到恢复
    Pause(Option<u32>),
    Resume,
    Failed,
    RetryFailed,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Args {
    pub cmd: Cmd,
    pub json: bool,
    pub data_dir: Option<PathBuf>,
}

/// 运行的结果，对应退出码
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    Found,
    Empty,
    Failed,
}

impl From<Outcome> for ExitCode {
    fn from(o: Outcome) -> Self {
        ExitCode::from(match o {
            Outcome::Found => 0,
            Outcome::Empty => 1,
            Outcome::Failed => 2,
        })
    }
}

fn utf8(lang: Language, v: OsString, flag: &str) -> Result<String, String> {
    v.into_string().map_err(|_| {
        localized!(
            lang,
            "{flag} 的值含有无法识别的字符。",
            "Invalid characters in the value of {flag}.",
            "Недопустимые символы в значении {flag}."
        )
    })
}

pub(crate) fn parse_date(lang: Language, s: &str, flag: &str) -> Result<NaiveDate, String> {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").map_err(|_| {
        localized!(
            lang,
            "{flag} 的日期“{s}”无法识别，请写成 YYYY-MM-DD，例如 2026-01-05。",
            "Invalid date \"{s}\" for {flag}. Use YYYY-MM-DD, for example 2026-01-05.",
            "Неверная дата \"{s}\" для {flag}. Используйте формат ГГГГ-ММ-ДД, например 2026-01-05."
        )
    })
}

/// 子命令名（`main` 据此分派给 `parse`）
pub const COMMANDS: [&str; 8] = [
    "search", "status", "context", "folders", "settings", "pause", "resume", "failed",
];

/// `cmd` 为 `COMMANDS` 之一，`args` 为其后的参数
pub fn parse(
    lang: Language,
    cmd: &str,
    args: impl IntoIterator<Item = OsString>,
) -> Result<Args, String> {
    if !matches!(cmd, "search" | "status" | "context") {
        return manage::parse(lang, cmd, args);
    }
    let mut args = args.into_iter();
    let mut json = false;
    let mut data_dir = None;
    let mut words = Vec::new();
    let mut s = SearchArgs {
        text: None,
        image: None,
        kinds: Vec::new(),
        folders: Vec::new(),
        since: None,
        until: None,
        limit: 20,
        include_weak: false,
        output: None,
    };
    while let Some(arg) = args.next() {
        let flag = arg.to_string_lossy().into_owned();
        if !flag.starts_with("--") {
            words.push(utf8(lang, arg, lang.text("查询", "query", "запрос"))?);
            continue;
        }
        match flag.as_str() {
            "--json" => {
                json = true;
                continue;
            }
            "--include-weak" if cmd == "search" => {
                s.include_weak = true;
                continue;
            }
            _ => {}
        }
        let known = matches!(flag.as_str(), "--data-dir")
            || (cmd == "search"
                && matches!(
                    flag.as_str(),
                    "--image"
                        | "--type"
                        | "--folder"
                        | "--since"
                        | "--until"
                        | "--limit"
                        | "--output"
                ));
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
            "--image" => s.image = Some(PathBuf::from(value)),
            "--folder" => s.folders.push(PathBuf::from(value)),
            "--output" => {
                let path = PathBuf::from(value);
                if export::ext(&path).is_none() {
                    return Err(bad_output(lang));
                }
                s.output = Some(path);
            }
            "--type" => {
                for k in parse_kinds(utf8(lang, value, &flag)?.split([',', '，']), &KINDS).map_err(
                    |k| {
                        localized!(
                            lang,
                            "无法识别的类型“{k}”，可选：{}。",
                            "Unknown type \"{k}\". Choose from {}.",
                            "Неизвестный тип \"{k}\". Допустимые типы: {}.",
                            KINDS.join(lang.text("、", ", ", ", "))
                        )
                    },
                )? {
                    if !s.kinds.contains(&k) {
                        s.kinds.push(k);
                    }
                }
            }
            "--since" => s.since = Some(parse_date(lang, &utf8(lang, value, &flag)?, &flag)?),
            "--until" => s.until = Some(parse_date(lang, &utf8(lang, value, &flag)?, &flag)?),
            _ => {
                let max = limit_range().1;
                s.limit = utf8(lang, value, &flag)?
                    .parse()
                    .ok()
                    .filter(|n| (1..=max).contains(n))
                    .ok_or(localized!(
                        lang,
                        "--limit 应为 1–{max} 的整数。",
                        "--limit must be an integer from 1 to {max}.",
                        "Для --limit укажите целое число от 1 до {max}."
                    ))?;
            }
        }
    }
    let cmd = match cmd {
        "search" => {
            let text = words.join(" ").trim().to_string();
            s.text = (!text.is_empty()).then_some(text);
            if s.text.is_none() && s.image.is_none() {
                return Err(lang
                    .text(
                        "请给出查询文字或 --image。",
                        "Provide a query or --image.",
                        "Введите запрос или укажите --image.",
                    )
                    .into());
            }
            if let (Some(a), Some(b)) = (s.since, s.until)
                && a > b
            {
                return Err(lang
                    .text(
                        "--since 不能晚于 --until。",
                        "--since cannot be later than --until.",
                        "Дата --since не может быть позже --until.",
                    )
                    .into());
            }
            Cmd::Search(s)
        }
        "status" if words.is_empty() => Cmd::Status,
        "status" => {
            return Err(localized!(
                lang,
                "无法识别的参数：{}。",
                "Unknown argument: {}.",
                "Неизвестный аргумент: {}.",
                words[0]
            ));
        }
        _ => {
            let [id]: [String; 1] = words.try_into().map_err(|_| {
                lang.text(
                    "context 需要且只需要一个命中 ID。",
                    "context requires exactly one hit ID.",
                    "Для context укажите ровно один ID совпадения.",
                )
            })?;
            let id = id.parse().ok().filter(|n| *n > 0).ok_or(localized!(
                lang,
                "命中 ID“{id}”应为正整数，见 search 的结果。",
                "Invalid hit ID \"{id}\". Use a positive integer from the search results.",
                "Неверный ID совпадения \"{id}\". Укажите целое положительное число из результатов поиска."
            ))?;
            Cmd::Context(id)
        }
    };
    Ok(Args {
        cmd,
        json,
        data_dir,
    })
}

/// 本地时区中 `since` 当天 0 点、`until` 次日 0 点前 1 毫秒的 Unix 毫秒
pub fn day_range<Tz: TimeZone>(
    tz: &Tz,
    since: Option<NaiveDate>,
    until: Option<NaiveDate>,
) -> (Option<i64>, Option<i64>) {
    let start = |d: NaiveDate| {
        let at = |h| {
            let t = d.and_hms_opt(h, 0, 0).expect("0 点与 1 点总是有效的时刻");
            tz.from_local_datetime(&t).earliest()
        };
        // 夏令时从 0 点起跳（当天没有 0 点）时改用 1 点；两者都不存在只可能是时区数据有误，按 UTC 算
        at(0).or_else(|| at(1)).map_or_else(
            || {
                d.and_hms_opt(0, 0, 0)
                    .expect("0 点总是有效的时刻")
                    .and_utc()
                    .timestamp_millis()
            },
            |t| t.timestamp_millis(),
        )
    };
    let end = |d: NaiveDate| {
        d.checked_add_days(Days::new(1))
            .map_or(i64::MAX, |next| start(next) - 1)
    };
    (since.map(start), until.map(end))
}

/// 统一的“规范”形式：反斜杠、去掉末尾分隔符、小写，用于比较文件夹路径
pub(crate) fn folded(path: &str) -> String {
    path.replace('/', r"\")
        .trim_end_matches('\\')
        .to_lowercase()
}

/// 写到 stdout；读取方已关闭管道（如接 `Select-Object -First 1`）时按正常结束处理
pub fn emit(text: &str) -> io::Result<()> {
    let mut out = io::stdout().lock();
    match writeln!(out, "{text}").and_then(|()| out.flush()) {
        Err(err) if err.kind() == io::ErrorKind::BrokenPipe => Ok(()),
        res => res,
    }
}

struct Session {
    lang: Language,
    client: Client,
    next: u64,
}

impl Session {
    async fn request(&mut self, body: Request) -> Result<Reply, String> {
        self.next += 1;
        match client::request(&mut self.client, self.next, body).await {
            Ok(Ok(reply)) => Ok(reply),
            Ok(Err(err)) => Err(messages::api(&err, self.lang)),
            Err(err) if err.kind() == io::ErrorKind::UnexpectedEof => Err(self
                .lang
                .text(
                    "与 Rummage 后台服务的连接中断。",
                    "The Rummage background service disconnected.",
                    "Связь с фоновой службой Rummage потеряна.",
                )
                .into()),
            Err(err) => Err(localized!(
                self.lang,
                "与 Rummage 后台服务的连接中断：{err}",
                "Lost connection to the Rummage background service: {err}",
                "Связь с фоновой службой Rummage потеряна: {err}"
            )),
        }
    }
}

/// 后台服务的整句是给界面的：其中界面写法的「设置 → X」改为命令行与 MCP 的写法“Rummage 的 设置 → X”，
/// 与中文之间用空格隔开（前面是开头或空白、后面是标点或结尾时不加）。设备名等其他「」不动
pub(crate) fn plain(msg: &str) -> String {
    const OPEN: &str = "「设置 → ";
    let mut out = String::new();
    let mut rest = msg;
    while let Some(i) = rest.find(OPEN) {
        let Some(end) = rest[i..].find('」').map(|e| i + e) else {
            break;
        };
        let head = &rest[..i];
        out.push_str(head);
        if !head.is_empty() && !head.ends_with(char::is_whitespace) {
            out.push(' ');
        }
        out.push_str("Rummage 的 ");
        out.push_str(&rest[i + "「".len()..end]);
        rest = &rest[end + "」".len()..];
        if rest
            .chars()
            .next()
            .is_some_and(|c| !c.is_whitespace() && !"，。；：！？、）".contains(c))
        {
            out.push(' ');
        }
    }
    out.push_str(rest);
    out
}

fn unexpected(lang: Language) -> String {
    lang.text("Rummage 后台服务的回复无法识别，请确认命令行与 Rummage 是同一版本。", "Unexpected reply from the background service. Make sure rummage-core and Rummage are the same version.", "Неожиданный ответ фоновой службы. Убедитесь, что версии rummage-core и Rummage совпадают.").into()
}

pub(crate) fn connect_error(lang: Language, err: ConnectError) -> String {
    match err {
        ConnectError::NotRunning => lang
            .text(
                "Rummage 后台服务没有启动成功，请打开 Rummage 查看。",
                "The background service did not start. Open Rummage and try again.",
                "Фоновая служба не запустилась. Откройте Rummage и повторите попытку.",
            )
            .into(),
        ConnectError::Rejected(err) => messages::api(&err, lang),
        ConnectError::Untrusted => lang
            .text(
                &err.to_string(),
                "Could not verify the owner of the Rummage background service. Connection refused.",
                "Не удалось проверить владельца фоновой службы Rummage. Подключение отклонено.",
            )
            .into(),
        ConnectError::Io(_) => lang
            .text(
                &err.to_string(),
                "Could not connect to the background service. Open Rummage and try again.",
                "Не удалось подключиться к фоновой службе. Откройте Rummage и повторите попытку.",
            )
            .into(),
    }
}

async fn run_search(s: &mut Session, a: SearchArgs, json: bool) -> Result<Outcome, String> {
    let lang = s.lang;
    let cwd = |p: &Path| {
        std::path::absolute(p).map_err(|_| {
            localized!(
                lang,
                "无法识别路径 \"{}\"。",
                "Invalid path \"{}\".",
                "Неверный путь \"{}\".",
                p.display()
            )
        })
    };
    let mut folders = Vec::new();
    for folder in &a.folders {
        let folder = cwd(folder)?;
        let path = folder.to_string_lossy().into_owned();
        let Reply::FolderLocation { scope, .. } = s.request(Request::LocateFolder { path }).await?
        else {
            return Err(unexpected(lang));
        };
        let Some(scope) = scope else {
            let Reply::Roots { roots } = s.request(Request::ListRoots).await? else {
                return Err(unexpected(lang));
            };
            return Err(output::not_in_root(lang, &folder, &roots));
        };
        folders.push(scope);
    }
    let image_path = match &a.image {
        Some(p) => Some(cwd(p)?.to_string_lossy().into_owned()),
        None => None,
    };
    let (since, until) = day_range(&Local, a.since, a.until);
    let body = Request::Search {
        text: a.text.clone(),
        image_path,
        similar: None,
        kinds: a.kinds.clone(),
        folders,
        since,
        until,
        limit: Some(a.limit.max(limit_range().0)),
        snippets: true,
        supersede: false,
    };
    let Reply::Results {
        hits,
        took_ms,
        partial,
        semantic_unavailable,
        unavailable,
    } = s.request(body).await?
    else {
        return Err(unexpected(lang));
    };
    let weak = if a.include_weak {
        0
    } else {
        hits.iter().filter(|h| h.low_relevance).count()
    };
    let shown: Vec<_> = hits
        .into_iter()
        .filter(|h| a.include_weak || !h.low_relevance)
        .take(a.limit as usize)
        .collect();
    let res = output::Results {
        hits: &shown,
        took_ms,
        partial,
        semantic_unavailable,
        unavailable,
        weak_omitted: weak,
        image: a.image.is_some(),
    };
    let text = match &a.output {
        Some(path) => {
            let path = cwd(path)?;
            export::save(&path, &shown).map_err(|err| match err {
                export::ExportError::Exists => {
                    localized!(
                        lang,
                        "\"{}\" 已存在，请换一个文件名。",
                        "\"{}\" already exists. Choose another file name.",
                        "Файл \"{}\" уже существует. Выберите другое имя.",
                        path.display()
                    )
                }
                export::ExportError::Format => bad_output(lang),
                export::ExportError::Io(err) => {
                    localized!(
                        lang,
                        "无法写入 \"{}\"：{err}",
                        "Cannot write to \"{}\": {err}",
                        "Не удалось записать данные в \"{}\": {err}",
                        path.display()
                    )
                }
            })?;
            output::export_text(lang, &res, &path, json)
        }
        None if json => output::search_json(&res),
        None => output::search_text(lang, &res),
    };
    emit(&text).map_err(|err| {
        localized!(
            lang,
            "无法输出结果：{err}",
            "Could not write output: {err}",
            "Не удалось вывести результат: {err}"
        )
    })?;
    Ok(if shown.is_empty() {
        Outcome::Empty
    } else {
        Outcome::Found
    })
}

async fn run_status(s: &mut Session, json: bool) -> Result<Outcome, String> {
    let lang = s.lang;
    let Reply::Index(index) = s.request(Request::IndexStatus).await? else {
        return Err(unexpected(lang));
    };
    let Reply::Roots { roots } = s.request(Request::ListRoots).await? else {
        return Err(unexpected(lang));
    };
    let Reply::Setup(setup) = s.request(Request::SetupStatus).await? else {
        return Err(unexpected(lang));
    };
    let st = output::Status {
        core_version: &s.client.welcome.core_version,
        onboarded: setup.onboarded,
        index: &index,
        roots: &roots,
    };
    let text = if json {
        output::status_json(&st)
    } else {
        output::status_text(lang, &st, &setup.selftest)
    };
    emit(&text).map_err(|err| {
        localized!(
            lang,
            "无法输出结果：{err}",
            "Could not write output: {err}",
            "Не удалось вывести результат: {err}"
        )
    })?;
    Ok(Outcome::Found)
}

async fn run_context(s: &mut Session, id: i64, json: bool) -> Result<Outcome, String> {
    let lang = s.lang;
    let Reply::Segment { segment } = s.request(Request::SegmentText { segment_id: id }).await?
    else {
        return Err(unexpected(lang));
    };
    let Some(seg) = segment else {
        eprintln!(
            "{}",
            localized!(
                lang,
                "命中 {id} 已失效（文件可能已重新建立索引），请重新搜索。",
                "Hit {id} has expired. The file may have been reindexed. Search again.",
                "Совпадение {id} устарело. Возможно, файл был проиндексирован заново. Повторите поиск."
            )
        );
        return Ok(Outcome::Empty);
    };
    if seg.text.is_none() {
        eprintln!(
            "{}",
            localized!(
                lang,
                "命中 {id} 没有文字内容（图片、音视频，或文档中的图片或音视频）。",
                "Hit {id} contains media and has no text.",
                "Совпадение {id} относится к медиафайлу и не содержит текста."
            )
        );
        return Ok(Outcome::Empty);
    }
    // 文件已移除等情况下取不到信息，只输出正文
    let file = match s
        .request(Request::FileInfo {
            file_id: seg.file_id,
        })
        .await
    {
        Ok(Reply::File(info)) => Some(info),
        _ => None,
    };
    let text = if json {
        output::context_json(file.as_ref(), &seg)
    } else {
        output::context_text(lang, file.as_ref(), &seg)
    };
    emit(&text).map_err(|err| {
        localized!(
            lang,
            "无法输出结果：{err}",
            "Could not write output: {err}",
            "Не удалось вывести результат: {err}"
        )
    })?;
    Ok(Outcome::Found)
}

pub fn directory_error(lang: Language, err: rummage_datadir::Error) -> String {
    use rummage_datadir::Error;
    if lang == Language::ZhCn {
        return match err {
            Error::Missing(_) | Error::Invalid { .. } => format!("{err}请先打开 Rummage。"),
            _ => err.to_string(),
        };
    }
    match err {
        Error::Missing(p) => translated!(
            lang,
            "Cannot find the data directory \"{}\". Open Rummage first.",
            "Папка данных \"{}\" не найдена. Сначала откройте Rummage.",
            p.display()
        ),
        Error::Invalid { path, .. } => translated!(
            lang,
            "Invalid data directory configuration at \"{}\". Open Rummage first.",
            "Неверные настройки папки данных в \"{}\". Сначала откройте Rummage.",
            path.display()
        ),
        Error::Busy | Error::Changing => translated!(
            lang,
            "Open Rummage to finish moving the data directory.",
            "Откройте Rummage, чтобы завершить перенос данных."
        )
        .into(),
        _ => translated!(
            lang,
            "Could not locate the data directory. Open Rummage first.",
            "Не удалось найти папку данных. Сначала откройте Rummage."
        )
        .into(),
    }
}

/// 要连接的数据目录：`--data-dir` 指定的（必须已有索引数据库），否则为当前指向的数据目录（只解析、不迁移）。MCP 共用
pub(crate) fn data_dir(lang: Language, dir: Option<PathBuf>) -> Result<PathBuf, String> {
    let dir = match dir {
        // 指定的目录必须已有索引数据库，否则拉起的核心会在那里新建一个空的数据目录；相对路径按本进程的当前目录
        Some(dir) if dir.join("index.db").is_file() => {
            std::path::absolute(&dir).map_err(|err| {
                localized!(
                    lang,
                    "无法识别路径 \"{}\"：{err}",
                    "Invalid path \"{}\": {err}",
                    "Неверный путь \"{}\": {err}",
                    dir.display()
                )
            })?
        }
        Some(dir) => {
            return Err(localized!(
                lang,
                "这不是 Rummage 的数据目录（\"{}\"）。",
                "\"{}\" is not a Rummage data directory.",
                "\"{}\" не является папкой данных Rummage.",
                dir.display()
            ));
        }
        None => rummage_datadir::locate().map_err(|err| directory_error(lang, err))?,
    };
    Ok(dir)
}

pub async fn run(args: Args, lang: Language, use_saved: bool) -> Outcome {
    let res = async {
        let dir = data_dir(lang, args.data_dir)?;
        let exe = std::env::current_exe().map_err(|err| {
            localized!(
                lang,
                "无法确定 rummage-core 的位置：{err}",
                "Cannot locate rummage-core: {err}",
                "Не удалось найти rummage-core: {err}"
            )
        })?;
        let client = client::connect_or_start(&dir, &exe, &mut None)
            .await
            .map_err(|err| connect_error(lang, err))?;
        let mut s = Session {
            client,
            next: 0,
            lang,
        };
        if use_saved && let Ok(Reply::Appearance(a)) = s.request(Request::GetAppearance).await {
            s.lang = language::resolve(a.language);
        }
        match args.cmd {
            Cmd::Search(a) => run_search(&mut s, a, args.json).await,
            Cmd::Status => run_status(&mut s, args.json).await,
            Cmd::Context(id) => run_context(&mut s, id, args.json).await,
            cmd => manage::run(&mut s, cmd, args.json).await,
        }
    }
    .await;
    res.unwrap_or_else(|msg| {
        eprintln!("{msg}");
        Outcome::Failed
    })
}
