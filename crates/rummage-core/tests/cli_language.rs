//! 直接运行命令行，验证全局选项和不需要连接后台服务的输出。
use std::process::Command;

#[test]
fn help_and_validation_before_connecting() {
    let dir = tempfile::tempdir().unwrap();
    let run = |args: &[&str]| {
        Command::new(env!("CARGO_BIN_EXE_rummage-core"))
            .args(args)
            .current_dir(dir.path())
            .output()
            .unwrap()
    };
    for args in [
        &["--lang", "en", "--help"][..],
        &["status", "--help", "--lang=en", "--data-dir", "missing"],
        &["--lang=en", "mcp", "-h"],
    ] {
        let out = run(args);
        assert!(out.status.success());
        let help = String::from_utf8(out.stdout).unwrap();
        assert!(help.starts_with("Usage:") && help.contains("--lang <auto|zh-CN|en|ru>"));
        assert!(!help.contains("用法"));
    }
    for args in [
        &["--lang", "ru", "--help"][..],
        &["status", "--help", "--lang=ru"],
        &["--lang=ru", "settings", "-h"],
    ] {
        let out = run(args);
        assert!(out.status.success());
        let help = String::from_utf8(out.stdout).unwrap();
        assert!(help.starts_with("Использование:") && help.contains("--lang <auto|zh-CN|en|ru>"));
        assert!(!help.contains("Usage:") && !help.contains("用法"));
    }
    let err = run(&[
        "settings",
        "set",
        "chunk_tokens",
        "0",
        "--lang=ru",
        "--data-dir",
        "missing",
    ]);
    assert_eq!(err.status.code(), Some(2));
    assert!(
        String::from_utf8(err.stderr)
            .unwrap()
            .contains("целое число от 128 до 512")
    );
    let err = run(&["--lang=ru", "status", "--data-dir", "missing"]);
    assert_eq!(err.status.code(), Some(2));
    assert!(
        String::from_utf8(err.stderr)
            .unwrap()
            .contains("папкой данных Rummage")
    );
    let zh = run(&["search", "--lang", "zh-CN", "--help"]);
    assert!(zh.status.success());
    assert!(zh.stdout.starts_with("用法".as_bytes()));
    let err = run(&[
        "settings",
        "set",
        "chunk_tokens",
        "0",
        "--lang=en",
        "--data-dir",
        "missing",
    ]);
    assert_eq!(err.status.code(), Some(2));
    assert!(
        String::from_utf8(err.stderr)
            .unwrap()
            .contains("integer 128 to 512")
    );
    for args in [
        &["--lang", "fr"][..],
        &["status", "--lang="],
        &["--lang=rust"],
        &["--lang=RU", "settings", "-h"],
        &["status", "--help", "--lang=ru-RU"],
        &["--lang=ru-"],
        &["--lang"],
    ] {
        assert_eq!(run(args).status.code(), Some(2));
    }
    assert_eq!(dir.path().read_dir().unwrap().count(), 0);
}

#[cfg(not(windows))]
#[test]
fn auto_uses_first_nonempty_locale() {
    for (all, messages, lang, prefix) in [
        ("zh_TW.UTF-8", "en", "en", "用法"),
        ("", "ZH-HK", "de", "用法"),
        (" ", "", "zh_CN", "用法"),
        ("ru_RU.UTF-8", "zh", "en", "Использование"),
        ("", "RU-KZ", "en", "Использование"),
        (" ", "", "ru", "Использование"),
        ("C", "zh", "zh", "Usage"),
        ("", "", "ja_JP", "Usage"),
    ] {
        let out = Command::new(env!("CARGO_BIN_EXE_rummage-core"))
            .args(["--lang=auto", "--help"])
            .env("LC_ALL", all)
            .env("LC_MESSAGES", messages)
            .env("LANG", lang)
            .output()
            .unwrap();
        assert!(out.status.success() && out.stdout.starts_with(prefix.as_bytes()));
    }
}
