<div align="center">

<img src="src-tauri/icons/source.svg" alt="Rummage" width="128" height="128">

# Rummage

[![GitHub Repo stars](https://img.shields.io/github/stars/CookSleep/Rummage?style=flat-square&color=eab308)](https://github.com/CookSleep/Rummage/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/CookSleep/Rummage?style=flat-square&color=3b82f6)](https://github.com/CookSleep/Rummage/network/members)
[![License](https://img.shields.io/badge/license-MIT-10b981?style=flat-square)](LICENSE)
[![Release](https://img.shields.io/github/v/release/CookSleep/Rummage?style=flat-square)](https://github.com/CookSleep/Rummage/releases/latest)
[![Windows](https://img.shields.io/badge/Windows-10%20%2F%2011-0078D4?style=flat-square)](#windows-install)
[![Android](https://img.shields.io/badge/Android-11%2B-3DDC84?style=flat-square&logo=android&logoColor=white)](#android-install)

[简体中文](README.md) | English | [Русский](README.ru.md)

**A local multimodal semantic file search app powered by EmbeddingGemma 2**

Available for Windows and Android. Find documents, photos, screenshots, audio recordings, and videos inside your chosen folders using natural language or image search.<br>
Hardware-accelerated (Vulkan / NPU) with exact timestamps, highlighted screenshot regions, CLI & MCP integration—100% offline so your data never leaves your device.

<br>

[![Download Rummage for Windows](https://img.shields.io/badge/Windows-Download%20Installer-0078D4?style=for-the-badge&logo=github&logoColor=white)](https://github.com/CookSleep/Rummage/releases/latest)
&nbsp;&nbsp;&nbsp;
[![Download Rummage for Android](https://img.shields.io/badge/Android-Download%20APK-3DDC84?style=for-the-badge&logo=android&logoColor=white)](https://github.com/CookSleep/Rummage/releases/latest)

</div>

---

## 📸 Preview

<details>
<summary><b>Click to expand screenshots</b></summary>
<br>

<div align="center">
  <b>Clean main interface</b><br>
  <img src="docs/images/example_pc_1.en.jpg" alt="Rummage desktop main interface" />
</div>

<br>

<div align="center">
  <b>Search “cooking” to find matching video clips and recipe screenshots together</b><br>
  <img src="docs/images/example_pc_2.en.jpg" alt="Rummage desktop multimodal search results and video preview" />
</div>

<br>

<div align="center">
  <b>Ask a question directly and highlight the exact answering section in a long screenshot</b><br>
  <img src="docs/images/example_pc_3.en.jpg" alt="Rummage highlighted region in a long screenshot" />
</div>

<br>

<div align="center">
  <b>Benchmark CPU and GPUs to automatically pick the fastest device</b><br>
  <img src="docs/images/example_pc_4.en.jpg" alt="Rummage hardware device benchmark" />
</div>

<br>

<div align="center">
  <b>Android search results</b><br>
  <img src="docs/images/example_mb_1.en.jpg" alt="Rummage Android search results" width="360" />
</div>

<br>

<div align="center">
  <b>Android document details showing highlighted matched passages</b><br>
  <img src="docs/images/example_mb_2.en.jpg" alt="Rummage Android document match preview" width="360" />
</div>

</details>

---

## ✨ Features

- **Natural-language multimodal search**: Powered by [Google DeepMind](https://deepmind.google/)’s [EmbeddingGemma 2](https://gemma.ai/models/embeddinggemma/model-card-v2/), describe what you want in [English, Chinese, Russian, or 100+ other languages](https://gemma.ai/models/embeddinggemma/model-card-v2/) to search documents, photos, screenshots, audio, and video together—combined with file-name and full-text keyword matching, plus type, folder, and date filters.
- **Image search & find similar**: Pick, drag-and-drop, or `Ctrl+V` paste any image to search, optionally refined with text (e.g. “same dog on grass”); turn any result into a new query with one click via **Find similar** across file types.
- **Exact hit locations & direct jump**: Videos and audio mark and play from the matched timestamp, documents show page numbers and surrounding passages, and long screenshots box the matched region; on Windows, jump straight to the matched timestamp or page in supported media players and PDF readers.
- **Broad format coverage, cloud-placeholder safe**: Indexes PDF, Office, Markdown, and other documents (including embedded images, audio, and video) alongside common image, audio, and video formats (see [Supported Files](#supported-files)). Cloud-drive on-demand placeholder files are skipped and never downloaded.
- **Cross-platform hardware acceleration**: Uses Vulkan on Windows (NVIDIA, AMD, and Intel discrete or integrated GPUs) and prioritizes NPU on Android (selected Qualcomm Snapdragon, MediaTek Dimensity, and Google Tensor chips, falling back to GPU or CPU), automatically benchmarking and selecting the fastest device.
- **Quiet background indexing, searchable immediately**: Watches only your chosen folders with `.gitignore`-style exclusion rules and live file tracking. Automatically pauses or throttles for battery, fullscreen apps, or device heat; files become searchable as soon as they are indexed, and parameter changes only rebuild affected entries.
- **CLI, MCP & AI Skill (Windows)**: Includes the `rummage-core` CLI and an MCP server with one-click setup in **Settings → Agent** for Claude Code, Codex, Claude Desktop, Cursor, VS Code, and OpenCode, with CSV, JSON, and path-list export.
- **100% local, read-only & multilingual**: All recognition and indexing run locally with zero telemetry—network access is only used for model downloads and update checks, and your files are never modified, moved, or deleted. Includes Simplified Chinese, English, and Russian UI, portable config export/import, and in-app updates.

---

## 🚀 Installation & Usage

Supports **64-bit Windows 10 / 11** and **Android 11+ (`arm64`)**, with built-in in-app updates on both platforms.

On first launch, follow the five-step wizard: **Choose folders → File types → Download models → Test devices → Estimate**. Models download from Hugging Face with integrity verification (ModelScope mirror, proxy, and local file import supported). Indexing runs in the background while you search immediately.

<a id="windows-install"></a>
<details>
<summary><strong>🖥️ Windows Installation & Usage</strong></summary>

**System Requirements**
- 64-bit Windows 10 / 11.
- Disk space: ~310 MB for the text model, ~555 MB for the image & media model (downloaded only when images, audio, or video are enabled), plus space for the index.
- Optional GPU: a Vulkan-capable discrete or integrated GPU significantly speeds up indexing.

**Installation**
1. Download the `_x64-setup.exe` installer from [Releases](https://github.com/CookSleep/Rummage/releases/latest).
2. The installer is not code-signed. If Windows SmartScreen appears, click **More info → Run anyway**.
3. Installs per current user without administrator privileges. Defaults to `%LOCALAPPDATA%\Rummage` and can be changed to any regular user-writable folder (such as `D:\Apps\Rummage`); avoid `C:\Program Files`.
4. “Add to PATH” is checked by default so you can run `rummage-core` directly in a terminal. Data lives in `<install-dir>\data` by default and can be moved to another drive in **Settings → Data**.

**Desktop Highlights**
- **Jump to timestamp or page**: Opens directly at the matched timestamp or page when your default app supports it (VLC, mpv, PotPlayer, MPC-HC / MPC-BE, SumatraPDF, Adobe Acrobat / Reader, Microsoft Edge).
- **Shortcuts**: Arrow keys to navigate, `Enter` to open, `Ctrl+Enter` to reveal in File Explorer, `Space` to toggle details.

</details>

<a id="android-install"></a>
<details>
<summary><strong>📱 Android Installation & Usage</strong></summary>

**System Requirements**
- Android 11 or later, 64-bit (`arm64`) device.
- Storage: ~520–650 MB for models (varies by SoC), plus space for the index.
- Devices with a supported NPU model (selected Qualcomm Snapdragon, MediaTek Dimensity, and Google Tensor chips) use NPU first (Qualcomm devices download the ~8 MB QNN runtime on demand from Maven Central), falling back to GPU or CPU if NPU is unavailable.

**Installation & Permissions**
1. Download `_android-arm64.apk` from [Releases](https://github.com/CookSleep/Rummage/releases/latest) and install it (allow installing unknown apps when prompted).
2. Grant “All files access” on first launch—Rummage only reads your selected folders (one-tap presets for `DCIM`, `Pictures`, `Download`, and `Documents`) and never modifies or deletes files.

> Some Android ROMs suspend apps shortly after going to the background. If indexing pauses when the screen locks or you switch apps, open **Settings → Resources → Background running** and allow background activity in the system App Info battery settings.

</details>

<a id="cli-mcp"></a>
<details>
<summary><strong>🤖 CLI & MCP Integration (Windows)</strong></summary>

With “Add to PATH” checked during installation, run `rummage-core` directly (the background service starts automatically if needed):

```bash
rummage-core search keyboard unboxing video --type video --limit 10
rummage-core search on grass --image "D:\Photos\corgi.jpg"
rummage-core search husky --since 2026-01-01 --folder "D:\Photos" --json
rummage-core context <hit-id>
rummage-core status
rummage-core folders add "D:\Docs" --exclude "*.tmp"
rummage-core pause --minutes 60
```

- Run `rummage-core` with no arguments to see all commands. `--json` outputs single-line JSON; exit codes: `0` results found or succeeded, `1` no results, `2` error.
- Device selection, model management, clearing the index, and changing the data folder are managed in the Rummage app.

**MCP & Skill**

Add the MCP server and install the bundled Skill in one click under **Settings → Agent** (Skills auto-update on app startup), or configure `rummage-core mcp` (stdio) manually—for example in Claude Code:

```bash
claude mcp add --scope user rummage -- rummage-core mcp
```

Exposes `search_files`, `get_hit_context`, `save_search_results`, `index_status`, and folder, settings, pause, and failed-file tools. See [`skills/en/rummage/`](skills/en/rummage/) for client setup guides and the Skill.

</details>

<a id="supported-files"></a>
<details>
<summary><strong>📁 Supported Files & Exclusions</strong></summary>

- **Documents**: PDF, Word, Excel, PowerPoint, OpenDocument, RTF, TXT, Markdown, HTML, XML, CSV, JSON (embedded images, audio, and video are recognized as well).
- **Images**: JPG, PNG, WebP, BMP, TIFF, GIF, HEIC, AVIF (HEIC / AVIF on Windows require the corresponding system image extensions).
- **Audio**: MP3, M4A / AAC, WAV, FLAC, OGG / Opus, WMA, AMR.
- **Video**: MP4, MOV, MKV, WebM, AVI, WMV, FLV, TS / M2TS, 3GP.
- On Android, audio and video support follows the formats decodable by the system. Formats outside this list are indexed by file name and remain searchable.
- Supports `.gitignore`-style exclusion rules and excludes hidden files by default; on Android, `.`-prefixed files/folders and folders containing `.nomedia` are also skipped by default and remain customizable.

</details>

<a id="build-from-source"></a>
<details>
<summary><strong>🛠️ Building from Source</strong></summary>

Requires Node.js 24, Rust 1.92+, and the [Tauri Prerequisites](https://v2.tauri.app/start/prerequisites/). See [`AGENTS.md`](AGENTS.md) for development guidelines.

**Windows**

```powershell
npm install
powershell -ExecutionPolicy Bypass -File scripts/fetch-llama.ps1
powershell -ExecutionPolicy Bypass -File scripts/fetch-ffmpeg.ps1
npm run tauri:dev
```

Build the installer:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/fetch-llama.ps1 -Variant vulkan
npm run tauri:build
```

- Fetch scripts download prebuilt llama.cpp runtimes and LGPL FFmpeg builds, verify pinned SHA-256 hashes, and cache them under `.cache/third-party/`.
- `tauri:build` requires `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. For self-distribution, generate a key with `npx tauri signer generate` and update `plugins.updater.pubkey` and the updater endpoint in `src-tauri/tauri.conf.json`.

**Android**

Additionally requires Android SDK, NDK, and Windows Developer Mode (set `CARGO_TARGET_DIR` to an ASCII-only path for NDK’s linker wrapper):

```powershell
rustup target add aarch64-linux-android
powershell -ExecutionPolicy Bypass -File scripts/fetch-litert.ps1 -Platform android_arm64
$env:ANDROID_HOME = "D:\Android\Sdk"
$env:NDK_HOME = "D:\Android\Sdk\ndk\<version>"
$env:CARGO_TARGET_DIR = "D:\rummage-target-android"
npx tauri android build --debug --target aarch64 --apk
```

</details>

---

## 💻 Tech Stack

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

## 📄 License & Acknowledgments

Open-sourced under the [MIT License](LICENSE).

- The [EmbeddingGemma 2](https://huggingface.co/google/embeddinggemma-2) models (Apache 2.0) and the Qualcomm QNN runtime for Qualcomm NPUs (Qualcomm proprietary license) are downloaded on demand by the user and not bundled with the app.
- Licenses for bundled components—llama.cpp (MIT), FFmpeg (LGPL v3, invoked as an external binary), LiteRT-LM (Apache 2.0), fonts, and other dependencies—are available in-app under **Settings → About → Third-party licenses** ([`src/assets/third-party-notices.txt`](src/assets/third-party-notices.txt)); FFmpeg source availability details are in [`third-party-licenses/FFmpeg-NOTICE.txt`](third-party-licenses/FFmpeg-NOTICE.txt).

**Acknowledgments**

- [DigUp](https://github.com/ARahim3/DigUp): Another local semantic file search app built on EmbeddingGemma 2 and a key reference for llama.cpp version selection, audio/video preprocessing, and evaluation baselines.
- [EmbeddingGemma 2](https://gemma.ai/models/embeddinggemma/model-card-v2/) ([Google DeepMind](https://deepmind.google/)), [llama.cpp](https://github.com/ggml-org/llama.cpp), [Vulkan](https://www.vulkan.org/), [LiteRT-LM](https://github.com/google-ai-edge/LiteRT-LM), [Xberg](https://github.com/xberg-io/xberg), [FFmpeg](https://ffmpeg.org/), [Tauri](https://tauri.app/), [SQLite](https://sqlite.org/), [Hugging Face](https://huggingface.co/), [ModelScope](https://modelscope.cn/), [Lobe Icons](https://github.com/lobehub/lobe-icons), and the authors of all other dependencies.

Special thanks: [LINUX DO](https://linux.do)

## 💜 Support

<div align="center">

If you find this project useful, consider supporting development on Afdian!

<br>
<br>

<a href="https://www.ifdian.net/a/cooksleep">
  <img src="https://img.shields.io/badge/Afdian-Sponsor-946ce6?style=for-the-badge&logo=data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0id2hpdGUiPjxwYXRoIGQ9Ik0xMiAyMS4zNWwtMS40NS0xLjMyQzUuNCAxNS4zNiAyIDEyLjI4IDIgOC41IDIgNS40MiA0LjQyIDMgNy41IDNjMS43NCAwIDMuNDEuODEgNC41IDIuMDlDMTMuMDkgMy44MSAxNC43NiAzIDE2LjUgMyAxOS41OCAzIDIyIDUuNDIgMjIgOC41YzAgMy43OC0zLjQgNi44Ni04LjU1IDExLjU0TDEyIDIxLjM1eiIvPjwvc3ZnPg==&logoColor=white" alt="Sponsor on Afdian" />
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
