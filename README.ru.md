<div align="center">

<img src="src-tauri/icons/source.svg" alt="Rummage" width="128" height="128">

# Rummage

[![GitHub Repo stars](https://img.shields.io/github/stars/CookSleep/Rummage?style=flat-square&color=eab308)](https://github.com/CookSleep/Rummage/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/CookSleep/Rummage?style=flat-square&color=3b82f6)](https://github.com/CookSleep/Rummage/network/members)
[![License](https://img.shields.io/badge/license-MIT-10b981?style=flat-square)](LICENSE)
[![Release](https://img.shields.io/github/v/release/CookSleep/Rummage?style=flat-square)](https://github.com/CookSleep/Rummage/releases/latest)
[![Windows](https://img.shields.io/badge/Windows-10%20%2F%2011-0078D4?style=flat-square)](#windows-install)
[![Android](https://img.shields.io/badge/Android-11%2B-3DDC84?style=flat-square&logo=android&logoColor=white)](#android-install)

[简体中文](README.md) | [English](README.en.md) | Русский

**Локальный мультимодальный семантический поиск по файлам на базе EmbeddingGemma 2**

Доступно для Windows и Android. Ищите документы, фото, скриншоты, аудиозаписи и видео в выбранных папках по описанию на естественном языке или по изображению.<br>
Аппаратное ускорение (Vulkan / NPU), точные таймкоды и области на скриншотах, CLI и MCP — полностью офлайн, ваши данные не покидают устройство.

<br>

[![Скачать Rummage для Windows](https://img.shields.io/badge/Windows-%D0%A1%D0%BA%D0%B0%D1%87%D0%B0%D1%82%D1%8C%20%D1%83%D1%81%D1%82%D0%B0%D0%BD%D0%BE%D0%B2%D1%89%D0%B8%D0%BA-0078D4?style=for-the-badge&logo=github&logoColor=white)](https://github.com/CookSleep/Rummage/releases/latest)
&nbsp;&nbsp;&nbsp;
[![Скачать Rummage для Android](https://img.shields.io/badge/Android-%D0%A1%D0%BA%D0%B0%D1%87%D0%B0%D1%82%D1%8C%20APK-3DDC84?style=for-the-badge&logo=android&logoColor=white)](https://github.com/CookSleep/Rummage/releases/latest)

</div>

---

## 📸 Скриншоты

<details>
<summary><b>Нажмите, чтобы развернуть скриншоты</b></summary>
<br>

<div align="center">
  <b>Лаконичный главный интерфейс</b><br>
  <img src="docs/images/example_pc_1.ru.jpg" alt="Главный интерфейс Rummage на ПК" />
</div>

<br>

<div align="center">
  <b>Поиск по запросу «готовка»: одновременно находит фрагменты видео и длинный скриншот с рецептом</b><br>
  <img src="docs/images/example_pc_2.ru.jpg" alt="Результаты мультимодального поиска и просмотр видео в Rummage" />
</div>

<br>

<div align="center">
  <b>Прямой вопрос: автоматически находит и выделяет нужный фрагмент на длинном скриншоте</b><br>
  <img src="docs/images/example_pc_3.ru.jpg" alt="Подсветка найденной области на длинном скриншоте в Rummage" />
</div>

<br>

<div align="center">
  <b>Автоматический тест CPU и видеокарт с выбором самого быстрого устройства</b><br>
  <img src="docs/images/example_pc_4.ru.jpg" alt="Тестирование оборудования в Rummage" />
</div>

<br>

<div align="center">
  <b>Результаты поиска на Android</b><br>
  <img src="docs/images/example_mb_1.ru.jpg" alt="Результаты поиска Rummage на Android" width="360" />
</div>

<br>

<div align="center">
  <b>Просмотр документа на Android с подсветкой найденного фрагмента</b><br>
  <img src="docs/images/example_mb_2.ru.jpg" alt="Просмотр найденного фрагмента документа на Android" width="360" />
</div>

</details>

---

## ✨ Ключевые возможности

- **Кросс-модальный поиск естественным языком**: на базе [EmbeddingGemma 2](https://gemma.ai/models/embeddinggemma/model-card-v2/) от [Google DeepMind](https://deepmind.google/) — опишите содержимое одной фразой на [русском, английском, китайском или более чем 100 других языках](https://gemma.ai/models/embeddinggemma/model-card-v2/), чтобы одновременно искать документы, фото, скриншоты, аудио и видео с учётом имён файлов, точных совпадений текста и фильтров по типу, папке и дате.
- **Поиск по изображению и похожие файлы**: выберите картинку, перетащите её в окно или вставьте скриншот через `Ctrl+V` — при желании уточните текстом (например, «та же собака на траве»). Любой результат можно в один клик использовать для поиска похожих файлов других и тех же типов.
- **Точное место совпадения и прямой переход**: видео и аудио воспроизводятся с найденного таймкода, документы показывают номер страницы и соседние абзацы, на длинных скриншотах подсвечивается нужная область; на Windows поддерживаемые плееры и PDF-просмотрщики открываются сразу на нужном моменте или странице.
- **Широкая поддержка форматов без лишних загрузок из облака**: распознаёт PDF, Office, Markdown и другие документы (включая встроенные изображения, аудио и видео), а также популярные медиаформаты (см. [Поддерживаемые файлы](#supported-files)). Облачные файлы-заполнители с загрузкой по требованию пропускаются и не скачиваются.
- **Аппаратное ускорение и автовыбор устройства**: на Windows использует Vulkan (дискретные и встроенные видеокарты NVIDIA, AMD и Intel), на Android в первую очередь задействует NPU (поддерживаемые чипы Qualcomm Snapdragon, MediaTek Dimensity и Google Tensor, далее GPU или CPU), автоматически тестируя и выбирая самое быстрое устройство.
- **Тихая фоновая индексация и мгновенный поиск**: индексирует только выбранные папки с правилами исключения `.gitignore` и автоматическим отслеживанием изменений; ставится на паузу или замедляется при работе от батареи, в полноэкранных приложениях и при нагреве. Искать можно уже во время индексации, а при изменении параметров перестраивается только затронутая часть.
- **CLI, MCP и ИИ-Skill (Windows)**: включает утилиту `rummage-core` и MCP-сервер с подключением в один клик в **Настройки → Агент** для Claude Code, Codex, Claude Desktop, Cursor, VS Code и OpenCode, а также экспорт результатов в CSV, JSON и список путей.
- **100% локально, только чтение и три языка**: распознавание и индексация выполняются на устройстве без телеметрии (сеть нужна только для загрузки моделей и проверки обновлений); файлы никогда не изменяются и не удаляются. Интерфейс доступен на русском, английском и упрощённом китайском языках, поддерживаются перенос конфигурации и обновления внутри приложения.

---

## 🚀 Установка и использование

Поддерживаются **64-разрядная Windows 10 / 11** и **Android 11+ (`arm64`)**; на обеих платформах работают обновления внутри приложения.

При первом запуске пройдите мастер из пяти шагов: **Выбор папок → Типы файлов → Загрузка моделей → Проверка устройств → Оценка**. Модели загружаются с Hugging Face с проверкой целостности (доступны зеркало ModelScope, прокси и импорт локальных файлов). Индексация идёт в фоне, а искать можно сразу.

<a id="windows-install"></a>
<details>
<summary><strong>🖥️ Установка и использование на Windows</strong></summary>

**Системные требования**
- 64-разрядная Windows 10 / 11.
- Место на диске: ~310 МБ для текстовой модели, ~555 МБ для модели изображений и медиа (скачивается только при включении изображений, аудио или видео), плюс место под индекс.
- Видеокарта (необязательно): дискретная или встроенная видеокарта с поддержкой Vulkan заметно ускоряет индексацию.

**Установка**
1. Скачайте установщик `_x64-setup.exe` на странице [Releases](https://github.com/CookSleep/Rummage/releases/latest).
2. Установщик не подписан сертификатом кода. При предупреждении SmartScreen нажмите **Подробнее → Выполнить в любом случае**.
3. Установка выполняется для текущего пользователя без прав администратора. Путь по умолчанию — `%LOCALAPPDATA%\Rummage` (можно выбрать любую обычную папку с правами записи, например `D:\Apps\Rummage`, но не `C:\Program Files`).
4. Пункт «Добавить в PATH» включён по умолчанию для запуска `rummage-core` из терминала. Данные хранятся в `<папка установки>\data` и переносятся на другой диск в **Настройки → Данные**.

**Полезные детали на ПК**
- **Переход к таймкоду или странице**: если поддерживается программой по умолчанию, файл открывается сразу на нужном месте (VLC, mpv, PotPlayer, MPC-HC / MPC-BE, SumatraPDF, Adobe Acrobat / Reader, Microsoft Edge).
- **Горячие клавиши**: стрелки для навигации, `Enter` для открытия, `Ctrl+Enter` для показа в Проводнике, `Пробел` для переключения панели подробностей.

</details>

<a id="android-install"></a>
<details>
<summary><strong>📱 Установка и использование на Android</strong></summary>

**Системные требования**
- Android 11 и выше, 64-разрядное устройство (`arm64`).
- Память: ~520–650 МБ для моделей (зависит от процессора), плюс место под индекс.
- Устройства с поддерживаемой NPU-моделью (часть чипов Qualcomm Snapdragon, MediaTek Dimensity и Google Tensor) сначала используют NPU (на Qualcomm дополнительно по требованию загружается среда QNN ~8 МБ из Maven Central); при недоступности NPU используется GPU или CPU.

**Установка и разрешения**
1. Скачайте `_android-arm64.apk` со страницы [Releases](https://github.com/CookSleep/Rummage/releases/latest) и установите его (разрешите установку из неизвестных источников при запросе).
2. При первом запуске выдайте разрешение «Доступ ко всем файлам» — Rummage работает только на чтение выбранных папок (в одно нажатие добавляются `DCIM`, `Pictures`, `Download`, `Documents`) и никогда не изменяет и не удаляет файлы.

> Некоторые оболочки Android приостанавливают приложения вскоре после перехода в фон. Если прогресс останавливается при блокировке экрана или переключении приложений, откройте **Настройки → Ресурсы → Работа в фоне** и разрешите фоновую работу в системных настройках батареи.

</details>

<a id="cli-mcp"></a>
<details>
<summary><strong>🤖 CLI и интеграция MCP (Windows)</strong></summary>

Если при установке отмечен пункт «Добавить в PATH», запускайте `rummage-core` напрямую (фоновая служба запустится автоматически):

```bash
rummage-core search распаковка клавиатуры --type video --limit 10
rummage-core search на траве --image "D:\Photos\corgi.jpg"
rummage-core search хаски --since 2026-01-01 --folder "D:\Photos" --json
rummage-core context <ID совпадения>
rummage-core status
rummage-core folders add "D:\Docs" --exclude "*.tmp"
rummage-core pause --minutes 60
```

- Запустите `rummage-core` без аргументов для списка всех команд. `--json` выводит однострочный JSON; коды возврата: `0` — есть результаты или успех, `1` — нет результатов, `2` — ошибка.
- Выбор устройства, управление моделями, очистка индекса и перенос каталога данных выполняются в приложении Rummage.

**MCP и Skill**

Подключите MCP-сервер и установите встроенный Skill в один клик через **Настройки → Агент** (Skill обновляется автоматически при запуске приложения) или настройте `rummage-core mcp` (stdio) вручную, например для Claude Code:

```bash
claude mcp add --scope user rummage -- rummage-core mcp
```

Доступны инструменты `search_files`, `get_hit_context`, `save_search_results`, `index_status`, а также управление папками, настройками, паузой и файлами с ошибками. Инструкции и Skill находятся в [`skills/ru/rummage/`](skills/ru/rummage/).

</details>

<a id="supported-files"></a>
<details>
<summary><strong>📁 Поддерживаемые файлы и правила исключения</strong></summary>

- **Документы**: PDF, Word, Excel, PowerPoint, OpenDocument, RTF, TXT, Markdown, HTML, XML, CSV, JSON (встроенные изображения, аудио и видео также распознаются).
- **Изображения**: JPG, PNG, WebP, BMP, TIFF, GIF, HEIC, AVIF (для HEIC / AVIF в Windows требуются соответствующие системные расширения изображений).
- **Аудио**: MP3, M4A / AAC, WAV, FLAC, OGG / Opus, WMA, AMR.
- **Видео**: MP4, MOV, MKV, WebM, AVI, WMV, FLV, TS / M2TS, 3GP.
- На Android поддержка аудио и видео зависит от системных декодеров. Остальные форматы индексируются по имени файла и тоже находятся в поиске.
- Поддерживаются правила исключения в синтаксисе `.gitignore`, скрытые файлы исключены по умолчанию; на Android также заранее исключаются файлы и папки, начинающиеся с `.`, и папки с `.nomedia` — всё это можно изменить.

</details>

<a id="build-from-source"></a>
<details>
<summary><strong>🛠️ Сборка из исходного кода</strong></summary>

Потребуются Node.js 24, Rust 1.92+ и окружение [Tauri Prerequisites](https://v2.tauri.app/start/prerequisites/). Правила разработки см. в [`AGENTS.md`](AGENTS.md).

**Windows**

```powershell
npm install
powershell -ExecutionPolicy Bypass -File scripts/fetch-llama.ps1
powershell -ExecutionPolicy Bypass -File scripts/fetch-ffmpeg.ps1
npm run tauri:dev
```

Сборка установщика:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/fetch-llama.ps1 -Variant vulkan
npm run tauri:build
```

- Скрипты загрузки скачивают готовые библиотеки llama.cpp и LGPL-сборку FFmpeg, сверяют хеши SHA-256 и кешируют их в `.cache/third-party/`.
- Для `tauri:build` требуются `TAURI_SIGNING_PRIVATE_KEY` и `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Для собственного распространения создайте ключ через `npx tauri signer generate` и обновите `plugins.updater.pubkey` и адрес обновлений в `src-tauri/tauri.conf.json`.

**Android**

Дополнительно нужны Android SDK, NDK и режим разработчика в Windows (укажите путь `CARGO_TARGET_DIR` только из латинских символов для обёртки компоновщика NDK):

```powershell
rustup target add aarch64-linux-android
powershell -ExecutionPolicy Bypass -File scripts/fetch-litert.ps1 -Platform android_arm64
$env:ANDROID_HOME = "D:\Android\Sdk"
$env:NDK_HOME = "D:\Android\Sdk\ndk\<версия>"
$env:CARGO_TARGET_DIR = "D:\rummage-target-android"
npx tauri android build --debug --target aarch64 --apk
```

</details>

---

## 💻 Стек технологий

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

## 📄 Лицензия и благодарности

Проект распространяется под лицензией [MIT License](LICENSE).

- Модели [EmbeddingGemma 2](https://huggingface.co/google/embeddinggemma-2) (Apache 2.0) и среда выполнения Qualcomm QNN для Qualcomm NPU (проприетарная лицензия Qualcomm) загружаются пользователем по требованию и не входят в поставку приложения.
- Лицензии включённых компонентов — llama.cpp (MIT), FFmpeg (LGPL v3, вызывается как отдельный исполняемый файл), LiteRT-LM (Apache 2.0), шрифтов и остальных зависимостей — доступны в приложении в разделе **Настройки → О программе → Сторонние лицензии** ([`src/assets/third-party-notices.txt`](src/assets/third-party-notices.txt)); сведения о получении исходного кода FFmpeg см. в [`third-party-licenses/FFmpeg-NOTICE.txt`](third-party-licenses/FFmpeg-NOTICE.txt).

**Благодарности**

- [DigUp](https://github.com/ARahim3/DigUp): ещё один локальный семантический поисковик файлов на базе EmbeddingGemma 2, послуживший важным ориентиром для выбора версии llama.cpp, обработки аудио и видео и базовой линии оценки качества.
- [EmbeddingGemma 2](https://gemma.ai/models/embeddinggemma/model-card-v2/) ([Google DeepMind](https://deepmind.google/)), [llama.cpp](https://github.com/ggml-org/llama.cpp), [Vulkan](https://www.vulkan.org/), [LiteRT-LM](https://github.com/google-ai-edge/LiteRT-LM), [Xberg](https://github.com/xberg-io/xberg), [FFmpeg](https://ffmpeg.org/), [Tauri](https://tauri.app/), [SQLite](https://sqlite.org/), [Hugging Face](https://huggingface.co/), [ModelScope](https://modelscope.cn/), [Lobe Icons](https://github.com/lobehub/lobe-icons) и авторы всех остальных зависимостей.

Особая благодарность: [LINUX DO](https://linux.do)

## 💜 Поддержать проект

<div align="center">

Если проект оказался для вас полезен, вы можете поддержать его разработку на Afdian!

<br>
<br>

<a href="https://www.ifdian.net/a/cooksleep">
  <img src="https://img.shields.io/badge/Afdian-Sponsor-946ce6?style=for-the-badge&logo=data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0id2hpdGUiPjxwYXRoIGQ9Ik0xMiAyMS4zNWwtMS40NS0xLjMyQzUuNCAxNS4zNiAyIDEyLjI4IDIgOC41IDIgNS40MiA0LjQyIDMgNy41IDNjMS43NCAwIDMuNDEuODEgNC41IDIuMDlDMTMuMDkgMy44MSAxNC43NiAzIDE2LjUgMyAxOS41OCAzIDIyIDUuNDIgMjIgOC41YzAgMy43OC0zLjQgNi44Ni04LjU1IDExLjU0TDEyIDIxLjM1eiIvPjwvc3ZnPg==&logoColor=white" alt="Поддержать на Afdian" />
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
