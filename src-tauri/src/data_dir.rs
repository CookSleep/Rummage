//! 启动时确定数据目录：
//! 指向的目录无法使用（例如数据目录在移动硬盘上而硬盘没插）时，在创建窗口前弹出对话框，
//! 让用户重试、改用默认目录（再确认一次）或退出。无法显示对话框时本次使用默认目录，指向文件不动
use std::path::Path;

use rummage_datadir::{Error, Fallback, InvalidPath, Startup};

/// 指向的目录无法使用时的选择
#[derive(Debug, Clone, Copy, PartialEq)]
enum Choice {
    Retry,
    /// 删除指向文件，改用默认目录
    UseDefault,
    /// 无法弹出对话框时：本次使用默认目录，指向文件保持不动
    Skip,
    Exit,
}

/// 指向的目录无法使用：重试、改用默认目录（再确认一次）或退出
fn ask(err: &Error, default: &Path) -> Choice {
    let (heading, content, footer) = match err {
        Error::Missing(dir) => (
            crate::i18n::t(
                "找不到数据目录",
                "Data folder not found",
                "Папка данных не найдена",
            ),
            crate::i18n::t(
                "存储设备可能未连接。",
                "The storage device may be disconnected.",
                "Возможно, накопитель отключён.",
            )
            .to_string(),
            crate::i18n::localized!(
                "数据目录：{}",
                "Data folder: {}",
                "Папка данных: {}",
                dir.display()
            ),
        ),
        Error::Invalid { reason, kind, path } => (
            crate::i18n::t(
                "数据目录设置无效",
                "Invalid data folder settings",
                "Неверные настройки папки данных",
            ),
            reason.clone(),
            format!(
                "{}{}",
                match kind {
                    InvalidPath::DataDir =>
                        crate::i18n::t("数据目录：", "Data folder: ", "Папка данных: "),
                    InvalidPath::Pointer =>
                        crate::i18n::t("设置文件：", "Settings file: ", "Файл настроек: "),
                },
                path.display()
            ),
        ),
        _ => return Choice::Skip,
    };
    loop {
        match rummage_datadir::choose(
            heading,
            &content,
            &footer,
            &[
                crate::i18n::t("重试", "Retry", "Повторить"),
                crate::i18n::t(
                    "改用默认目录",
                    "Use default folder",
                    "Использовать папку по умолчанию",
                ),
                crate::i18n::t("退出", "Quit", "Выйти"),
            ],
        ) {
            // 无法显示对话框：本次使用默认目录，指向文件不动
            None if !rummage_datadir::can_choose() => return Choice::Skip,
            Some(0) => return Choice::Retry,
            Some(1) => {
                let old = match err {
                    Error::Missing(dir) => Some(dir),
                    Error::Invalid {
                        kind: InvalidPath::DataDir,
                        path,
                        ..
                    } => Some(path),
                    _ => None,
                };
                let footer = match old {
                    Some(old) => crate::i18n::localized!(
                        "原数据目录：{}\n默认目录：{}",
                        "Original data folder: {}\nDefault folder: {}",
                        "Исходная папка данных: {}\nПапка по умолчанию: {}",
                        old.display(),
                        default.display()
                    ),
                    None => crate::i18n::localized!(
                        "默认目录：{}",
                        "Default folder: {}",
                        "Папка по умолчанию: {}",
                        default.display()
                    ),
                };
                let confirm = rummage_datadir::choose(
                    crate::i18n::t(
                        "改用默认目录？",
                        "Use the default folder?",
                        "Использовать папку по умолчанию?",
                    ),
                    crate::i18n::t(
                        "原目录中的索引和模型不会转移，需要重新设置文件夹并下载模型。",
                        "The index and models will stay in the original folder. Set up folders and download models again.",
                        "Индекс и модели останутся в исходной папке. Заново настройте папки и скачайте модели.",
                    ),
                    &footer,
                    &[
                        crate::i18n::t(
                            "改用默认目录",
                            "Use default folder",
                            "Использовать папку по умолчанию",
                        ),
                        crate::i18n::t("返回", "Back", "Назад"),
                    ],
                );
                if confirm == Some(0) {
                    return Choice::UseDefault;
                }
            }
            _ => return Choice::Exit,
        }
    }
}

/// 确定数据目录，有待迁移的更改时先完成迁移；指向的目录无法使用时询问用户，选择退出时直接退出进程
pub fn prepare() -> Startup {
    let mut fallback = None;
    loop {
        let startup = rummage_datadir::prepare(crate::i18n::data_language(), fallback);
        let err = match &startup.dir {
            Err(err @ (Error::Missing(_) | Error::Invalid { .. })) => err,
            _ => return startup,
        };
        let default = rummage_datadir::default_location().unwrap_or_default();
        match ask(err, &default) {
            Choice::Retry => {}
            Choice::UseDefault => fallback = Some(Fallback::UseDefault),
            Choice::Skip => fallback = Some(Fallback::Skip),
            Choice::Exit => std::process::exit(0),
        }
    }
}
