//! 设置页“Agent”的命令：把 Rummage 的 MCP 服务添加到常用 AI 工具，把随安装包附带的 Skill 安装到 AI 工具读取 Skill 的目录。
//! - 只在桌面端提供：命令行与 MCP 只在 Windows 上提供

mod mcp;
mod skill;

use std::path::{Path, PathBuf};

use rummage_proto::ApiError;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Runtime};

use crate::core::error;

/// 写进各客户端配置中的服务名，也是 Skill 的文件夹名
const NAME: &str = "rummage";

#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Client {
    ClaudeCode,
    Codex,
    ClaudeDesktop,
    Cursor,
    Vscode,
    Opencode,
}

const CLIENTS: [Client; 6] = [
    Client::ClaudeCode,
    Client::Codex,
    Client::ClaudeDesktop,
    Client::Cursor,
    Client::Vscode,
    Client::Opencode,
];

#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SkillTarget {
    /// `~\.claude\skills`，Claude Code
    Claude,
    /// `~\.agents\skills`，Codex 等
    Agents,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
enum State {
    /// 没有检测到客户端（MCP）
    NotFound,
    /// 还没有添加或安装
    Absent,
    /// 已添加或安装，与当前一致
    Added,
    /// 已有 `rummage` 一项，但命令路径或 Skill 内容与当前不同
    Outdated,
    /// 配置文件解析不了，或同名文件夹不是 Rummage 的 Skill
    Invalid,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct McpStatus {
    id: Client,
    path: String,
    state: State,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SkillStatus {
    id: SkillTarget,
    path: String,
    state: State,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentInfo {
    core_exe: String,
    skill_dir: String,
    clients: Vec<McpStatus>,
    skills: Vec<SkillStatus>,
}

fn env_dir(key: &str) -> Option<PathBuf> {
    std::env::var_os(key)
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
}

fn home() -> Option<PathBuf> {
    env_dir("USERPROFILE").or_else(|| env_dir("HOME"))
}

fn core_exe() -> Result<String, ApiError> {
    let exe = std::env::current_exe().map_err(|err| {
        log::warn!("无法取得程序路径：{err}");
        error(
            ApiError::INTERNAL,
            crate::i18n::t(
                "无法取得 Rummage 的安装位置，请稍后再试。",
                "Could not locate the Rummage installation. Try again later.",
                "Не удалось найти папку установки Rummage. Повторите попытку позже.",
            ),
        )
        .with_reason("agent.installationMissing")
    })?;
    Ok(exe
        .with_file_name(format!("rummage-core{}", std::env::consts::EXE_SUFFIX))
        .to_string_lossy()
        .into_owned())
}

fn info(exe: String, src: PathBuf) -> AgentInfo {
    AgentInfo {
        clients: CLIENTS.iter().map(|&c| mcp::status(c, &exe)).collect(),
        skills: [SkillTarget::Claude, SkillTarget::Agents]
            .iter()
            .map(|&t| skill::status(t, &src))
            .collect(),
        core_exe: exe,
        skill_dir: src.to_string_lossy().into_owned(),
    }
}

/// 在阻塞线程中执行修改（可为空），再读出最新状态
async fn run<R: Runtime>(
    app: AppHandle<R>,
    edit: impl FnOnce(&str, &Path) -> Result<(), ApiError> + Send + 'static,
) -> Result<AgentInfo, ApiError> {
    let exe = core_exe()?;
    tauri::async_runtime::spawn_blocking(move || {
        let src = skill::bundled_skill(&app, crate::i18n::current())?;
        edit(&exe, &src)?;
        Ok(info(exe, src))
    })
    .await
    .map_err(|err| {
        error(
            ApiError::INTERNAL,
            crate::i18n::localized!(
                "读取 AI 工具的配置时出错：{err}",
                "Could not read the AI tool configuration. {err}",
                "Не удалось прочитать конфигурацию ИИ-клиента. {err}"
            ),
        )
        .with_reason("agent.readFailed")
        .arg("detail", rummage_proto::ErrorArg::Str(err.to_string()))
    })?
}

#[tauri::command]
pub async fn agent_info<R: Runtime>(app: AppHandle<R>) -> Result<AgentInfo, ApiError> {
    run(app, |_, _| Ok(())).await
}

#[tauri::command]
pub async fn mcp_add<R: Runtime>(app: AppHandle<R>, client: Client) -> Result<AgentInfo, ApiError> {
    run(app, move |exe, _| mcp::edit(client, exe, true)).await
}

#[tauri::command]
pub async fn mcp_remove<R: Runtime>(
    app: AppHandle<R>,
    client: Client,
) -> Result<AgentInfo, ApiError> {
    run(app, move |exe, _| mcp::edit(client, exe, false)).await
}

#[tauri::command]
pub async fn skill_install<R: Runtime>(
    app: AppHandle<R>,
    target: SkillTarget,
) -> Result<AgentInfo, ApiError> {
    run(app, move |_, src| skill::edit(target, src, true)).await
}

#[tauri::command]
pub async fn skill_remove<R: Runtime>(
    app: AppHandle<R>,
    target: SkillTarget,
) -> Result<AgentInfo, ApiError> {
    run(app, move |_, src| skill::edit(target, src, false)).await
}

#[tauri::command]
pub async fn open_skill_dir<R: Runtime>(app: AppHandle<R>) -> Result<(), ApiError> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = skill::bundled_skill(&app, crate::i18n::current())?;
        tauri_plugin_opener::open_path(&dir, None::<&str>).map_err(|err| {
            log::warn!("无法打开 Skill 文件夹：{err}");
            error(
                ApiError::INTERNAL,
                crate::i18n::t(
                    "无法打开 Skill 所在的文件夹，请重新安装 Rummage。",
                    "Could not open the Skill folder. Reinstall Rummage.",
                    "Не удалось открыть папку навыка. Переустановите Rummage.",
                ),
            )
            .with_reason("agent.skillOpen")
        })
    })
    .await
    .map_err(|err| {
        error(
            ApiError::INTERNAL,
            crate::i18n::localized!(
                "打开 Skill 文件夹时出错：{err}",
                "Could not open the Skill folder. {err}",
                "Не удалось открыть папку навыка. {err}"
            ),
        )
        .with_reason("agent.skillOpen")
        .arg("detail", rummage_proto::ErrorArg::Str(err.to_string()))
    })?
}
