//! - MCP：每个客户端一个配置文件，客户端的配置目录存在时才算检测到。添加、移除只改名为 `rummage` 的这一项，
//!   JSON 用 CST 编辑、TOML 用 toml_edit，保留文件中其余内容、注释与排版；文件解析不了时不写入，界面只提供复制配置。
//!   写入先写同目录的临时文件再替换，不会留下写了一半的文件。命令写 `rummage-core.exe` 的完整路径，不依赖 PATH。
//! - Claude Desktop 的 MSIX 版把 `%APPDATA%` 的写入重定向到 `%LOCALAPPDATA%\Packages\Claude_…\LocalCache\Roaming`，
//!   有这个目录时写在那里。OpenCode 2 仍读 1 的 `mcp.<名称>` 写法，文件中已有 2 的 `mcp.servers` 时才写到其中。
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use jsonc_parser::cst::{CstInputValue, CstObject, CstRootNode};
use jsonc_parser::{ParseOptions, json};
use rummage_proto::ApiError;
use serde_json::Value;

use super::{Client, McpStatus, NAME, State, env_dir, home};
use crate::core::error;

/// Claude Desktop 的配置目录：MSIX 版的重定向目录优先
fn claude_desktop_dir() -> Option<PathBuf> {
    let packaged = env_dir("LOCALAPPDATA").and_then(|local| {
        fs::read_dir(local.join("Packages"))
            .ok()?
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().starts_with("Claude_"))
            .map(|e| e.path().join("LocalCache").join("Roaming").join("Claude"))
            .find(|dir| dir.is_dir())
    });
    packaged.or_else(|| env_dir("APPDATA").map(|dir| dir.join("Claude")))
}

/// 客户端的配置目录（存在时算检测到）与配置文件
fn client_paths(client: Client) -> Option<(PathBuf, PathBuf)> {
    match client {
        Client::ClaudeCode => {
            let home = home()?;
            Some((home.join(".claude"), home.join(".claude.json")))
        }
        Client::Codex => {
            let dir = home()?.join(".codex");
            Some((dir.clone(), dir.join("config.toml")))
        }
        Client::ClaudeDesktop => {
            let dir = claude_desktop_dir()?;
            Some((dir.clone(), dir.join("claude_desktop_config.json")))
        }
        Client::Cursor => {
            let dir = home()?.join(".cursor");
            Some((dir.clone(), dir.join("mcp.json")))
        }
        Client::Vscode => {
            let dir = env_dir("APPDATA")?.join("Code").join("User");
            Some((dir.clone(), dir.join("mcp.json")))
        }
        Client::Opencode => {
            let dir = home()?.join(".config").join("opencode");
            let jsonc = dir.join("opencode.jsonc");
            let file = if jsonc.is_file() {
                jsonc
            } else {
                dir.join("opencode.json")
            };
            Some((dir, file))
        }
    }
}

// ---- JSON 配置 ----

fn parse_json(text: &str) -> Option<CstRootNode> {
    let root = CstRootNode::parse(text, &ParseOptions::default()).ok()?;
    // 空文件当作空对象；顶层不是对象的不改
    if root.value().is_some() && root.object_value().is_none() {
        return None;
    }
    Some(root)
}

/// 存放各服务的对象所在的键；OpenCode 2 的写法是 `mcp.servers`
fn servers_path(client: Client, root: &CstRootNode) -> &'static [&'static str] {
    match client {
        Client::Vscode => &["servers"],
        Client::Opencode => {
            let v2 = root
                .object_value()
                .and_then(|o| o.object_value("mcp"))
                .is_some_and(|mcp| mcp.object_value("servers").is_some());
            if v2 { &["mcp", "servers"] } else { &["mcp"] }
        }
        _ => &["mcpServers"],
    }
}

/// 各客户端的一项配置；OpenCode 的命令是数组，1 的写法要带 `enabled`
fn json_entry(client: Client, root: &CstRootNode, exe: &str) -> CstInputValue {
    match client {
        Client::Vscode | Client::ClaudeCode => {
            json!({ "type": "stdio", "command": exe, "args": ["mcp"] })
        }
        Client::Opencode if servers_path(client, root).len() == 2 => {
            json!({ "type": "local", "command": [exe, "mcp"] })
        }
        Client::Opencode => json!({ "type": "local", "command": [exe, "mcp"], "enabled": true }),
        _ => json!({ "command": exe, "args": ["mcp"] }),
    }
}

