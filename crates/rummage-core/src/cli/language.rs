//! 命令行在连接前按显式选项或系统语言显示帮助与错误。只有省略 --lang 时才查询已保存的偏好。
use std::ffi::OsString;

use rummage_proto::{Language, LanguageMode};

#[cfg(windows)]
fn system() -> Language {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetUserDefaultUILanguage() -> u16;
    }
    // SAFETY: 无参数，返回当前用户的界面语言标识。
    let id = unsafe { GetUserDefaultUILanguage() };
    Language::from_windows_id(id)
}

#[cfg(not(windows))]
fn system() -> Language {
    let locale = ["LC_ALL", "LC_MESSAGES", "LANG"]
        .into_iter()
        .filter_map(|key| std::env::var(key).ok())
        .find(|s| !s.trim().is_empty())
        .unwrap_or_default();
    Language::from_locale(&locale)
}

pub fn resolve(mode: LanguageMode) -> Language {
    mode.resolve(system)
}

pub fn extract(
    mut args: impl Iterator<Item = OsString>,
) -> Result<(Option<LanguageMode>, Vec<OsString>), &'static str> {
    let mut rest = Vec::new();
    let mut mode = None;
    while let Some(arg) = args.next() {
        // 路径和排除规则可以字面上以 --lang= 开头。
        if matches!(
            arg.to_str(),
            Some("--exclude" | "--data-dir" | "--image" | "--folder" | "--output")
        ) {
            rest.push(arg);
            rest.extend(args.next());
            continue;
        }
        let value = if arg == "--lang" {
            args.next()
        } else if let Some(value) = arg.to_str().and_then(|s| s.strip_prefix("--lang=")) {
            Some(OsString::from(value))
        } else {
            rest.push(arg);
            continue;
        };
        mode = Some(match value.as_deref().and_then(|v| v.to_str()) {
            Some("zh-CN") => LanguageMode::ZhCn,
            Some("en") => LanguageMode::En,
            Some("ru") => LanguageMode::Ru,
            Some("auto") => LanguageMode::Auto,
            _ => {
                return Err(resolve(mode.unwrap_or_default()).text(
                    "--lang 需要指定 auto、zh-CN、en 或 ru。",
                    "--lang requires auto, zh-CN, en or ru.",
                    "Для --lang укажите auto, zh-CN, en или ru.",
                ));
            }
        });
    }
    Ok((mode, rest))
}
