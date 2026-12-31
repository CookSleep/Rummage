//! - Skill：复制到 `~\.claude\skills\rummage`（Claude Code）或 `~\.agents\skills\rummage`（Codex 等；Cursor、VS Code、OpenCode 两处都读）。
//!   目标文件夹的 SKILL.md 不是 Rummage 的时不覆盖、不删除。安装先完整复制到 skills 上一级的临时文件夹再改名替换，
//!   失败时保留原有的 Skill，替换中断留下的旧版备份在下次安装时恢复。客户端启动时把已安装但内容过时的 Skill 更新为当前版本。
//!   按界面语言选择随附的 Skill，缺少俄文版时使用英文版，缺少英文版时使用中文版。
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use rummage_proto::{ApiError, Language};
use tauri::{AppHandle, Manager, Runtime};

use crate::core::error;

use super::{NAME, SkillStatus, SkillTarget, State, home};

/// 启动时的自动更新与设置页的操作可能同时进行，安装和移除依次执行，避免争用同名的临时文件夹
static SKILL_LOCK: Mutex<()> = Mutex::new(());

fn skill_dir(root: &Path, language: Language) -> PathBuf {
    let dir = root.join("skills");
    let locales: &[&str] = match language {
        Language::Ru => &["ru", "en"],
        Language::En => &["en"],
        Language::ZhCn => &[],
    };
    for locale in locales {
        let path = dir.join(locale).join(NAME);
        if path.join("SKILL.md").is_file() {
            return path;
        }
    }
    dir.join(NAME)
}

pub(super) fn bundled_skill<R: Runtime>(
    app: &AppHandle<R>,
    language: Language,
) -> Result<PathBuf, ApiError> {
    if cfg!(debug_assertions) {
        let repo = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("src-tauri 在仓库根目录下");
        return Ok(skill_dir(repo, language));
    }
    let res = app.path().resource_dir().map_err(|err| {
        log::warn!("无法取得资源目录：{err}");
        error(
            ApiError::INTERNAL,
            crate::i18n::t(
                "找不到 Skill 所在的目录，请重新安装 Rummage。",
                "Could not find the Skill folder. Reinstall Rummage.",
                "Не удалось найти папку навыка. Переустановите Rummage.",
            ),
        )
        .with_reason("agent.skillMissing")
    })?;
    // 资源目录经过规范化，Windows 上带 `\\?\` 前缀
    Ok(skill_dir(dunce::simplified(&res), language))
}

fn skill_path(target: SkillTarget) -> Option<PathBuf> {
    let parent = match target {
        SkillTarget::Claude => ".claude",
        SkillTarget::Agents => ".agents",
    };
    Some(home()?.join(parent).join("skills").join(NAME))
}

/// 文件夹中的 SKILL.md 是 Rummage 的，才能覆盖或删除
fn is_ours(dir: &Path) -> bool {
    fs::read_to_string(dir.join("SKILL.md"))
        .is_ok_and(|s| s.lines().any(|l| l.trim() == "name: rummage"))
}

/// 安装包中的每个文件都在目标中且内容相同
fn same_files(src: &Path, dst: &Path) -> io::Result<bool> {
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let to = dst.join(entry.file_name());
        let same = if entry.file_type()?.is_dir() {
            to.is_dir() && same_files(&entry.path(), &to)?
        } else {
            fs::read(entry.path())? == fs::read(&to).unwrap_or_default()
        };
        if !same {
            return Ok(false);
        }
    }
    Ok(true)
}

fn copy_dir(src: &Path, dst: &Path) -> io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let to = dst.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &to)?;
        } else {
            fs::copy(entry.path(), to)?;
        }
    }
    Ok(())
}

/// 杀毒软件、索引服务等会短暂占用文件，Windows 上改名和删除遇到拒绝访问（5）、共享冲突（32）、锁定冲突（33）时
/// 从 10 ms 起加倍等待重试，总计约 1.3 秒；持续占用时仍返回错误
fn retry<T>(mut op: impl FnMut() -> io::Result<T>) -> io::Result<T> {
    let mut wait = Duration::from_millis(10);
    loop {
        match op() {
            Err(err)
                if cfg!(windows)
                    && matches!(err.raw_os_error(), Some(5 | 32 | 33))
                    && wait < Duration::from_secs(1) =>
            {
                std::thread::sleep(wait);
                wait *= 2;
            }
            result => return result,
        }
    }
}

/// 替换时用的临时文件夹和旧版备份。放在 skills 的上一级，避免 AI 工具把它们当成另一个同名 Skill 读取；
/// skills 可能是指向其他磁盘的链接，按真实位置取上一级，保证与 Skill 在同一磁盘、可以直接改名
fn swap_dirs(dst: &Path) -> io::Result<(PathBuf, PathBuf)> {
    let skills = dunce::canonicalize(
        dst.parent()
            .ok_or_else(|| io::Error::other("Skill 目录没有上级文件夹"))?,
    )?;
    let base = skills
        .parent()
        .ok_or_else(|| io::Error::other("skills 目录没有上级文件夹"))?;
    Ok((
        base.join(format!(".{NAME}-skill-new")),
        base.join(format!(".{NAME}-skill-old")),
    ))
}

