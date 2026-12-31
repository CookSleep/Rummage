---
name: readme-screenshots
description: >-
  Generate or refresh unified desktop and mobile README preview screenshots
  (Simplified Chinese, English, and Russian) for Rummage using the bundled demo
  fixture. Use when updating README screenshots, adding a language, or
  capturing updated UI after visual changes.
---

# README Preview Screenshots

生成 `README.md`、`README.en.md` 与 `README.ru.md` 使用的三语界面预览截图（输出至 `docs/images/`，共 18 张）：

- **桌面端**（`example_pc_1..4`）：`1480×790` @ `2x` → `2960×1580`
- **移动端**（`example_mb_1..2`）：`390×812` @ `3x` → `1170×2436`

文件名规则：

- 简体中文：`example_pc_1..4.jpg`、`example_mb_1..2.jpg`
- 英文：`example_pc_1..4.en.jpg`、`example_mb_1..2.en.jpg`
- 俄语：`example_pc_1..4.ru.jpg`、`example_mb_1..2.ru.jpg`

内置脱敏图片与示例视频素材位于 [resources/demo-fixture/](./resources/demo-fixture/)，三语演示文案、菜谱长截图正文与示例文档位于 [references/demo-copy.json](./references/demo-copy.json)。脚本会自动启动临时 Vite 服务（使用随包内置字体），通过 CDP 驱动无头 Chrome / Edge 截屏并拦截 `media.localhost` 返回本地演示素材，结束后清理临时文件。

## 用法

在仓库根目录运行：

```bash
node .agents/skills/readme-screenshots/scripts/capture-readme-screenshots.mjs
```

常用参数：

- `--locale <all|zh-CN|en|ru>`：生成语言范围（默认 `all`）
- `--url <url>`：复用已运行的 Vite 开发服务器
- `--browser <path>`：手动指定 Chrome / Edge 路径

生成后目视检查 `docs/images/example_*.jpg`、`docs/images/example_*.en.jpg` 与 `docs/images/example_*.ru.jpg` 的布局、文案、视频播放条、长截图高亮框与尺寸是否正常。
