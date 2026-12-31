//! 设置页的命令：参数定义、根目录排除规则、外观与通知。除参数定义外都转给核心进程，
//! 拆开回复后返回。参数值的读写沿用引导的 `get_params`、`set_param`（`setup`）。
//! 排除规则只按根目录 ID 修改，前端提交不了路径。
use rummage_proto::{ApiError, Appearance, Language, LanguageMode, Notice, Reply, Request, params};
use serde::Serialize;
use tauri::{AppHandle, Runtime};

use crate::core::{self, unexpected};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UiParamDef {
    #[serde(flatten)]
    def: params::LocalizedParamDef,
    section_id: &'static str,
}

#[tauri::command]
pub fn param_defs(language: Option<Language>) -> Vec<UiParamDef> {
    let lang = language.unwrap_or_else(crate::i18n::current);
    params::PARAMS
        .iter()
        .filter(|d| d.shown())
        .map(|d| UiParamDef {
            def: d.localized(lang),
            section_id: d.section_id,
        })
        .collect()
}

#[tauri::command]
pub async fn set_ui_language<R: Runtime>(
    app: AppHandle<R>,
    mode: LanguageMode,
    language: Language,
) {
    crate::i18n::set(mode, language);
    #[cfg(desktop)]
    {
        let _ = app;
        crate::tray::language_changed();
    }
    #[cfg(target_os = "android")]
    {
        use tauri::Manager;
        use tauri_plugin_rummage_android::Android;
        let mode = match mode {
            LanguageMode::Auto => "auto",
            LanguageMode::ZhCn => "zh-CN",
            LanguageMode::En => "en",
            LanguageMode::Ru => "ru",
        };
        if let Err(err) = app
            .state::<Android<R>>()
            .set_notification_language(mode)
            .await
        {
            log::warn!("无法同步通知语言：{err}");
        }
    }
}

#[tauri::command]
pub async fn set_root_excludes<R: Runtime>(
    app: AppHandle<R>,
    id: i64,
    excludes: Vec<String>,
    skip_nomedia: Option<bool>,
) -> Result<(), ApiError> {
    let body = Request::SetRootExcludes {
        id,
        excludes,
        skip_nomedia,
    };
    core::done(&app, body).await
}

#[tauri::command]
pub async fn get_appearance<R: Runtime>(app: AppHandle<R>) -> Result<Appearance, ApiError> {
    match core::request(&app, Request::GetAppearance).await? {
        Reply::Appearance(a) => Ok(a),
        other => Err(unexpected(&other)),
    }
}

#[tauri::command]
pub async fn set_appearance<R: Runtime>(
    app: AppHandle<R>,
    appearance: Appearance,
) -> Result<(), ApiError> {
    core::done(&app, Request::SetAppearance { appearance }).await
}

#[tauri::command]
pub async fn get_notices<R: Runtime>(app: AppHandle<R>) -> Result<Vec<Notice>, ApiError> {
    match core::request(&app, Request::GetNotices).await? {
        Reply::Notices { notices } => Ok(notices),
        other => Err(unexpected(&other)),
    }
}

#[tauri::command]
pub async fn dismiss_notice<R: Runtime>(app: AppHandle<R>, notice: Notice) -> Result<(), ApiError> {
    core::done(&app, Request::DismissNotice { notice }).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn definitions_localize_only_text() {
        let get = |lang| {
            serde_json::to_value(
                param_defs(Some(lang))
                    .iter()
                    .find(|d| d.def.key == "video_preset")
                    .unwrap(),
            )
            .unwrap()
        };
        let en = get(Language::En);
        let zh = get(Language::ZhCn);
        let ru = get(Language::Ru);
        for key in [
            "key",
            "group",
            "sectionId",
            "default",
            "affectsIndex",
            "indexKinds",
            "platform",
        ] {
            assert_eq!(en[key], zh[key]);
            assert_eq!(ru[key], zh[key]);
            assert!(en.get(key).is_some());
        }
        assert_eq!(ru["section"], "Аудио и видео");
        assert_eq!(
            ru["kind"]["Named"]["options"][0],
            serde_json::json!([1, "Объекты"])
        );
        assert_eq!(en["sectionId"], "media");
        assert_eq!(en["section"], "Audio and video");
        assert_eq!(zh["section"], "音频与视频");
        assert_eq!(
            en["kind"]["Named"]["options"][0],
            serde_json::json!([1, "Objects"])
        );
        assert_eq!(
            zh["kind"]["Named"]["options"][0],
            serde_json::json!([1, "找物体"])
        );
    }

    #[test]
    fn definitions_follow_platform_visibility() {
        let defs = param_defs(None);
        for d in params::PARAMS {
            assert_eq!(
                defs.iter().any(|item| item.def.key == d.key),
                d.shown(),
                "{}",
                d.key
            );
        }
    }
}
