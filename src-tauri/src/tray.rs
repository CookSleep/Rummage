//! 系统托盘：关闭主窗口后界面进程留在托盘，核心照常运行（设置为关闭时退出的除外，见 `lib`）。
//! 单击图标显示主窗口（已关闭时重新创建）；右键菜单提供显示窗口、暂停或恢复索引和退出。
//! 暂停状态一律以核心的 `IndexStatus` 为准，与界面看到的一致：连上核心、收到 `IndexProgress` 和断开时由 `core` 更新托盘，
//! 暂停或恢复后再取一次状态（`refresh`）。设置菜单和提示要等主线程执行，放在专用线程上，只处理最新的一次状态；
//! 菜单只在语言或暂停状态变化时重建，悬停提示随进度更新。`refresh` 取到的状态可能比之后到达的进度事件旧，
//! 所以只在暂停状态变化（或此前未知）时采用
use std::sync::{Condvar, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use rummage_proto::{IndexState, IndexStatus, Language, PauseReason, Reply, Request};
use tauri::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Runtime};

use crate::{core, i18n, pause, platform};

const TRAY_ID: &str = "main";

/// 决定菜单内容的状态
#[derive(Debug, Clone, PartialEq)]
enum View {
    /// 核心未连接或索引尚未启动，暂停项不可用
    Unknown,
    Running,
    /// 因全屏、电池等原因自动暂停，仍可再手动暂停
    Auto(&'static str),
    /// 手动暂停，附到期时间的说明
    Manual(String),
}

/// 待更新线程处理的最新状态，以及它是否来自 `refresh`
static NEXT: Mutex<Option<(Option<IndexStatus>, bool)>> = Mutex::new(None);
static WAKE: Condvar = Condvar::new();
/// 串行化主窗口的创建，同时到达的两次打开请求不会建出两个窗口
static CREATING: Mutex<()> = Mutex::new(());

const LOCK: &str = "持锁期间只读写字段，不会 panic";

pub fn create<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let mut lang = i18n::current();
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Rummage")
        .menu(&menu(app, lang, &View::Unknown)?)
        .show_menu_on_left_click(false)
        .on_menu_event(on_menu)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    let app = app.clone();
    std::thread::Builder::new()
        .name("tray-update".into())
        .spawn(move || {
            // 上次设置的菜单状态与悬停提示，没有变化时不重复设置
            let mut last: Option<(Language, View, String)> = None;
            let mut shown = None;
            loop {
                let update = {
                    let mut next = NEXT.lock().expect(LOCK);
                    while next.is_none() && lang == i18n::current() {
                        next = WAKE.wait(next).expect(LOCK);
                    }
                    lang = i18n::current();
                    next.take()
                };
                let (status, from_refresh) = update.unwrap_or_else(|| (shown.take(), false));
                let view = view(lang, status.as_ref());
                let prev_view = last.as_ref().filter(|p| p.0 == lang).map(|p| &p.1);
                if from_refresh && prev_view.is_some_and(|v| *v != View::Unknown && *v == view) {
                    continue;
                }
                apply(&app, &mut last, lang, view, tooltip(lang, status.as_ref()));
                shown = status;
            }
        })?;
    Ok(())
}

/// 主窗口关闭、准备退出时隐藏图标
pub fn hide<R: Runtime>(app: &AppHandle<R>) {
    if let Some(tray) = app.tray_by_id(TRAY_ID)
        && let Err(err) = tray.set_visible(false)
    {
        log::warn!("无法隐藏托盘图标：{err}");
    }
}

/// 安装程序没能启动、界面留下时恢复图标
pub fn show<R: Runtime>(app: &AppHandle<R>) {
    if let Some(tray) = app.tray_by_id(TRAY_ID)
        && let Err(err) = tray.set_visible(true)
    {
        log::warn!("无法显示托盘图标：{err}");
    }
}