/// 已有一项是否就是当前要写的命令；路径不区分大小写
fn json_matches(client: Client, entry: &Value, exe: &str) -> bool {
    let same = |v: &Value| v.as_str().is_some_and(|s| s.eq_ignore_ascii_case(exe));
    if client == Client::Opencode {
        let cmd = entry.get("command").and_then(Value::as_array);
        return cmd.is_some_and(|c| c.len() == 2 && same(&c[0]) && c[1] == "mcp");
    }
    entry.get("command").is_some_and(same) && entry.get("args") == Some(&serde_json::json!(["mcp"]))
}

fn json_servers(root: &CstRootNode, path: &[&str]) -> Option<CstObject> {
    path.iter()
        .try_fold(root.object_value()?, |obj, key| obj.object_value(key))
}

fn json_state(client: Client, text: &str, exe: &str) -> State {
    let Some(root) = parse_json(text) else {
        return State::Invalid;
    };
    let path = servers_path(client, &root);
    // 中间的键存在但不是对象时，写入会覆盖它，不改
    let mut obj = root.object_value();
    for key in path {
        let Some(o) = obj else { return State::Absent };
        if o.get(key).is_some() && o.object_value(key).is_none() {
            return State::Invalid;
        }
        obj = o.object_value(key);
    }
    let entry = obj
        .and_then(|o| o.get(NAME))
        .and_then(|p| p.value())
        .and_then(|v| v.to_serde_value());
    match entry {
        None => State::Absent,
        Some(e) if json_matches(client, &e, exe) => State::Added,
        Some(_) => State::Outdated,
    }
}

fn json_add(client: Client, text: &str, exe: &str) -> Option<String> {
    let root = parse_json(text)?;
    let entry = json_entry(client, &root, exe);
    let obj = servers_path(client, &root)
        .iter()
        .fold(root.object_value_or_set(), |obj, key| {
            obj.object_value_or_set(key)
        });
    match obj.get(NAME) {
        Some(prop) => prop.set_value(entry),
        None => {
            obj.append(NAME, entry);
        }
    }
    Some(root.to_string())
}

fn json_remove(client: Client, text: &str) -> Option<String> {
    let root = parse_json(text)?;
    if let Some(prop) = json_servers(&root, servers_path(client, &root)).and_then(|o| o.get(NAME)) {
        prop.remove();
    }
    Some(root.to_string())
}

// ---- TOML 配置（Codex） ----

fn toml_state(text: &str, exe: &str) -> State {
    let Ok(doc) = text.parse::<toml_edit::DocumentMut>() else {
        return State::Invalid;
    };
    let Some(servers) = doc.get("mcp_servers") else {
        return State::Absent;
    };
    let Some(servers) = servers.as_table_like() else {
        return State::Invalid;
    };
    let Some(entry) = servers.get(NAME) else {
        return State::Absent;
    };
    let cmd = entry.get("command").and_then(|v| v.as_str());
    let args: Option<Vec<_>> = entry
        .get("args")
        .and_then(|v| v.as_array())
        .map(|a| a.iter().map(|v| v.as_str()).collect());
    if cmd.is_some_and(|c| c.eq_ignore_ascii_case(exe)) && args == Some(vec![Some("mcp")]) {
        return State::Added;
    }
    State::Outdated
}

fn toml_add(text: &str, exe: &str) -> Option<String> {
    let mut doc = text.parse::<toml_edit::DocumentMut>().ok()?;
    let servers = doc.entry("mcp_servers").or_insert_with(|| {
        let mut t = toml_edit::Table::new();
        // 只写出 `[mcp_servers.rummage]`，不单独写一行 `[mcp_servers]`
        t.set_implicit(true);
        toml_edit::Item::Table(t)
    });
    let servers = servers.as_table_like_mut()?;
    let mut entry = toml_edit::Table::new();
    entry["command"] = toml_edit::value(exe);
    entry["args"] = toml_edit::value(toml_edit::Array::from_iter(["mcp"]));
    servers.insert(NAME, toml_edit::Item::Table(entry));
    Some(doc.to_string())
}

