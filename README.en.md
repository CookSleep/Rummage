<div align="center">

<img src="src-tauri/icons/source.svg" alt="Rummage" width="128" height="128">

# Rummage

[![License](https://img.shields.io/badge/license-MIT-10b981?style=flat-square)](LICENSE)
[![Release](https://img.shields.io/github/v/release/CookSleep/Rummage?style=flat-square)](https://github.com/CookSleep/Rummage/releases/latest)
[![Windows](https://img.shields.io/badge/Windows-10%20%2F%2011-0078D4?style=flat-square)](#-installation)
[![Android](https://img.shields.io/badge/Android-11%2B-3DDC84?style=flat-square&logo=android&logoColor=white)](#-installation)

[简体中文](README.md) · English · [Русский](README.ru.md)

**A local multimodal semantic file search app**

Ever struggled to find that meme in a chat or dig up a buried file? Try Rummage!<br>
Describe what a file contains in a single sentence to find documents, photos, screenshots, audio recordings, and videos inside the folders you choose—or search by image.<br>
Even fuzzy descriptions, cross-modal queries, or direct questions return accurate results.<br>
Powered by [Google DeepMind](https://deepmind.google/)'s [EmbeddingGemma 2](https://gemma.ai/models/embeddinggemma/model-card-v2/), running 100% locally so your data never leaves your device.

</div>

---

## 📸 Preview

<details>
<summary><b>Click to expand screenshots</b></summary>
<br>

<div align="center">
  <b>Clean main interface</b><br>
  <img src="docs/images/example_pc_1.en.jpg" alt="Desktop main interface" />
</div>

<br>

<div align="center">
  <b>Search "cooking" to find matching videos and screenshots</b><br>
  <img src="docs/images/example_pc_2.en.jpg" alt="Desktop search results and video details" />
</div>

<br>

<div align="center">
  <b>Ask a question directly and locate the exact section in a long screenshot</b><br>
  <img src="docs/images/example_pc_3.en.jpg" alt="Highlighted region in a long screenshot" />
</div>

<br>

<div align="center">
  <b>Benchmark CPU and GPUs to automatically pick the fastest device</b><br>
  <img src="docs/images/example_pc_4.en.jpg" alt="Device benchmark" />
</div>

<br>

<div align="center">
  <b>Android search results</b><br>
  <img src="docs/images/example_mb_1.en.jpg" alt="Android search results" width="360" />
</div>

<br>

<div align="center">
  <b>Android document details showing matched passages</b><br>
  <img src="docs/images/example_mb_2.en.jpg" alt="Android document details" width="360" />
</div>
</details>

---

## ✨ Features

### 🔍 Search by Content
- **Natural-language queries**: Describe what you are looking for, such as `"keyboard unboxing video"` or `"husky lying on a sofa"`, in [English, Chinese, or 100+ other languages](https://gemma.ai/models/embeddinggemma/model-card-v2/). Also matches file names and exact words inside documents.
- **Search by image**: Click the button on the right of the search bar to pick an image; on Windows you can also drag and drop an image into the window or press `Ctrl+V` to paste a screenshot or copied image. Combine with text such as `"same dog on grass"`.
- **Find similar**: Use any result as a new query to find similar images, documents, audio, or videos.
- **Filters**: Narrow results by file type, folder (or specific subfolders), and modified date.
- **Hit locations**: Videos and audio mark the matched time range, documents show page numbers and matched passages, and long screenshots highlight the matched region.
- **Match scores**: Each result shows a match score, with lower-match results collapsed at the bottom so genuinely relevant results stay on top.

### 📁 Supported Files
- **Documents**: PDF, Word, Excel, PowerPoint, OpenDocument, RTF, TXT, Markdown, HTML, XML, CSV, JSON. Embedded images, audio, and video inside documents are recognized as well.
- **Images**: JPG, PNG, WebP, BMP, TIFF, GIF, HEIC, AVIF (HEIC / AVIF on Windows require the corresponding system image extensions).
- **Audio**: MP3, M4A / AAC, WAV, FLAC, OGG / Opus, WMA, AMR.
- **Video**: MP4, MOV, MKV, WebM, AVI, WMV, FLV, TS / M2TS, 3GP.
- On Android, audio and video support follows the formats decodable by the system. Other files are indexed by file name and remain searchable.

### 🖼️ Results & Preview
- **Masonry grid**: Images and videos display thumbnails directly, ordered by match.
- **Detail preview**: View full images, play videos and audio starting from the matched timestamp, and read matched document snippets with surrounding paragraphs. Click an image to open it in the system viewer; click a path to copy it.
- **Open directly at 03:12**: On Windows, when your default media player or PDF reader supports it, jump straight to the matched timestamp or page (VLC, mpv, PotPlayer, MPC-HC / MPC-BE, SumatraPDF, Adobe Acrobat / Reader, Microsoft Edge).
- **Desktop shortcuts**: Arrow keys to navigate, `Enter` to open, `Ctrl+Enter` to reveal in File Explorer, and `Space` to toggle details.
- **Android file actions**: Open with another app, show in the file manager, or share directly.

### ⚙️ Indexing & Settings
- **Only your chosen folders**: Supports `.gitignore`-style exclusion rules and automatically tracks file additions, edits, and deletions. Hidden files are excluded by default; on Android, adding a folder pre-fills exclusions for `.`-prefixed files and folders (thumbnails, app caches, etc.) and skips folders containing `.nomedia` by default—all customizable in exclusion rules.
- **Automatic device selection**: Tests CPU and GPUs (Vulkan) on Windows, and CPU, GPU, and NPU on Android, automatically selecting the fastest device that passes verification.
- **Quiet background work**: On Windows, automatically pauses on battery or during fullscreen apps and can minimize to the system tray when closed. On Android, shows progress in notifications, pauses on low battery and resumes when plugged in, optionally pauses on battery or while the screen is on, and slows down or pauses when the device gets too warm. You can also pause manually at any time.
- **Never touches cloud placeholders**: Cloud-drive on-demand placeholder files are skipped and never downloaded.
- **Tunable parameters**: Adjust chunk length, image recognition detail, video recognition mode, match thresholds, and more in Settings. Changing a parameter that affects the index rebuilds only the affected portion in the background while the existing index remains searchable.
- **Portable configuration**: Export folders, exclusion rules, and parameters to a config file and import them on devices of the same platform. On Windows, you can move the data folder to another drive.
- **Multilingual interface**: Supports Simplified Chinese, English, and Russian, following your system language by default or switchable anytime in **Settings → Appearance**.

### 🤖 CLI, MCP & Skill (Windows)
- **CLI**: `rummage-core` lets you search, check status, and manage folders and settings from scripts and launchers.
- **MCP & Skill**: Lets AI tools such as Claude Code, Codex, Claude Desktop, Cursor, VS Code, and OpenCode search your files directly and export results as CSV, JSON, or a path list. In **Settings → Agent**, you can add the MCP server and install the bundled Skill in one click; installed Skills update automatically on app startup.

---

## 💻 System Requirements

**Windows**
- 64-bit Windows 10 / 11.
- Disk space: ~310 MB for the text model, ~555 MB for the image & media model (only needed when images, audio, or video are enabled), plus space for the index (estimated during onboarding).
- Optional GPU: a Vulkan-capable discrete or integrated GPU significantly speeds up indexing.

**Android**
- Android 11 or later, 64-bit (`arm64`) device.
- Storage: ~520–650 MB for models (varies by SoC), plus space for the index (estimated during onboarding).
- Devices with a supported NPU model (selected Qualcomm Snapdragon, MediaTek Dimensity, and Google Tensor chips) use the NPU first for the highest speed and lowest power draw; other devices use GPU or CPU.

## 📦 Installation

**Windows**

1. Download the installer ending in `_x64-setup.exe` from [Releases](https://github.com/CookSleep/Rummage/releases/latest).
2. The installer is not code-signed. If Windows SmartScreen appears, click **More info → Run anyway**.
3. Installs per current user without administrator privileges. The default path is `%LOCALAPPDATA%\Rummage` and can be changed to any regular user-writable folder (such as `D:\Apps\Rummage`); avoid `C:\Program Files` or other administrator-protected locations.
4. "Add to PATH" is checked by default so you can run `rummage-core` directly in a terminal.

Data is stored in `<install-dir>\data` by default and can be changed in **Settings → Data**.

**Android**

1. Download the APK ending in `_android-arm64.apk` from [Releases](https://github.com/CookSleep/Rummage/releases/latest) and open it in your file manager to install. If prompted about installing unknown apps, allow your file manager or browser.
2. On first launch, grant "All files access": Rummage needs read access to the folders you select and never modifies or deletes your files.

Both platforms notify you when a new version is released and support downloading and installing updates in-app.

## 🚀 Getting Started

Launch Rummage and follow the five-step setup wizard:

1. **Choose folders**: Pick at least one folder to search. On Android, you can add `DCIM`, `Pictures`, `Download`, and `Documents` in one tap.
2. **File types**: Choose which types to recognize by content (documents, images, audio, video). When video is enabled, pick a recognition preset: objects, motion, or speech.
3. **Download models**: Downloaded from Hugging Face and verified after download. You can switch to ModelScope or configure a proxy if needed, or import already-downloaded model files. On Android, devices with an NPU model download it first (Qualcomm devices also download the ~8 MB QNN runtime from Maven Central); if NPU is unavailable, the general model is downloaded as a fallback.
4. **Test devices**: Verifies accuracy and speed on each device and selects the fastest one automatically; on Windows, you can also choose CPU only.
5. **Estimate**: Estimates indexing time and disk usage based on your file count and size.

Once finished, indexing runs in the background. You can search immediately while indexing is in progress—files become searchable as soon as they are processed.

> Some Android devices suspend apps a few seconds after going to the background even with battery optimization disabled. If indexing stops when the screen locks or you switch apps, open **Settings → Resources → Background running** and follow the prompt to allow background activity in the system App Info battery settings.

## 🤖 CLI & MCP

If "Add to PATH" was checked during installation, you can run `rummage-core` directly; otherwise pass the full path to `rummage-core.exe` in the installation folder. The CLI starts the background service automatically if it is not running.

```
rummage-core search keyboard unboxing video --type video --limit 10
rummage-core search on grass --image "D:\Photos\corgi.jpg"
rummage-core search husky --since 2026-01-01 --folder "D:\Photos" --json
rummage-core context <hit-id>
rummage-core status
rummage-core folders add "D:\Docs" --exclude "*.tmp"
rummage-core settings
rummage-core pause --minutes 60
rummage-core failed retry
```

- Run `rummage-core` with no arguments to see all commands and options.
- `--json` outputs single-line JSON for scripting. Exit codes: `0` results found or succeeded, `1` no results, `2` error.
- Device selection, downloading or removing models, clearing the index, and changing the data folder are managed in the Rummage app.

**MCP**: Add it in one click under **Settings → Agent**, or configure your AI tool to run `rummage-core mcp` (stdio), for example in Claude Code:

```
claude mcp add --scope user rummage -- rummage-core mcp
```

Provides `search_files`, `get_hit_context`, `index_status`, and tools for managing folders, settings, pausing, and failed files. See `skills\en\rummage\` in the installation directory or [`skills/en/rummage/`](skills/en/rummage/) in this repository for client setup guides and the Skill.

## 🔒 Data & Privacy

- 100% local inference: file contents, indexes, and search history never leave your device, and no telemetry is collected.
- Network access is used only to download models and check for updates.
- Rummage never modifies, moves, or deletes your files; all application data lives in the data folder (app-private storage on Android) and nothing is written into indexed folders.
- Removing a folder deletes only its index. On Windows, uninstalling lets you optionally delete app data, and indexed folders are never touched under any circumstance.

## 🛠️ Building from Source

Requires Node.js 24, Rust (1.92+), and the Tauri build environment—see [Tauri Prerequisites](https://v2.tauri.app/start/prerequisites/).

**Windows**

```powershell
npm install
powershell -ExecutionPolicy Bypass -File scripts/fetch-llama.ps1
powershell -ExecutionPolicy Bypass -File scripts/fetch-ffmpeg.ps1
npm run tauri:dev
```

To build the installer:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/fetch-llama.ps1 -Variant vulkan
npm run tauri:build
```

- The fetch scripts download prebuilt llama.cpp runtimes and LGPL builds of FFmpeg, verify pinned SHA-256 hashes, and cache them in `.cache/third-party/`.
- `tauri:build` requires `TAURI_SIGNING_PRIVATE_KEY` (key contents or file path) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` to sign update packages. For self-distribution, generate your own key with `npx tauri signer generate` and update `plugins.updater.pubkey` and the updater endpoint in `src-tauri/tauri.conf.json`.

**Android**

Additionally requires Android SDK, NDK, and Windows Developer Mode enabled:

```powershell
rustup target add aarch64-linux-android
powershell -ExecutionPolicy Bypass -File scripts/fetch-litert.ps1 -Platform android_arm64
$env:ANDROID_HOME = "D:\Android\Sdk"
$env:NDK_HOME = "D:\Android\Sdk\ndk\<version>"
$env:CARGO_TARGET_DIR = "D:\rummage-target-android"
npx tauri android build --debug --target aarch64 --apk
```

- `fetch-litert.ps1` downloads and verifies the LiteRT-LM runtime and NPU dispatch libraries. NDK's linker wrapper cannot handle non-ASCII paths, so set `CARGO_TARGET_DIR` to an ASCII-only path.
- See [`AGENTS.md`](AGENTS.md) for development guidelines.

## 📄 License

Open-sourced under the [MIT License](LICENSE).

- The [EmbeddingGemma 2](https://huggingface.co/google/embeddinggemma-2) models are released under the Apache 2.0 license, downloaded by the user, and not bundled with the app. The Qualcomm QNN runtime for Qualcomm NPUs is under Qualcomm's proprietary license, downloaded on demand only on supported Qualcomm NPU devices, and not bundled with the app.
- Licenses for bundled components—llama.cpp (MIT), FFmpeg (LGPL v3, invoked as an external binary), LiteRT-LM and NPU dispatch libraries (Apache 2.0), fonts, and other dependencies—are available in-app under **Settings → About → Third-party licenses** (source text in [`src/assets/third-party-notices.txt`](src/assets/third-party-notices.txt)). FFmpeg source availability details are in [`third-party-licenses/FFmpeg-NOTICE.txt`](third-party-licenses/FFmpeg-NOTICE.txt).

## 🙏 Acknowledgments

Rummage stands on the shoulders of many great projects:

- [DigUp](https://github.com/ARahim3/DigUp): Another local semantic file search app built on EmbeddingGemma 2 and a key reference for Rummage's llama.cpp version selection, audio handling, video frame sampling, `.ts` detection, and evaluation baseline.
- [EmbeddingGemma 2](https://gemma.ai/models/embeddinggemma/model-card-v2/) ([Google DeepMind](https://deepmind.google/)): The multimodal embedding model placing text, images, audio, and video into a shared vector space that powers Rummage's search.
- [llama.cpp](https://github.com/ggml-org/llama.cpp): Desktop inference engine running models on CPU and GPU.
- [Vulkan](https://www.vulkan.org/) (Khronos Group): Cross-vendor graphics and compute API enabling NVIDIA, AMD, and Intel discrete and integrated GPUs.
- [LiteRT-LM](https://github.com/google-ai-edge/LiteRT-LM): Mobile inference engine running models on NPU, GPU, and CPU.
- [Xberg](https://github.com/xberg-io/xberg): Extracts text and embedded media from PDF, Office, and other document formats.
- [FFmpeg](https://ffmpeg.org/): Desktop audio and video decoding.
- [Tauri](https://tauri.app/): Builds both the Windows and Android apps from one codebase.
- [SQLite](https://sqlite.org/): Stores the index and metadata.
- [Hugging Face](https://huggingface.co/) and [ModelScope](https://modelscope.cn/): Model hosting and download mirrors.
- [Lobe Icons](https://github.com/lobehub/lobe-icons): AI tool icons in **Settings → Agent**.

And the authors of all other dependencies listed under **Settings → About → Third-party licenses**.

Special thanks: [LINUX DO](https://linux.do)
