//! 设置页用到的消息内容：外观（字体与语言）与需要在设置中提示的通知。
//! 请求、回复的枚举项在 `lib.rs` 中，这里只放它们携带的类型。前端的对应类型在 `src/types.ts`。
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Language {
    #[serde(rename = "zh-CN")]
    ZhCn,
    #[serde(rename = "en")]
    En,
    #[serde(rename = "ru")]
    Ru,
}

impl Language {
    pub fn from_locale(locale: &str) -> Self {
        match locale.trim().get(..2) {
            Some(s) if s.eq_ignore_ascii_case("zh") => Self::ZhCn,
            Some(s) if s.eq_ignore_ascii_case("ru") => Self::Ru,
            _ => Self::En,
        }
    }

    pub fn from_windows_id(id: u16) -> Self {
        match id & 0x3ff {
            0x04 => Self::ZhCn,
            0x19 => Self::Ru,
            _ => Self::En,
        }
    }

    pub fn text<'a>(self, zh: &'a str, en: &'a str, ru: &'a str) -> &'a str {
        match self {
            Self::ZhCn => zh,
            Self::En => en,
            Self::Ru => ru,
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum LanguageMode {
    #[serde(rename = "zh-CN")]
    ZhCn,
    #[serde(rename = "en")]
    En,
    #[serde(rename = "ru")]
    Ru,
    #[default]
    #[serde(rename = "auto", other)]
    Auto,
}

impl LanguageMode {
    pub fn resolve(self, auto: impl FnOnce() -> Language) -> Language {
        match self {
            Self::Auto => auto(),
            Self::ZhCn => Language::ZhCn,
            Self::En => Language::En,
            Self::Ru => Language::Ru,
        }
    }
}

/// 字体来源：内置字体、只用系统字体回退列表，或用户填写的字体名
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FontMode {
    #[default]
    Builtin,
    System,
    Custom,
}

/// 外观设置，存在核心的 `meta` 表，与其他设置统一。
/// 字体名只在 `Custom` 时使用，切换到其他来源时仍保留，切回时不必重填
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Appearance {
    pub ui_font: FontMode,
    pub ui_font_name: String,
    pub mono_font: FontMode,
    pub mono_font_name: String,
    #[serde(default, deserialize_with = "appearance_language")]
    pub language: LanguageMode,
}

// 外观设置来自本地 JSON，语言字段类型损坏时仍保留字体。
fn appearance_language<'de, D: serde::Deserializer<'de>>(d: D) -> Result<LanguageMode, D::Error> {
    let value = serde_json::Value::deserialize(d)?;
    Ok(serde_json::from_value(value).unwrap_or_default())
}

/// 需要在设置页顶部提示、用户确认后清除的通知
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Notice {
    /// 上次更新索引数据库时出错，已从迁移前的备份恢复
    DbRestored,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{decode, encode};

    #[test]
    fn legacy_and_unknown_language_keep_fonts() {
        let mut raw = serde_json::json!({"uiFont":"custom","uiFontName":"Example","monoFont":"system","monoFontName":""});
        for (value, expected) in [
            (None, LanguageMode::Auto),
            (Some("fr"), LanguageMode::Auto),
            (Some("zh-CN"), LanguageMode::ZhCn),
            (Some("en"), LanguageMode::En),
            (Some("ru"), LanguageMode::Ru),
        ] {
            if let Some(value) = value {
                raw["language"] = value.into();
            }
            let a: Appearance = serde_json::from_value(raw.clone()).unwrap();
            assert_eq!(a.language, expected);
            assert_eq!(a.ui_font_name, "Example");
        }
        raw["language"] = serde_json::Value::Null;
        let a: Appearance = serde_json::from_value(raw).unwrap();
        assert_eq!(a.language, LanguageMode::Auto);
        assert_eq!(a.ui_font_name, "Example");
    }

    #[test]
    fn language_selection() {
        assert_eq!(encode(&Language::Ru), r#""ru""#);
        assert_eq!(decode::<Language>(r#""ru""#).unwrap(), Language::Ru);
        assert_eq!(encode(&LanguageMode::Ru), r#""ru""#);
        assert_eq!(LanguageMode::Ru.resolve(|| Language::En), Language::Ru);
        assert_eq!(LanguageMode::Auto.resolve(|| Language::Ru), Language::Ru);
        assert_eq!(Language::from_windows_id(0x0419), Language::Ru);
        assert_eq!(Language::from_windows_id(0x0819), Language::Ru);
        assert_eq!(Language::from_windows_id(0x0804), Language::ZhCn);
        assert_eq!(Language::from_windows_id(0x0409), Language::En);
    }

    #[test]
    fn settings_round_trip() {
        let a = Appearance {
            ui_font: FontMode::Custom,
            ui_font_name: "霞鹜文楷 \"Screen\"".into(),
            mono_font: FontMode::System,
            mono_font_name: String::new(),
            language: LanguageMode::En,
        };
        assert_eq!(decode::<Appearance>(&encode(&a)).unwrap(), a);
        assert_eq!(
            encode(&Appearance::default()),
            r#"{"uiFont":"builtin","uiFontName":"","monoFont":"builtin","monoFontName":"","language":"auto"}"#
        );
        assert_eq!(encode(&Notice::DbRestored), r#""db_restored""#);
        assert_eq!(
            decode::<Notice>(r#""db_restored""#).unwrap(),
            Notice::DbRestored
        );
    }
}