fn toml_remove(text: &str) -> Option<String> {
    let mut doc = text.parse::<toml_edit::DocumentMut>().ok()?;
    if let Some(servers) = doc
        .get_mut("mcp_servers")
        .and_then(|s| s.as_table_like_mut())
    {
        servers.remove(NAME);
    }
    Some(doc.to_string())
}

// ---- 读写文件 ----

fn read_text(path: &Path) -> io::Result<String> {
    match fs::read_to_string(path) {
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(String::new()),
        other => other,
    }
}

/// 先写临时文件再替换，客户端不会读到写了一半的配置
fn write_text(path: &Path, text: &str) -> io::Result<()> {
    let tmp = path.with_extension("rummage-tmp");
    fs::write(&tmp, text)?;
    fs::rename(&tmp, path).inspect_err(|_| {
        let _ = fs::remove_file(&tmp);
    })
}

pub(super) fn status(client: Client, exe: &str) -> McpStatus {
    let Some((dir, file)) = client_paths(client) else {
        return McpStatus {
            id: client,
            path: String::new(),
            state: State::NotFound,
        };
    };
    let path = file.to_string_lossy().into_owned();
    if !dir.is_dir() {
        return McpStatus {
            id: client,
            path,
            state: State::NotFound,
        };
    }
    let state = match read_text(&file) {
        Ok(text) if client == Client::Codex => toml_state(&text, exe),
        Ok(text) => json_state(client, &text, exe),
        Err(err) => {
            log::warn!("无法读取 MCP 配置 {}：{err}", file.display());
            State::Invalid
        }
    };
    McpStatus {
        id: client,
        path,
        state,
    }
}

pub(super) fn edit(client: Client, exe: &str, add: bool) -> Result<(), ApiError> {
    let Some((dir, file)) = client_paths(client).filter(|(dir, _)| dir.is_dir()) else {
        return Err(error(
            ApiError::BAD_REQUEST,
            crate::i18n::t(
                "没有检测到这个 AI 工具，请复制配置后手动添加。",
                "AI tool not detected. Copy the configuration and add it manually.",
                "ИИ-клиент не найден. Скопируйте конфигурацию и добавьте её вручную.",
            ),
        )
        .with_reason("agent.mcpNotFound"));
    };
    let text = read_text(&file).map_err(|err| {
        log::warn!("无法读取 MCP 配置 {}：{err}", file.display());
        error(
            ApiError::INTERNAL,
            crate::i18n::t(
                "无法读取这个 AI 工具的配置文件，请复制配置后手动添加。",
                "Could not read the AI tool configuration. Copy the configuration and add it manually.",
                "Не удалось прочитать конфигурацию ИИ-клиента. Скопируйте конфигурацию и добавьте её вручную.",
            ),
        ).with_reason("agent.mcpRead")
    })?;
    let codex = client == Client::Codex;
    let state = if codex {
        toml_state(&text, exe)
    } else {
        json_state(client, &text, exe)
    };
    if state == State::Invalid {
        return Err(error(
            ApiError::BAD_REQUEST,
            crate::i18n::t(
                "这个 AI 工具的配置文件格式有误，请复制配置后手动添加。",
                "The AI tool configuration is invalid. Copy the configuration and add it manually.",
                "Неверная конфигурация ИИ-клиента. Скопируйте конфигурацию и добавьте её вручную.",
            ),
        )
        .with_reason("agent.mcpInvalid"));
    }
    let next = match (codex, add) {
        (true, true) => toml_add(&text, exe),
        (true, false) => toml_remove(&text),
        (false, true) => json_add(client, &text, exe),
        (false, false) => json_remove(client, &text),
    };
    let next = next.expect("上面已确认能解析");
    if next == text {
        return Ok(());
    }
    fs::create_dir_all(&dir)
        .and_then(|_| write_text(&file, &next))
        .map_err(|err| {
            log::warn!("无法写入 MCP 配置 {}：{err}", file.display());
            error(
                ApiError::INTERNAL,
                crate::i18n::t(
                    "无法写入这个 AI 工具的配置文件，请关闭它后重试，或复制配置后手动添加。",
                    "Could not write the AI tool configuration. Close the tool and try again or copy the configuration manually.",
                    "Не удалось записать конфигурацию ИИ-клиента. Закройте клиент и повторите попытку или скопируйте конфигурацию вручную.",
                ),
            ).with_reason("agent.mcpWrite")
        })
}

#[cfg(test)]
mod tests;