fn menu<R: Runtime>(app: &AppHandle<R>, lang: Language, view: &View) -> tauri::Result<Menu<R>> {
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(
                app,
                "show",
                lang.text("显示 Rummage", "Show Rummage", "Показать Rummage"),
                true,
                None::<&str>,
            )?,
            &PredefinedMenuItem::separator(app)?,
        ],
    )?;
    let line = match view {
        View::Auto(text) => Some(text.to_string()),
        View::Manual(text) => Some(text.clone()),
        _ => None,
    };
    if let Some(text) = line {
        menu.append(&MenuItem::new(app, text, false, None::<&str>)?)?;
    }
    if matches!(view, View::Manual(_)) {
        menu.append(&MenuItem::with_id(
            app,
            "resume",
            lang.text("恢复索引", "Resume indexing", "Возобновить индексацию"),
            true,
            None::<&str>,
        )?)?;
    } else {
        menu.append(&Submenu::with_items(
            app,
            lang.text("暂停索引", "Pause indexing", "Приостановить индексацию"),
            *view != View::Unknown,
            &[
                &MenuItem::with_id(
                    app,
                    "pause_hour",
                    lang.text("暂停 1 小时", "Pause for 1 hour", "На 1 час"),
                    true,
                    None::<&str>,
                )?,
                &MenuItem::with_id(
                    app,
                    "pause_tomorrow",
                    lang.text("暂停到明天", "Pause until tomorrow", "До завтра"),
                    true,
                    None::<&str>,
                )?,
                &MenuItem::with_id(
                    app,
                    "pause_manual",
                    lang.text(
                        "直到手动恢复",
                        "Until resumed manually",
                        "До возобновления вручную",
                    ),
                    true,
                    None::<&str>,
                )?,
            ],
        )?)?;
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(
        app,
        "quit",
        lang.text("退出", "Quit", "Выйти"),
        true,
        None::<&str>,
    )?)?;
    Ok(menu)
}

fn on_menu<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    let until = match event.id().as_ref() {
        "show" => return show_main(app),
        "quit" => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move { core::quit(&app).await });
            return;
        }
        "resume" => None,
        "pause_hour" => Some(pause::PauseFor::Hour),
        "pause_tomorrow" => Some(pause::PauseFor::Tomorrow),
        "pause_manual" => Some(pause::PauseFor::Manual),
        _ => return,
    };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let res = match until {
            Some(until) => pause::pause(&app, until).await,
            None => pause::resume(&app).await,
        };
        if let Err(err) = res {
            log::warn!("托盘暂停或恢复索引失败：{}", err.message);
        }
    });
}

/// 显示并聚焦主窗口；窗口已关闭时重新创建
pub fn show_main<R: Runtime>(app: &AppHandle<R>) {
    // 在事件处理中同步创建 WebView2 窗口会死锁（见 `WebviewWindowBuilder::build` 的说明），放到阻塞线程里
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _creating = CREATING.lock().expect(LOCK);
        if let Some(win) = app.get_webview_window("main") {
            let _ = win.unminimize();
            let _ = win.show();
            let _ = win.set_focus();
            return;
        }
        if let Err(err) = crate::create_main_window(&app) {
            log::error!("无法打开主窗口：{err}");
        }
    });
}

/// 切换语言时沿用最近一次进度，不等待核心回复。与等待线程共用锁，避免在检查语言后、等待前丢失唤醒。
pub fn language_changed() {
    let _guard = NEXT.lock().expect(LOCK);
    WAKE.notify_one();
}

/// 向核心取一次索引状态并更新托盘
pub async fn refresh<R: Runtime>(app: &AppHandle<R>) {
    let status = match core::request(app, Request::IndexStatus).await {
        Ok(Reply::Index(status)) => Some(status),
        _ => None,
    };
    send(status, true);
}

/// 按核心的索引状态更新菜单与悬停提示；`None` 表示核心未连接或索引尚未启动
pub fn update(status: Option<&IndexStatus>) {
    send(status.cloned(), false);
}

fn send(status: Option<IndexStatus>, from_refresh: bool) {
    *NEXT.lock().expect(LOCK) = Some((status, from_refresh));
    WAKE.notify_one();
}

fn view(lang: Language, status: Option<&IndexStatus>) -> View {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64);
    match status.map(|s| s.paused) {
        None => View::Unknown,
        Some(None) => View::Running,
        // 已到期、核心还没清除（每 5 秒判定一次）
        Some(Some(PauseReason::Manual { until: Some(ms) })) if ms <= now => View::Manual(
            lang.text(
                "即将恢复索引",
                "Resuming shortly",
                "Индексация скоро возобновится",
            )
            .into(),
        ),
        Some(Some(PauseReason::Manual { until })) => {
            View::Manual(match until.map(platform::local_time_at).transpose() {
                Ok(t) => manual_text(lang, t, platform::local_time()),
                Err(err) => {
                    log::warn!("无法换算暂停到期时间：{err}");
                    lang.text("已手动暂停", "Paused manually", "Приостановлено вручную")
                        .into()
                }
            })
        }
        Some(Some(reason)) => View::Auto(auto_text(lang, reason)),
    }
}

