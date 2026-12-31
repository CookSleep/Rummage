//! 设置页在核心状态上的部分：
//! - 参数修改先写库，再更新内存、广播并按实际影响安排扫描与重建。
//! - 根目录的用户排除规则：保存后重新扫描该根目录，新排除的文件在对账时删除，
//!   不再排除的文件重新加入。
//! - 外观（字体与语言）存在 `meta` 表的 `appearance`（JSON），与其他设置统一放在核心；没有或无法解析时为默认值。
//!   界面另在本地缓存一份，只为首次绘制前就用上字体，以核心为准。
//! - 通知：迁移失败后从备份恢复数据库时写入的 `notice.db_restored`，设置页提示一次，用户确认后删除。
use std::sync::Arc;

use rummage_index::NOTICE_DB_RESTORED;
use rummage_proto::{ApiError, Appearance, Event, Notice, Reply, Request, params};

use super::{ScanJob, State, api_error, apply_log_setting, db, lock, root_error, unavailable};
use crate::pipeline;

const APPEARANCE_KEY: &str = "appearance";
/// 自定义字体名的长度上限（字符），只为挡住误粘贴的长文本
const MAX_FONT_NAME: usize = 100;

/// 设置页的请求（`Request::SetRootExcludes` 等，见 `rummage_proto::Request`）
pub(super) fn respond(state: &Arc<State>, body: Request) -> Result<Reply, ApiError> {
    match body {
        Request::SetParam { key, value } => {
            let value = params::validate(&key, &value).map_err(|err| {
                use rummage_proto::{
                    ErrorArg::{Float, Int, Str},
                    ParamKind,
                };
                let e =
                    api_error(ApiError::BAD_REQUEST, err.to_string()).arg("key", Str(key.clone()));
                match params::def(&key).map(|d| d.kind) {
                    None => e.with_reason("param.unknown"),
                    Some(ParamKind::Int { min, max }) => e
                        .with_reason("param.outOfRange")
                        .arg("min", Int(min))
                        .arg("max", Int(max)),
                    Some(ParamKind::Float { min, max }) => e
                        .with_reason("param.outOfRange")
                        .arg("min", Float(min))
                        .arg("max", Float(max)),
                    Some(ParamKind::Named { .. }) => e.with_reason("param.invalidOption"),
                    Some(ParamKind::Bool) => e.with_reason("param.invalidBool"),
                }
            })?;
            // 持有数据库锁直到广播，保证库中、内存中的值与广播顺序一致
            let db = db(state)?;
            // 值没变（从未保存过的参数按默认值算）：不重新扫描、不重建引擎、不重建索引
            if params::value(&lock(&state.params), &key) == value {
                return Ok(Reply::Done);
            }
            let json = serde_json::to_value(value)
                .expect("ParamValue 只含布尔、整数、浮点数，序列化不会失败");
            // 原始错误已由数据库模块写入日志
            db.set_param(&key, &json).map_err(|err| {
                log::error!("无法保存参数 {key}：{err}");
                api_error(
                    ApiError::UNAVAILABLE,
                    "设置未能保存：索引数据库写入失败，请检查磁盘空间后重试。",
                )
                .with_reason("database.writeFailed")
            })?;
            let mut values = lock(&state.params);
            // 大小、时长、像素上限或开启的类型改了，重新扫描以按新设置判定未完成索引的文件
            let media = matches!(key.as_str(), "index_images" | "index_audio" | "index_video");
            let toggle = media || key == "index_documents";
            let rescan = toggle
                || matches!(
                    key.as_str(),
                    "max_doc_mb" | "max_image_mb" | "max_audio_min" | "max_image_mp"
                );
            let idle = key == "engine_idle_min";
            // 识别媒体需要 mmproj，线程数和运行限制也在创建引擎时读取。
            let reload = media
                || matches!(
                    key.as_str(),
                    "index_threads" | "worker_mem_gb" | "worker_init_timeout_s" | "infer_timeout_s"
                );
            let affected = pipeline::affected_index_kinds(&key, &values, value);
            let pause = [
                "pause_on_battery",
                "pause_on_fullscreen",
                "pause_when_screen_on",
                "pause_when_hot",
                "slow_when_hot",
                "thermal_slow_headroom",
                "min_free_disk_gb",
            ]
            .contains(&key.as_str());
            let log = key == "write_log_file";
            let active = if affected.is_empty() {
                // 开关文件类型也会改变文档内嵌媒体的处理方式。
                if toggle { vec!["document"] } else { Vec::new() }
            } else {
                pipeline::void_kinds(&key, affected)
            };
            values.insert(key, value);
            if log {
                apply_log_setting(&values);
            }
            // 在锁内广播，保证各连接收到的事件顺序与修改顺序一致；没有订阅者时 send 返回错误，忽略
            let _ = state.events.send(Event::ParamsChanged {
                values: values.clone(),
            });
            if rescan {
                state.queue_scan(ScanJob::All);
            }
            // 资源占用的参数立即生效；判定暂停要取数据库锁和参数锁，先释放
            drop(values);
            drop(db);
            let Some(p) = state.pipeline.get() else {
                if pause {
                    state.refresh_pause();
                }
                return Ok(Reply::Done);
            };
            if idle {
                p.apply_engine_idle();
            }
            if reload {
                p.reload();
            }
            if pause {
                state.refresh_pause();
            }
            if active.is_empty() {
                return Ok(Reply::Done);
            }
            match p.requeue(&active) {
                Ok(n) => {
                    if !n.is_empty() {
                        log::info!("参数修改后重建 {n:?} 个文件的索引。");
                    }
                    Ok(Reply::Done)
                }
                // 参数已保存，照常回复成功；下次启动时会再检查
                Err(err) => {
                    log::error!("参数已保存，但无法安排重建索引：{err}");
                    Ok(Reply::DoneWithWarning {
                        reason: Some("param.rebuildFailed".into()),
                        args: Default::default(),
                        message: "设置已保存，但未能安排重建索引，已建好的文件仍按旧设置。重新启动 Rummage 后会再试。"
                            .into(),
                    })
                }
            }
        }
        Request::SetRootExcludes {
            id,
            excludes,
            skip_nomedia,
        } => {
            db(state)?
                .set_root_excludes(id, &excludes, skip_nomedia)
                .map_err(root_error)?;
            state.queue_scan(ScanJob::Root(id));
            let _ = state.events.send(Event::RootsChanged);
            Ok(Reply::Done)
        }
        Request::GetAppearance => {
            let raw = db(state)?.meta_get(APPEARANCE_KEY).map_err(unavailable)?;
            let appearance = raw
                .and_then(|raw| {
                    serde_json::from_str(&raw)
                        .inspect_err(|err| log::warn!("忽略格式不正确的外观设置：{err}"))
                        .ok()
                })
                .unwrap_or_default();
            Ok(Reply::Appearance(appearance))
        }
        Request::SetAppearance { appearance } => {
            let a = Appearance {
                ui_font_name: appearance.ui_font_name.trim().to_string(),
                mono_font_name: appearance.mono_font_name.trim().to_string(),
                ..appearance
            };
            if a.ui_font_name.chars().count() > MAX_FONT_NAME
                || a.mono_font_name.chars().count() > MAX_FONT_NAME
            {
                return Err(api_error(
                    ApiError::BAD_REQUEST,
                    format!("字体名称不能超过 {MAX_FONT_NAME} 个字。"),
                )
                .with_reason("param.fontNameTooLong")
                .arg("max", rummage_proto::ErrorArg::Int(MAX_FONT_NAME as i64)));
            }
            let json = serde_json::to_string(&a).expect("外观设置只含字符串与枚举，序列化不会失败");
            db(state)?
                .meta_set(APPEARANCE_KEY, &json)
                .map_err(unavailable)?;
            Ok(Reply::Done)
        }
        Request::GetNotices => {
            let restored = db(state)?
                .meta_get(NOTICE_DB_RESTORED)
                .map_err(unavailable)?;
            Ok(Reply::Notices {
                notices: restored.map(|_| Notice::DbRestored).into_iter().collect(),
            })
        }
        Request::DismissNotice { notice } => {
            let key = match notice {
                Notice::DbRestored => NOTICE_DB_RESTORED,
            };
            db(state)?.meta_delete(key).map_err(unavailable)?;
            Ok(Reply::Done)
        }
        other => unreachable!("server::respond 只把设置相关的请求交给这里：{other:?}"),
    }
}

