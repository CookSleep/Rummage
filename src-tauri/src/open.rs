//! 按索引中的文件 ID 打开文件或在资源管理器中显示。
//!   Android 上的打开在 `android::ui` 中（界面不显示“在资源管理器中显示”）。
//!   网盘占位文件照常交给系统打开，由系统负责下载。
//! - 打开时不执行文件：`SCRIPT_EXTS` 中的脚本（含注册表文件与驱动安装信息）用 “edit” 动词在编辑器中打开，没有编辑动词时改为在资源管理器中显示；
//!   `EXEC_EXTS` 中的程序、安装包、快捷方式等（没有可看的文本内容）直接改为在资源管理器中显示。
//!   命令行与 MCP 没有打开文件的入口。
//! - 打开可带命中位置（`open_at`）：音视频的起点时刻、PDF 的页码。默认程序是已知程序时带跳转参数启动，
//!   启动失败或不是已知程序时按普通方式打开；`can_open_at` 让界面决定按钮写“打开到 03:12”还是“打开”。
use std::path::Path;

use rummage_proto::{ApiError, FileInfo};
use tauri::{AppHandle, Runtime};

use crate::core::{error, file_info};
use crate::open_at::{self, OpenAt};
use crate::platform;

/// 用默认程序打开时可能被直接执行的脚本扩展名（小写）。Enter 或“打开”是为了查看内容，执行用户磁盘上的脚本
/// 可能造成破坏，所以这些文件改用 “edit” 动词在编辑器中打开：常见的脚本语言，系统默认会执行的几种 Windows 脚本，
/// 以及打开就会导入或安装的注册表文件与驱动安装信息（文本，用编辑器查看）
#[cfg(not(target_os = "android"))]
const SCRIPT_EXTS: &[&str] = &[
    "bat", "cmd", "ps1", "psm1", "vbs", "vbe", "js", "jse", "mjs", "cjs", "wsf", "wsh", "py",
    "pyw", "sh", "bash", "rb", "pl", "php", "lua", "reg", "inf",
];

/// 用默认程序打开就会运行、安装或导入的扩展名（小写）：程序与屏幕保护、控制面板项、安装包与补丁、应用包、
/// 管理单元、HTML 应用、Java 程序、快捷方式与网址快捷方式、ClickOnce、
/// 已编译的帮助（可执行脚本）、诊断包、扩展包等。打开它们只在资源管理器中显示
#[cfg(not(target_os = "android"))]
const EXEC_EXTS: &[&str] = &[
    "exe",
    "com",
    "scr",
    "pif",
    "cpl",
    "msi",
    "msp",
    "mst",
    "msc",
    "hta",
    "jar",
    "lnk",
    "url",
    "scf",
    "appref-ms",
    "application",
    "appinstaller",
    "msix",
    "msixbundle",
    "appx",
    "appxbundle",
    "settingcontent-ms",
    "chm",
    "diagcab",
    "xbap",
    "gadget",
    "vsix",
    "ws",
    "wsc",
];

/// 打开、定位和分享文件前，两端使用相同的离线提示。
pub(crate) fn reachable(info: &FileInfo) -> Result<(), ApiError> {
    if info.offline {
        return Err(error(
            ApiError::BAD_REQUEST,
            if info.missing {
                crate::i18n::t(
                    "找不到文件所在的文件夹，它可能已被删除、改名或移走。",
                    "The folder containing this file may have been deleted, renamed or moved.",
                    "Возможно, папка с этим файлом удалена, переименована или перемещена.",
                )
            } else {
                crate::i18n::t(
                    "文件所在的设备未连接，请连接后重试。",
                    "Reconnect the device containing this file and try again.",
                    "Подключите устройство с этим файлом и повторите попытку.",
                )
            },
        )
        .with_reason(if info.missing {
            "file.folderMissing"
        } else {
            "file.offline"
        }));
    }
    Ok(())
}

/// 打开或显示文件：设备未连接时直接说明；调用系统接口可能短暂阻塞，放在阻塞线程中
#[cfg(not(target_os = "android"))]
async fn shell<R: Runtime>(
    app: &AppHandle<R>,
    file_id: i64,
    action: impl FnOnce(&FileInfo) -> Result<(), String> + Send + 'static,
) -> Result<(), ApiError> {
    let info = file_info(app, file_id).await?;
    reachable(&info)?;
    let res =
        tauri::async_runtime::spawn_blocking(move || action(&info).map_err(|err| (info.path, err)))
            .await
            .map_err(|err| {
                error(
                    ApiError::INTERNAL,
                    crate::i18n::localized!(
                        "无法打开文件：{err}",
                        "Could not open the file. {err}",
                        "Не удалось открыть файл. {err}"
                    ),
                )
                .with_reason("file.openFailed")
                .arg("detail", rummage_proto::ErrorArg::Str(err.to_string()))
            })?;
    res.map_err(|(path, err)| {
        log::warn!("无法打开或显示 {path}：{err}");
        error(
            ApiError::BAD_REQUEST,
            crate::i18n::t(
                "无法打开这个文件，它可能已被移动或删除。",
                "Could not open this file. It may have been moved or deleted.",
                "Не удалось открыть файл. Возможно, он перемещён или удалён.",
            ),
        )
        .with_reason("file.missing")
    })
}