fn apply<R: Runtime>(
    app: &AppHandle<R>,
    last: &mut Option<(Language, View, String)>,
    lang: Language,
    view: View,
    tip: String,
) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };
    if last.as_ref().filter(|p| p.0 == lang).map(|p| &p.1) != Some(&view) {
        match menu(app, lang, &view) {
            Ok(m) => {
                if let Err(err) = tray.set_menu(Some(m)) {
                    log::warn!("无法更新托盘菜单：{err}");
                }
            }
            Err(err) => log::warn!("无法创建托盘菜单：{err}"),
        }
    }
    if last.as_ref().map(|p| &p.2) != Some(&tip)
        && let Err(err) = tray.set_tooltip(Some(&tip))
    {
        log::warn!("无法更新托盘提示：{err}");
    }
    *last = Some((lang, view, tip));
}

/// 文字与界面的索引提示（`src/components/IndexHint.tsx`）一致
fn auto_text(lang: Language, reason: PauseReason) -> &'static str {
    match reason {
        PauseReason::Manual { .. } => {
            lang.text("已手动暂停", "Paused manually", "Приостановлено вручную")
        }
        PauseReason::Sleeping => lang.text(
            "系统即将睡眠或刚唤醒，稍后继续",
            "Resuming shortly after system sleep",
            "Индексация скоро возобновится после выхода из спящего режима",
        ),
        PauseReason::DiskLow { .. } => lang.text(
            "磁盘空间不足，已暂停",
            "Paused due to low disk space",
            "Пауза из-за нехватки места на диске",
        ),
        PauseReason::Quota => lang.text(
            "已达到系统每天 6 小时的后台运行上限",
            "Daily 6-hour background limit reached",
            "Исчерпан суточный лимит фоновой работы (6 ч)",
        ),
        PauseReason::Hot => lang.text(
            "手机温度过高，已暂停",
            "Paused due to overheating",
            "Пауза из-за перегрева",
        ),
        PauseReason::Battery => lang.text(
            "未接电源，已暂停",
            "Paused on battery",
            "Пауза при работе от батареи",
        ),
        PauseReason::LowBattery => lang.text(
            "电量低，已暂停",
            "Paused due to low battery",
            "Пауза из-за низкого заряда батареи",
        ),
        PauseReason::ScreenOn => lang.text(
            "屏幕亮着，已暂停",
            "Paused while the screen is on",
            "Пауза при включённом экране",
        ),
        PauseReason::Fullscreen => lang.text(
            "有全屏程序在运行，已暂停",
            "Paused while an app is in full screen",
            "Пауза в полноэкранном режиме",
        ),
    }
}

/// `until`、`today` 为本地时间 `[年, 月, 日, 时, 分, 秒]`；到期在今天时只写时刻
fn manual_text(lang: Language, until: Option<[u16; 6]>, today: [u16; 6]) -> String {
    let Some(t) = until else {
        return lang
            .text(
                "已暂停，直到手动恢复",
                "Paused until resumed manually",
                "Пауза до возобновления вручную",
            )
            .into();
    };
    let clock = format!("{}:{:02}", t[3], t[4]);
    if t[..3] == today[..3] {
        return format!(
            "{}{clock}",
            lang.text("已暂停到 ", "Paused until ", "Пауза до ")
        );
    }
    match lang {
        Language::ZhCn => format!("已暂停到 {}月{}日 {clock}", t[1], t[2]),
        Language::Ru => format!("Пауза до {:02}.{:02}.{} {clock}", t[2], t[1], t[0]),
        Language::En => format!("Paused until {}-{:02}-{:02} {clock}", t[0], t[1], t[2]),
    }
}

