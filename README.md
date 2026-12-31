<div align="center">

<img src="src-tauri/icons/source.svg" alt="Rummage" width="128" height="128">

# Rummage

[![GitHub Repo stars](https://img.shields.io/github/stars/CookSleep/Rummage?style=flat-square&color=eab308)](https://github.com/CookSleep/Rummage/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/CookSleep/Rummage?style=flat-square&color=3b82f6)](https://github.com/CookSleep/Rummage/network/members)
[![License](https://img.shields.io/badge/license-MIT-10b981?style=flat-square)](LICENSE)
[![Release](https://img.shields.io/github/v/release/CookSleep/Rummage?style=flat-square)](https://github.com/CookSleep/Rummage/releases/latest)
[![Windows](https://img.shields.io/badge/Windows-10%20%2F%2011-0078D4?style=flat-square)](#windows-install)
[![Android](https://img.shields.io/badge/Android-11%2B-3DDC84?style=flat-square&logo=android&logoColor=white)](#android-install)

简体中文 | [English](README.en.md) | [Русский](README.ru.md)

**基于 EmbeddingGemma 2 的本地多模态文件语义搜索器**

提供 Windows 桌面端与 Android 手机端，用一句自然语言或以图搜图，在选定文件夹中查找文档、照片、截图、录音和视频。<br>
支持 Vulkan / NPU 硬件加速、音视频时间段与长截图精准定位、CLI 与 MCP 接入，纯本地离线运行，数据不离机。

<br>

[![Rummage Windows 安装包下载](https://img.shields.io/badge/Windows-%E4%B8%8B%E8%BD%BD%E5%AE%89%E8%A3%85%E5%8C%85-0078D4?style=for-the-badge&logo=github&logoColor=white)](https://github.com/CookSleep/Rummage/releases/latest)
&nbsp;&nbsp;&nbsp;
[![Rummage Android APK 下载](https://img.shields.io/badge/Android-%E4%B8%8B%E8%BD%BD%20APK-3DDC84?style=for-the-badge&logo=android&logoColor=white)](https://github.com/CookSleep/Rummage/releases/latest)

</div>

---

## 📸 界面预览

<details>
<summary><b>点击展开截图展示</b></summary>
<br>

<div align="center">
  <b>简洁的主界面</b><br>
  <img src="docs/images/example_pc_1.jpg" alt="Rummage 桌面端主界面" />
</div>

<br>

<div align="center">
  <b>搜“做饭”：同时命中相关视频片段与菜谱长截图</b><br>
  <img src="docs/images/example_pc_2.jpg" alt="Rummage 桌面端跨模态搜索结果与视频预览" />
</div>

<br>

<div align="center">
  <b>直接提问：在长截图中定位并框出回答问题的那一段</b><br>
  <img src="docs/images/example_pc_3.jpg" alt="Rummage 长截图命中区域高亮" />
</div>

<br>

<div align="center">
  <b>自动检测 CPU 与显卡，选用最快的设备</b><br>
  <img src="docs/images/example_pc_4.jpg" alt="Rummage 硬件设备检测" />
</div>

<br>

<div align="center">
  <b>Android 端搜索结果</b><br>
  <img src="docs/images/example_mb_1.jpg" alt="Rummage Android 搜索结果" width="360" />
</div>

<br>

<div align="center">
  <b>Android 端文档详情：高亮显示命中段落</b><br>
  <img src="docs/images/example_mb_2.jpg" alt="Rummage Android 文档命中段落预览" width="360" />
</div>

</details>

---

## ✨ 核心特性

- **自然语言跨模态搜索**：基于 [Google DeepMind](https://deepmind.google/) 的 [EmbeddingGemma 2](https://gemma.ai/models/embeddinggemma/model-card-v2/)，用一句话（支持[中、英、俄等 100 多种语言](https://gemma.ai/models/embeddinggemma/model-card-v2/)）即可同时检索文档、照片、截图、录音与视频，并结合文件名和全文原词匹配；支持按类型、文件夹与修改时间筛选。
- **以图搜图与找相似**：支持选图、拖拽或 `Ctrl+V` 粘贴截图搜图，可叠加文字补充条件（如“同一只狗，在草地上”）；任意搜索结果均可一键“找相似”，跨类型发掘同类内容。
- **命中位置精准直达**：视频与音频标出命中时间段并从该时刻起播，文档显示页码与上下文段落，长截图自动框出命中区域；Windows 上支持在主流播放器与 PDF 阅读器中直接打开到对应时间或页码。
- **全格式覆盖，不碰网盘占位**：支持 PDF、Office、Markdown 等文档（含内嵌图片与音视频）以及常见图片、音频、视频格式（详见[支持的文件](#supported-files)）；网盘“按需下载”的占位文件自动跳过，绝不触发下载。
- **跨平台硬件加速，自动择优**：Windows 通过 Vulkan 调用 NVIDIA / AMD / Intel 独显与核显，Android 优先调用高通骁龙、联发科天玑与 Google Tensor NPU（其次 GPU 与 CPU），自动检测并选用最快设备。
- **安静后台建索引，边建边搜**：仅索引选定文件夹，支持 `.gitignore` 排除规则与实时文件变更监听；按电源、全屏、电量与温度自动暂停或降速，建立索引期间已处理的文件立即可搜，改参数也只重建受影响部分。
- **CLI、MCP 与 AI Skill（Windows）**：提供 `rummage-core` 命令行与标准 MCP 服务，可在 <b>「设置 → Agent」</b> 一键接入 Claude Code、Codex、Claude Desktop、Cursor、VS Code、OpenCode 等 AI 工具，支持导出 CSV、JSON 或路径清单。
- **纯本地只读，多端顺手**：全部内容识别与索引都在本机完成，仅下载模型与检查更新时联网，绝不修改、移动或删除你的文件；内置简体中文、英文与俄语界面，支持配置导出迁移与应用内更新。

---

## 🚀 安装与使用

支持 **64 位 Windows 10 / 11** 与 **Android 11+（arm64）**，双端均支持应用内自动更新。

首次启动按五步引导完成配置：**选择文件夹 → 选择文件类型 → 下载模型 → 检测设备 → 预估占用**。模型从 Hugging Face 下载并校验，支持切换魔搭、配置代理或导入本地模型；完成后在后台建立索引，期间即可直接搜索。

<a id="windows-install"></a>
<details>
<summary><strong>🖥️ Windows 安装与使用</strong></summary>

**系统要求**
- 64 位 Windows 10 / 11。
- 磁盘空间：文字模型约 310 MB，图片与音视频模型约 555 MB（启用图片、音频或视频时按需下载），另加索引占用。
- 显卡可选：支持 Vulkan 的独显或核显可显著加快建立索引的速度。

**安装步骤**
1. 在 [Releases](https://github.com/CookSleep/Rummage/releases/latest) 下载以 `_x64-setup.exe` 结尾的安装包。
2. 安装包未做代码签名，遇到 SmartScreen 提示时点击 <b>「更多信息 → 仍要运行」</b>。
3. 面向当前用户安装，无需管理员权限。默认安装到 `%LOCALAPPDATA%\Rummage`，可改到普通目录（如 `D:\Apps\Rummage`），不要装到 `C:\Program Files`。
4. 默认勾选“添加到 PATH”，安装后可在终端直接运行 `rummage-core`；数据默认位于 `<安装目录>\data`，可在 <b>「设置 → 数据」</b> 中迁移到其他磁盘。

**桌面端实用细节**
- **直达播放与跳页**：默认程序支持时直接跳到命中时刻或页码，兼容 VLC、mpv、PotPlayer、MPC-HC / MPC-BE、SumatraPDF、Adobe Acrobat / Reader、Microsoft Edge。
- **快捷键**：方向键切换，`Enter` 打开，`Ctrl+Enter` 在资源管理器中显示，`Space` 展开或收起详情。

</details>

<a id="android-install"></a>
<details>
<summary><strong>📱 Android 安装与使用</strong></summary>

**系统要求**
- Android 11 及以上，64 位（`arm64`）设备。
- 存储空间：模型约 520–650 MB（随芯片而定），另加索引占用。
- 芯片支持 NPU 版模型时（部分高通骁龙、联发科天玑与 Google Tensor）优先使用 NPU（高通机型另从 Maven Central 按需下载约 8 MB 的 QNN 运行库），NPU 不可用时自动降级到 GPU 或 CPU。

**安装与权限**
1. 在 [Releases](https://github.com/CookSleep/Rummage/releases/latest) 下载 `_android-arm64.apk` 并安装（按提示允许安装未知应用）。
2. 首次启动授予“所有文件访问”权限，仅用于只读扫描你选定的文件夹（支持一键添加 `DCIM`、`Pictures`、`Download`、`Documents`）。

> 部分手机系统会在应用退到后台几秒后暂停进程。若锁屏或切换应用后进度不动，可在 <b>「设置 → 资源」</b> 的“后台运行”中按提示打开系统应用信息页，在“电量”或“电池”中允许 Rummage 后台运行。

</details>

<a id="cli-mcp"></a>
<details>
<summary><strong>🤖 命令行（CLI）与 MCP 接入（Windows）</strong></summary>

安装时勾选“添加到 PATH”后即可直接运行 `rummage-core`（未运行后台服务时会自动拉起）：

```bash
rummage-core search 键盘的开箱视频 --type video --limit 10
rummage-core search 在草地上 --image "D:\照片\柯基.jpg"
rummage-core search 哈士奇 --since 2026-01-01 --folder "D:\照片" --json
rummage-core context <命中 ID>
rummage-core status
rummage-core folders add "D:\资料" --exclude "*.tmp"
rummage-core pause --minutes 60
```

- 不带参数运行 `rummage-core` 查看完整命令；`--json` 输出单行 JSON，退出码：`0` 有结果或成功，`1` 无结果，`2` 出错。
- 设备选择、模型管理、清空索引与更改数据目录请在客户端界面中操作。

**MCP 与 Skill**

在 <b>「设置 → Agent」</b> 中一键添加 MCP 并安装随附 Skill（客户端启动时自动更新），或在 AI 工具中手动配置 `rummage-core mcp`（stdio），例如 Claude Code：

```bash
claude mcp add --scope user rummage -- rummage-core mcp
```

提供 `search_files`、`get_hit_context`、`save_search_results`、`index_status` 以及文件夹、设置、暂停与失败文件管理工具。客户端配置指南与 Skill 见 [`skills/rummage/`](skills/rummage/)。

</details>

<a id="supported-files"></a>
<details>
<summary><strong>📁 支持的文件与排除规则</strong></summary>

- **文档**：PDF、Word、Excel、PowerPoint、OpenDocument、RTF、TXT、Markdown、HTML、XML、CSV、JSON（内嵌图片、音频与视频同步识别）。
- **图片**：JPG、PNG、WebP、BMP、TIFF、GIF、HEIC、AVIF（Windows 上 HEIC / AVIF 需已安装系统对应图像扩展）。
- **音频**：MP3、M4A / AAC、WAV、FLAC、OGG / Opus、WMA、AMR。
- **视频**：MP4、MOV、MKV、WebM、AVI、WMV、FLV、TS / M2TS、3GP。
- Android 音视频以系统可解码格式为准；列表之外的文件仅按文件名索引，同样可被搜到。
- 支持 `.gitignore` 语法排除规则，默认排除隐藏文件；Android 另默认预填排除 `.` 开头的文件/目录并跳过含 `.nomedia` 的文件夹，均可随时修改。

</details>

<a id="build-from-source"></a>
<details>
<summary><strong>🛠️ 从源码构建</strong></summary>

需要 Node.js 24、Rust 1.92+ 与 [Tauri 前置条件](https://v2.tauri.app/start/prerequisites/)；开发规范见 [`AGENTS.md`](AGENTS.md)。

**Windows**

```powershell
npm install
powershell -ExecutionPolicy Bypass -File scripts/fetch-llama.ps1
powershell -ExecutionPolicy Bypass -File scripts/fetch-ffmpeg.ps1
npm run tauri:dev
```

打包安装程序：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/fetch-llama.ps1 -Variant vulkan
npm run tauri:build
```

- 获取脚本会下载预编译 llama.cpp 与 LGPL 版 FFmpeg，校验 SHA-256 后缓存至 `.cache/third-party/`。
- `tauri:build` 需设置 `TAURI_SIGNING_PRIVATE_KEY` 与 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`；自行分发时用 `npx tauri signer generate` 生成密钥并替换 `src-tauri/tauri.conf.json` 中的 `plugins.updater.pubkey` 与更新地址。

**Android**

另需 Android SDK、NDK 并开启 Windows 开发者模式（NDK 链接器不支持非 ASCII 路径，`CARGO_TARGET_DIR` 请设为纯英文路径）：

```powershell
rustup target add aarch64-linux-android
powershell -ExecutionPolicy Bypass -File scripts/fetch-litert.ps1 -Platform android_arm64
$env:ANDROID_HOME = "D:\Android\Sdk"
$env:NDK_HOME = "D:\Android\Sdk\ndk\<版本>"
$env:CARGO_TARGET_DIR = "D:\rummage-target-android"
npx tauri android build --debug --target aarch64 --apk
```

</details>

---

## 💻 技术栈

<div align="center">
  <br>
  <a href="https://tauri.app/"><img src="https://img.shields.io/badge/Tauri_2-24C8DB?style=for-the-badge&logo=tauri&logoColor=white" alt="Tauri 2" /></a>
  <a href="https://www.rust-lang.org/"><img src="https://img.shields.io/badge/Rust-000000?style=for-the-badge&logo=rust&logoColor=white" alt="Rust" /></a>
  <a href="https://react.dev/"><img src="https://img.shields.io/badge/React_19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React 19" /></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-007ACC?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" /></a>
  <a href="https://tailwindcss.com/"><img src="https://img.shields.io/badge/Tailwind_CSS_3-38B2AC?style=for-the-badge&logo=tailwind-css&logoColor=white" alt="Tailwind CSS 3" /></a>
  <a href="https://www.vulkan.org/"><img src="https://img.shields.io/badge/Vulkan-AC162C?style=for-the-badge&logo=vulkan&logoColor=white" alt="Vulkan" /></a>
  <a href="https://sqlite.org/"><img src="https://img.shields.io/badge/SQLite-003B57?style=for-the-badge&logo=sqlite&logoColor=white" alt="SQLite" /></a>
  <br>
  <br>
</div>

## 📄 许可与致谢

本项目基于 [MIT License](LICENSE) 开源。

- 模型 [EmbeddingGemma 2](https://huggingface.co/google/embeddinggemma-2)（Apache 2.0）与高通 NPU 所需的 QNN 运行库（高通专有许可）均由用户按需下载，不随程序分发。
- 随程序分发的 llama.cpp（MIT）、FFmpeg（LGPL v3，独立进程调用）、LiteRT-LM（Apache 2.0）、字体及其他依赖的完整许可清单见应用内 <b>「设置 → 关于 → 第三方许可」</b>（[`src/assets/third-party-notices.txt`](src/assets/third-party-notices.txt)），FFmpeg 源码获取方式见 [`third-party-licenses/FFmpeg-NOTICE.txt`](third-party-licenses/FFmpeg-NOTICE.txt)。

**致谢**

- [DigUp](https://github.com/ARahim3/DigUp)：同为基于 EmbeddingGemma 2 的本地文件语义搜索器，在 llama.cpp 版本选择、音视频预处理与评测基线上给予了重要参考。
- [EmbeddingGemma 2](https://gemma.ai/models/embeddinggemma/model-card-v2/)（[Google DeepMind](https://deepmind.google/)）、[llama.cpp](https://github.com/ggml-org/llama.cpp)、[Vulkan](https://www.vulkan.org/)、[LiteRT-LM](https://github.com/google-ai-edge/LiteRT-LM)、[Xberg](https://github.com/xberg-io/xberg)、[FFmpeg](https://ffmpeg.org/)、[Tauri](https://tauri.app/)、[SQLite](https://sqlite.org/)、[Hugging Face](https://huggingface.co/)、[魔搭 ModelScope](https://modelscope.cn/)、[Lobe Icons](https://github.com/lobehub/lobe-icons) 以及所有依赖的作者。

特别致谢：[LINUX DO](https://linux.do)

## 💜 赞助支持

<div align="center">

如果这个项目对你有帮助，欢迎通过爱发电赞助支持，你的每一份鼓励都是持续更新的动力！

<br>
<br>

<a href="https://www.ifdian.net/a/cooksleep">
  <img src="https://img.shields.io/badge/%E7%88%B1%E5%8F%91%E7%94%B5-%E8%B5%9E%E5%8A%A9%E4%BD%9C%E8%80%85-946ce6?style=for-the-badge&logo=data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0id2hpdGUiPjxwYXRoIGQ9Ik0xMiAyMS4zNWwtMS40NS0xLjMyQzUuNCAxNS4zNiAyIDEyLjI4IDIgOC41IDIgNS40MiA0LjQyIDMgNy41IDNjMS43NCAwIDMuNDEuODEgNC41IDIuMDlDMTMuMDkgMy44MSAxNC43NiAzIDE2LjUgMyAxOS41OCAzIDIyIDUuNDIgMjIgOC41YzAgMy43OC0zLjQgNi44Ni04LjU1IDExLjU0TDEyIDIxLjM1eiIvPjwvc3ZnPg==&logoColor=white" alt="爱发电赞助" />
</a>

<br>
<br>

</div>

## ⭐ Star History

<div align="center">
  <a href="https://www.star-history.com/?repos=CookSleep%2FRummage&type=date&legend=top-left">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=CookSleep/Rummage&type=date&theme=dark&legend=top-left" />
      <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=CookSleep/Rummage&type=date&legend=top-left" />
      <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=CookSleep/Rummage&type=date&legend=top-left" />
    </picture>
  </a>
</div>