#[cfg(test)]
mod tests {
    use rummage_index::Db;
    use rummage_proto::FontMode;

    use super::*;

    fn open(dir: &std::path::Path) -> Arc<State> {
        State::new("t".into(), Db::open(dir))
    }

    #[test]
    fn appearance_persists() {
        let dir = crate::test_dir();
        let state = open(dir.path());
        assert_eq!(
            respond(&state, Request::GetAppearance),
            Ok(Reply::Appearance(Appearance::default()))
        );
        let body = Request::SetAppearance {
            appearance: Appearance {
                ui_font: FontMode::Custom,
                ui_font_name: "  霞鹜文楷 ".into(),
                mono_font: FontMode::System,
                mono_font_name: String::new(),
                language: rummage_proto::LanguageMode::En,
            },
        };
        assert_eq!(respond(&state, body), Ok(Reply::Done));
        drop(state);
        let state = open(dir.path());
        let Ok(Reply::Appearance(a)) = respond(&state, Request::GetAppearance) else {
            panic!("应返回外观设置");
        };
        assert_eq!(a.language, rummage_proto::LanguageMode::En);
        assert_eq!(a.ui_font, FontMode::Custom);
        assert_eq!(a.ui_font_name, "霞鹜文楷");
        assert_eq!(a.mono_font, FontMode::System);

        let ru = Appearance {
            language: rummage_proto::LanguageMode::Ru,
            ..a
        };
        assert_eq!(
            respond(
                &state,
                Request::SetAppearance {
                    appearance: ru.clone()
                }
            ),
            Ok(Reply::Done)
        );
        assert_eq!(
            respond(&state, Request::GetAppearance),
            Ok(Reply::Appearance(ru))
        );

        let body = Request::SetAppearance {
            appearance: Appearance {
                ui_font_name: "长".repeat(MAX_FONT_NAME + 1),
                ..Appearance::default()
            },
        };
        assert_eq!(
            respond(&state, body).unwrap_err().code,
            ApiError::BAD_REQUEST
        );
        db(&state).unwrap().meta_set(APPEARANCE_KEY, r#"{"uiFont":"custom","uiFontName":"Example","monoFont":"builtin","monoFontName":""}"#).unwrap();
        let Ok(Reply::Appearance(old)) = respond(&state, Request::GetAppearance) else {
            panic!("应返回旧版外观设置");
        };
        assert_eq!(old.language, rummage_proto::LanguageMode::Auto);
        assert_eq!(old.ui_font_name, "Example");

        // 库中的值损坏时用默认值
        db(&state)
            .unwrap()
            .meta_set(APPEARANCE_KEY, "oops")
            .unwrap();
        assert_eq!(
            respond(&state, Request::GetAppearance),
            Ok(Reply::Appearance(Appearance::default()))
        );
    }

    #[test]
    fn notices_dismissed() {
        let dir = crate::test_dir();
        let state = open(dir.path());
        let none = Ok(Reply::Notices {
            notices: Vec::new(),
        });
        assert_eq!(respond(&state, Request::GetNotices), none);
        db(&state)
            .unwrap()
            .meta_set(NOTICE_DB_RESTORED, "1")
            .unwrap();
        assert_eq!(
            respond(&state, Request::GetNotices),
            Ok(Reply::Notices {
                notices: vec![Notice::DbRestored]
            })
        );
        let body = Request::DismissNotice {
            notice: Notice::DbRestored,
        };
        assert_eq!(respond(&state, body), Ok(Reply::Done));
        assert_eq!(respond(&state, Request::GetNotices), none);
    }

    #[test]
    fn excludes_validated_and_saved() {
        let dir = crate::test_dir();
        let docs = crate::test_dir();
        let id = {
            let db = Db::open(dir.path()).unwrap();
            db.add_root(&rummage_index::normalize_root(docs.path()).unwrap())
                .unwrap()
        };
        let state = open(dir.path());
        let body = Request::SetRootExcludes {
            id,
            excludes: vec!["*.tmp".into(), "{".into()],
            skip_nomedia: None,
        };
        let err = respond(&state, body).unwrap_err();
        assert_eq!(err.code, ApiError::BAD_REQUEST);
        assert_eq!(err.reason.as_deref(), Some("folder.invalidExclude"));
        assert_eq!(err.args["rule"], rummage_proto::ErrorArg::Str("{".into()));
        assert!(err.message.contains("\"{\""), "{}", err.message);
        let body = Request::SetRootExcludes {
            id,
            excludes: vec!["node_modules".into()],
            skip_nomedia: Some(false),
        };
        assert_eq!(respond(&state, body), Ok(Reply::Done));
        let roots = db(&state).unwrap().list_roots().unwrap();
        assert_eq!(roots[0].excludes, ["node_modules"]);
        assert!(!roots[0].skip_nomedia);
        let body = Request::SetRootExcludes {
            id: id + 1,
            excludes: Vec::new(),
            skip_nomedia: None,
        };
        assert_eq!(
            respond(&state, body).unwrap_err().code,
            ApiError::BAD_REQUEST
        );
    }
}