/// 先完整复制到临时文件夹再替换，任何一步失败都保留原有的 Skill
fn replace_dir(src: &Path, dst: &Path) -> io::Result<()> {
    let (new, old) = swap_dirs(dst)?;
    // 上次替换中断、只剩旧版备份时先改回原名，再清理其余临时文件夹
    if !dst.exists() && old.exists() {
        retry(|| fs::rename(&old, dst))?;
    }
    for dir in [&new, &old] {
        if dir.exists() {
            retry(|| fs::remove_dir_all(dir))?;
        }
    }
    if let Err(err) = copy_dir(src, &new) {
        let _ = retry(|| fs::remove_dir_all(&new));
        return Err(err);
    }
    if dst.exists()
        && let Err(err) = retry(|| fs::rename(dst, &old))
    {
        let _ = retry(|| fs::remove_dir_all(&new));
        return Err(err);
    }
    if let Err(err) = retry(|| fs::rename(&new, dst)) {
        if old.exists() {
            let _ = retry(|| fs::rename(&old, dst));
        }
        let _ = retry(|| fs::remove_dir_all(&new));
        return Err(err);
    }
    if old.exists()
        && let Err(err) = retry(|| fs::remove_dir_all(&old))
    {
        log::warn!("无法删除旧版 Skill {}：{err}", old.display());
    }
    Ok(())
}

fn dir_state(src: &Path, dst: &Path) -> State {
    if !dst.exists() {
        // 上次替换中断、只剩旧版备份时按需要更新处理，启动时的自动更新会恢复并更新它
        let interrupted = swap_dirs(dst).is_ok_and(|(_, old)| old.exists());
        return if interrupted {
            State::Outdated
        } else {
            State::Absent
        };
    }
    if !is_ours(dst) {
        return State::Invalid;
    }
    match same_files(src, dst) {
        Ok(true) => State::Added,
        Ok(false) => State::Outdated,
        Err(err) => {
            log::warn!("无法比较 Skill {}：{err}", dst.display());
            State::Outdated
        }
    }
}

pub(super) fn status(target: SkillTarget, src: &Path) -> SkillStatus {
    let Some(dst) = skill_path(target) else {
        return SkillStatus {
            id: target,
            path: String::new(),
            state: State::NotFound,
        };
    };
    SkillStatus {
        id: target,
        path: dst.to_string_lossy().into_owned(),
        state: dir_state(src, &dst),
    }
}

pub(super) fn edit(target: SkillTarget, src: &Path, install: bool) -> Result<(), ApiError> {
    let _guard = SKILL_LOCK.lock().unwrap_or_else(|err| err.into_inner());
    let dst = skill_path(target).ok_or_else(|| {
        error(
            ApiError::INTERNAL,
            crate::i18n::t(
                "找不到用户文件夹，请手动复制 Skill。",
                "Could not find the home folder. Copy the Skill manually.",
                "Не удалось найти домашнюю папку. Скопируйте навык вручную.",
            ),
        )
        .with_reason("agent.homeMissing")
    })?;
    if dst.exists() && !is_ours(&dst) {
        return Err(error(
            ApiError::BAD_REQUEST,
            crate::i18n::t(
                "这个位置已有另一个名为 rummage 的 Skill，请先手动处理。",
                "Another Skill named rummage is already here. Move it before continuing.",
                "Здесь уже есть другой навык с именем rummage. Переместите его, чтобы продолжить.",
            ),
        )
        .with_reason("agent.skillConflict"));
    }
    let result = if install {
        fs::create_dir_all(dst.parent().expect("skill_path 带有上级目录"))
            .and_then(|_| replace_dir(src, &dst))
    } else {
        // 替换中断留下的备份也一并删除，否则状态仍会显示需要更新；skills 文件夹不存在时没有备份
        let mut dirs = vec![dst.clone()];
        if let Ok((new, old)) = swap_dirs(&dst) {
            dirs.extend([new, old]);
        }
        dirs.iter()
            .filter(|dir| dir.exists())
            .try_for_each(|dir| retry(|| fs::remove_dir_all(dir)))
    };
    result.map_err(|err| {
        log::warn!(
            "无法{} Skill {}：{err}",
            if install { "安装" } else { "移除" },
            dst.display()
        );
        let msg = if install {
            crate::i18n::t(
                "无法安装 Skill，请稍后重试，或打开 Skill 文件夹手动复制。",
                "Could not install the Skill. Try again later or open the Skill folder and copy it manually.",
                "Не удалось установить навык. Повторите попытку позже или откройте папку навыка и скопируйте его вручную.",
            )
        } else {
            crate::i18n::t(
                "无法移除 Skill，请稍后重试。",
                "Could not remove the Skill. Try again later.",
                "Не удалось удалить навык. Повторите попытку позже.",
            )
        };
        error(ApiError::INTERNAL, msg).with_reason(if install {
            "agent.skillInstall"
        } else {
            "agent.skillRemove"
        })
    })
}

#[cfg(test)]
mod tests;
