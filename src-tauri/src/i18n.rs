//! 原生窗口、对话框和托盘共享界面进程解析后的语言。后台服务只传递设置与结构化消息。
use std::sync::atomic::{AtomicU8, Ordering};

use rummage_proto::{Language, LanguageMode};

static CURRENT: AtomicU8 = AtomicU8::new(0);

pub fn current() -> Language {
    match CURRENT.load(Ordering::Relaxed) {
        1 => Language::En,
        2 => Language::Ru,
        _ => Language::ZhCn,
    }
}

pub fn set(mode: LanguageMode, resolved: Language) {
    let value = match mode.resolve(|| resolved) {
        Language::ZhCn => 0,
        Language::En => 1,
        Language::Ru => 2,
    };
    CURRENT.store(value, Ordering::Relaxed);
}

pub fn data_language() -> rummage_datadir::Language {
    match current() {
        Language::Ru => rummage_datadir::Language::Ru,
        Language::En => rummage_datadir::Language::En,
        Language::ZhCn => rummage_datadir::Language::ZhCn,
    }
}

pub fn t<'a>(zh: &'a str, en: &'a str, ru: &'a str) -> &'a str {
    current().text(zh, en, ru)
}

#[cfg(windows)]
pub fn system() -> Language {
    // SAFETY: 此函数无参数，返回当前用户的界面语言标识。
    let id = unsafe { windows_sys::Win32::Globalization::GetUserDefaultUILanguage() };
    Language::from_windows_id(id)
}

#[cfg(not(windows))]
pub fn system() -> Language {
    let locale = ["LC_ALL", "LC_MESSAGES", "LANG"]
        .into_iter()
        .filter_map(|k| std::env::var(k).ok())
        .find(|s| !s.trim().is_empty())
        .unwrap_or_default();
    Language::from_locale(&locale)
}

/// 动态文案仅格式化当前语言，路径与错误详情不作翻译。
macro_rules! localized {
    ($zh:literal, $en:literal, $ru:literal $(, $arg:expr)* $(,)?) => {
        match $crate::i18n::current() {
            rummage_proto::Language::ZhCn => format!($zh $(, $arg)*),
            rummage_proto::Language::En => format!($en $(, $arg)*),
            rummage_proto::Language::Ru => format!($ru $(, $arg)*),
        }
    };
}
pub(crate) use localized;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn system_locales() {
        for tag in ["zh", "zh_CN.UTF-8", "zh-TW", " ZH-Hant-HK"] {
            assert_eq!(Language::from_locale(tag), Language::ZhCn);
        }
        for tag in ["ru", "ru_RU.UTF-8", " RU-KZ"] {
            assert_eq!(Language::from_locale(tag), Language::Ru);
        }
        for tag in ["en", "en_US.UTF-8", "en-GB", "ja", "de", ""] {
            assert_eq!(Language::from_locale(tag), Language::En);
        }
    }
}