/// 与界面的索引提示一样，有待处理的文件时显示本轮的进度（`IndexStatus::round`）
fn tooltip(lang: Language, status: Option<&IndexStatus>) -> String {
    let Some((s, r)) = status
        .filter(|s| matches!(s.state, IndexState::Idle | IndexState::Running))
        .and_then(|s| s.round.map(|r| (s, r)))
    else {
        return "Rummage".into();
    };
    let what = if s.paused.is_some() {
        lang.text("索引已暂停", "Indexing paused", "Индексация приостановлена")
    } else {
        lang.text("正在建立索引", "Indexing", "Индексация")
    };
    format!(
        "Rummage{}{what} {} / {}",
        lang.text("：", ": ", ": "),
        thousands(lang, r.done),
        thousands(lang, r.total)
    )
}

fn thousands(lang: Language, n: u64) -> String {
    let digits = n.to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            out.push(if lang == Language::Ru { '\u{a0}' } else { ',' });
        }
        out.push(c);
    }
    out
}

#[cfg(test)]
mod tests {
    use rummage_proto::RoundStatus;

    use super::*;

    fn status(state: IndexState, paused: Option<PauseReason>) -> IndexStatus {
        IndexStatus {
            state,
            paused,
            slow: false,
            total: 5000,
            done: 1200,
            failed: 34,
            pending: 3766,
            by_kind: Default::default(),
            backend: None,
            error: None,
            error_reason: None,
            error_args: Default::default(),
            eta_s: None,
            rebuild: None,
            round: Some(RoundStatus {
                done: 234,
                total: 4000,
            }),
        }
    }

    #[test]
    fn thousands_separators() {
        assert_eq!(thousands(Language::En, 0), "0");
        assert_eq!(thousands(Language::En, 999), "999");
        assert_eq!(thousands(Language::En, 1000), "1,000");
        assert_eq!(thousands(Language::En, 1234567), "1,234,567");
    }

    #[test]
    fn tooltip_shows_progress_only_while_indexing() {
        assert_eq!(tooltip(Language::ZhCn, None), "Rummage");
        let s = status(IndexState::Running, None);
        assert_eq!(
            tooltip(Language::ZhCn, Some(&s)),
            "Rummage：正在建立索引 234 / 4,000"
        );
        let s = status(IndexState::Running, Some(PauseReason::Battery));
        assert_eq!(
            tooltip(Language::ZhCn, Some(&s)),
            "Rummage：索引已暂停 234 / 4,000"
        );
        assert_eq!(
            tooltip(Language::ZhCn, Some(&status(IndexState::NoModel, None))),
            "Rummage"
        );
        let done = IndexStatus {
            pending: 0,
            round: None,
            ..status(IndexState::Idle, None)
        };
        assert_eq!(tooltip(Language::ZhCn, Some(&done)), "Rummage");
    }

    #[test]
    fn english_tray() {
        let s = status(IndexState::Running, Some(PauseReason::Battery));
        assert_eq!(
            tooltip(Language::En, Some(&s)),
            "Rummage: Indexing paused 234 / 4,000"
        );
        assert_eq!(
            view(Language::En, Some(&s)),
            View::Auto("Paused on battery")
        );
        assert_eq!(
            manual_text(Language::En, None, [0; 6]),
            "Paused until resumed manually"
        );
    }

    #[test]
    fn russian_tray() {
        let s = status(IndexState::Running, Some(PauseReason::Battery));
        assert_eq!(
            tooltip(Language::Ru, Some(&s)),
            "Rummage: Индексация приостановлена 234 / 4\u{a0}000"
        );
        assert_eq!(
            view(Language::Ru, Some(&s)),
            View::Auto("Пауза при работе от батареи")
        );
        assert_eq!(
            manual_text(Language::Ru, Some([2026, 10, 14, 16, 5, 0]), [0; 6]),
            "Пауза до 14.10.2026 16:05"
        );
    }

    #[test]
    fn manual_pause_text() {
        let today = [2026, 10, 13, 15, 0, 0];
        assert_eq!(
            manual_text(Language::ZhCn, None, today),
            "已暂停，直到手动恢复"
        );
        assert_eq!(
            manual_text(Language::ZhCn, Some([2026, 10, 13, 16, 5, 0]), today),
            "已暂停到 16:05"
        );
        assert_eq!(
            manual_text(Language::ZhCn, Some([2026, 10, 14, 0, 0, 0]), today),
            "已暂停到 10月14日 0:00"
        );
    }
}