/// 扩展名（小写）在 `list` 中
#[cfg(not(target_os = "android"))]
fn ext_in(path: &Path, list: &[&str]) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| list.contains(&e.to_ascii_lowercase().as_str()))
}

#[cfg(not(target_os = "android"))]
fn reveal(path: &Path) -> Result<(), String> {
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(|err| err.to_string())
}

/// 程序类文件在资源管理器中显示；脚本用 “edit” 动词打开，没有时在资源管理器中显示；其他文件用默认程序打开
#[cfg(not(target_os = "android"))]
fn open(path: &Path) -> Result<(), String> {
    if ext_in(path, EXEC_EXTS) {
        return reveal(path);
    }
    if !ext_in(path, SCRIPT_EXTS) {
        return tauri_plugin_opener::open_path(path, None::<&str>).map_err(|err| err.to_string());
    }
    platform::edit(path).or_else(|err| {
        log::info!(
            "{} 没有编辑动词（{err}），改为在资源管理器中显示",
            path.display()
        );
        reveal(path)
    })
}

/// 默认程序能跳到 `at` 时带参数启动并返回真；不能跳或启动失败时返回假，由调用方按普通方式打开
#[cfg(not(target_os = "android"))]
fn open_jump(info: &FileInfo, at: OpenAt) -> bool {
    let path = Path::new(&info.path);
    let Some(to) = open_at::target(&info.kind, &info.ext, at) else {
        return false;
    };
    let Some(exe) = platform::default_app(&info.ext) else {
        return false;
    };
    let Some(args) = open_at::args(&exe, path, to) else {
        return false;
    };
    match std::process::Command::new(&exe).args(args).spawn() {
        Ok(_) => true,
        Err(err) => {
            log::warn!("无法用 {} 打开到命中位置：{err}", exe.display());
            false
        }
    }
}

/// `at` 为命中位置（音视频的起点、PDF 的页码），默认程序支持时打开到那里
#[cfg(not(target_os = "android"))]
#[tauri::command]
pub async fn open_file<R: Runtime>(
    app: AppHandle<R>,
    file_id: i64,
    at: Option<OpenAt>,
) -> Result<(), ApiError> {
    shell(&app, file_id, move |info| {
        let path = Path::new(&info.path);
        if !ext_in(path, SCRIPT_EXTS)
            && !ext_in(path, EXEC_EXTS)
            && at.is_some_and(|at| open_jump(info, at))
        {
            return Ok(());
        }
        open(path)
    })
    .await
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
pub async fn reveal_file<R: Runtime>(app: AppHandle<R>, file_id: i64) -> Result<(), ApiError> {
    shell(&app, file_id, |info| reveal(Path::new(&info.path))).await
}

/// 这个文件的默认程序能否跳到命中位置（音视频的时刻、PDF 的页码），界面据此决定按钮文案
#[tauri::command]
pub async fn can_open_at<R: Runtime>(app: AppHandle<R>, file_id: i64) -> Result<bool, ApiError> {
    let info = file_info(&app, file_id).await?;
    let probe = OpenAt {
        ms: Some(0),
        page: Some(1),
    };
    let Some(to) = open_at::target(&info.kind, &info.ext, probe) else {
        return Ok(false);
    };
    tauri::async_runtime::spawn_blocking(move || {
        platform::default_app(&info.ext)
            .is_some_and(|exe| open_at::args(&exe, Path::new(&info.path), to).is_some())
    })
    .await
    .map_err(|err| error(ApiError::INTERNAL, err.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(not(target_os = "android"))]
    #[test]
    fn scripts_not_executed() {
        for name in [
            "a.bat", "b.CMD", "c.ps1", "d.vbs", "e.js", "f.py", "g.sh", "h.wsf", "i.reg", "j.INF",
        ] {
            assert!(ext_in(Path::new(name), SCRIPT_EXTS), "{name}");
        }
        for name in ["a.exe", "b.MSI", "c.lnk", "e.appref-ms", "f.msix", "g.jar"] {
            assert!(ext_in(Path::new(name), EXEC_EXTS), "{name}");
        }
        for name in ["a.rs", "b.ts", "c.md", "d.txt", "e.jpg", "noext"] {
            assert!(!ext_in(Path::new(name), SCRIPT_EXTS), "{name}");
            assert!(!ext_in(Path::new(name), EXEC_EXTS), "{name}");
        }
    }
}
