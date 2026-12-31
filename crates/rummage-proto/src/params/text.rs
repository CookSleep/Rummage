//! 参数的多语言文案按稳定键查找，数值、可用选项与中文文案均以参数表为准。
use serde::Serialize;

use super::{Group, PARAMS, ParamDef, ParamKind, ParamValue, def};
use crate::Language;

pub struct ParamText {
    pub label: &'static str,
    pub help: &'static str,
}

/// 界面和命令行共用的参数定义，调用方分别补充 sectionId 和 basis。
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalizedParamDef {
    pub key: &'static str,
    group: Group,
    section: &'static str,
    kind: serde_json::Value,
    default: ParamValue,
    affects_index: bool,
    index_kinds: &'static [&'static str],
    label: &'static str,
    help: &'static str,
    platform: &'static str,
}

impl ParamDef {
    pub fn localized(&self, lang: Language) -> LocalizedParamDef {
        let text = self.text(lang);
        let kind = match self.kind {
            ParamKind::Named { options, unit } => {
                let unit = localized_unit(unit, lang);
                let options: Vec<_> = options
                    .iter()
                    .map(|&(n, _)| (n, option_label(self.key, n, lang)))
                    .collect();
                serde_json::json!({"Named":{"options":options,"unit":unit}})
            }
            kind => serde_json::json!(kind),
        };
        LocalizedParamDef {
            key: self.key,
            group: self.group,
            section: section_title(self.section_id, lang),
            kind,
            default: (self.default)(),
            affects_index: self.affects_index,
            index_kinds: self.index_kinds,
            label: text.label,
            help: text.help,
            platform: self.platform,
        }
    }

    pub fn text(&self, lang: Language) -> ParamText {
        let (label, help) = match self.key {
            "index_documents" => (
                lang.text(self.label, "Index document contents", "Индексировать содержимое документов"),
                lang.text(
                    self.help,
                    "Search documents by their contents.",
                    "Поиск документов по их содержимому.",
                ),
            ),
            "index_images" => (
                lang.text(self.label, "Index images", "Индексировать изображения"),
                lang.text(
                    self.help,
                    "Find images by describing what they show.",
                    "Поиск изображений по описанию их содержимого.",
                ),
            ),
            "index_audio" => (
                lang.text(self.label, "Index audio", "Индексировать аудио"),
                lang.text(
                    self.help,
                    "Find recordings by describing sounds or speech.",
                    "Поиск записей по описанию звуков или речи.",
                ),
            ),
            "index_video" => (
                lang.text(self.label, "Index video", "Индексировать видео"),
                lang.text(
                    self.help,
                    "Find video clips by describing scenes or sounds.",
                    "Поиск фрагментов видео по описанию сцен или звуков.",
                ),
            ),
            "chunk_tokens" => (
                lang.text(self.label, "Text segment length (tokens)", "Длина фрагмента текста (в токенах)"),
                lang.text(
                    self.help,
                    "Long documents are indexed in segments. Shorter segments make matches easier to locate.",
                    "Длинные документы индексируются по частям. Чем короче фрагмент, тем точнее можно определить место совпадения.",
                ),
            ),
            "chunk_overlap_pct" => (
                lang.text(self.label, "Segment overlap (%)", "Перекрытие фрагментов (%)"),
                lang.text(
                    self.help,
                    "Adjacent segments share this percentage of text. More overlap catches more matches across boundaries and increases index size.",
                    "Доля общего текста у соседних фрагментов. Чем больше перекрытие, тем легче найти совпадения на стыках и тем больше размер индекса.",
                ),
            ),
            "chunk_min_tokens" => (
                lang.text(self.label, "Minimum segment length (tokens)", "Минимальная длина фрагмента (в токенах)"),
                lang.text(
                    self.help,
                    "Merge shorter segments with a neighbor. Set to 0 to keep all segments separate.",
                    "Более короткие фрагменты объединяются с соседними. Укажите 0, чтобы отключить объединение.",
                ),
            ),
            "embed_min_px" => (
                lang.text(self.label, "Minimum embedded image side (px)", "Минимальная сторона встроенного изображения (пикс.)"),
                lang.text(
                    self.help,
                    "Skip images whose shorter side is below this value. These are usually icons or decorations.",
                    "Пропускать изображения, у которых короткая сторона меньше указанного значения. Обычно это значки или элементы оформления.",
                ),
            ),
            "embed_max_per_doc" => (
                lang.text(self.label, "Media limit per document", "Лимит медиафайлов на документ"),
                lang.text(
                    self.help,
                    "Index at most this many images, audio files and videos per document. Full-page scans in PDFs do not count.",
                    "Максимальное суммарное число изображений, аудио- и видеофайлов для индексации в одном документе. Сканы целых страниц PDF не учитываются.",
                ),
            ),
            "embed_repeat_pages" => (
                lang.text(self.label, "Repeated image threshold (pages)", "Порог повтора изображений (в страницах)"),
                lang.text(
                    self.help,
                    "Skip images that appear on at least this many pages, such as logos, headers and backgrounds.",
                    "Пропускать изображения, которые встречаются как минимум на указанном числе страниц, например логотипы, колонтитулы и фоновые рисунки.",
                ),
            ),
            "image_tokens" => (
                lang.text(self.label, "Image detail", "Детализация изображений"),
                lang.text(
                    self.help,
                    "More detail slows indexing. This also applies to whole long images and embedded images. Changing the detail level affects scores. The match threshold assumes the default level.",
                    "Чем выше детализация, тем дольше индексация. Настройка распространяется и на длинные изображения целиком, и на встроенные изображения. Детализация влияет на оценку совпадений. Порог рассчитан на уровень по умолчанию.",
                ),
            ),
            "long_image_tokens" => (
                lang.text(self.label, "Detail per long image segment", "Детализация фрагментов длинных изображений"),
                lang.text(
                    self.help,
                    "More detail slows indexing. Changing the detail level affects scores. The match threshold assumes the default level.",
                    "Чем выше детализация, тем дольше индексация. Детализация влияет на оценку совпадений. Порог рассчитан на уровень по умолчанию.",
                ),
            ),
            "long_image_ratio" => (
                lang.text(self.label, "Long image aspect ratio", "Соотношение сторон длинного изображения"),
                lang.text(
                    self.help,
                    "Split an image into segments when the ratio of its longer side to its shorter side exceeds this value.",
                    "Делить изображение на фрагменты, если отношение длинной стороны к короткой превышает это значение.",
                ),
            ),
            "long_image_max_slices" => (
                lang.text(self.label, "Maximum segments per long image", "Максимум фрагментов на длинное изображение"),
                lang.text(
                    self.help,
                    "Use longer segments when needed to keep the segment count within this limit.",
                    "При необходимости длина фрагментов увеличивается, чтобы их количество не превышало лимит.",
                ),
            ),
            "audio_segment_s" => (
                lang.text(self.label, "Audio segment length (seconds)", "Длина фрагмента аудио (с)"),
                lang.text(
                    self.help,
                    "Shorter segments improve match location accuracy and slow indexing.",
                    "Чем короче фрагменты, тем точнее определяется место совпадения и тем дольше индексация.",
                ),
            ),
            "audio_overlap_s" => (
                lang.text(self.label, "Audio overlap (seconds)", "Перекрытие фрагментов аудио (с)"),
                lang.text(
                    self.help,
                    "Adjacent segments share this much audio. More overlap catches more sounds across boundaries and increases index size.",
                    "Длительность общей части соседних фрагментов. Чем больше перекрытие, тем легче найти звуки на стыках и тем больше размер индекса.",
                ),
            ),
            "audio_silence_db" => (
                lang.text(self.label, "Silence threshold (dB)", "Порог тишины (дБ)"),
                lang.text(
                    self.help,
                    "Skip audio segments whose overall volume falls below this value.",
                    "Пропускать фрагменты аудио с общей громкостью ниже этого значения.",
                ),
            ),
            "video_preset" => (
                lang.text(self.label, "Video recognition mode", "Режим распознавания видео"),
                lang.text(
                    self.help,
                    "Objects locates matches most precisely. Actions captures movement. Speech also analyzes sound, with slightly less accurate visual matches and about 1.25 times the indexing time of Objects.",
                    "Режим «Объекты» точнее всего определяет место совпадения. Режим «Действия» учитывает движение. Режим «Речь» также анализирует звук, но немного снижает точность поиска по изображению и увеличивает время индексации примерно в 1,25 раза по сравнению с режимом «Объекты».",
                ),
            ),
            "video_frame_tokens" => (
                lang.text(self.label, "Video frame detail", "Детализация кадров видео"),
                lang.text(
                    self.help,
                    "More detail per frame slows indexing. Changing the detail level affects scores. The match threshold assumes the default level.",
                    "Чем выше детализация кадров, тем дольше индексация. Детализация влияет на оценку совпадений. Порог рассчитан на уровень по умолчанию.",
                ),
            ),
            "video_window_s" => (
                lang.text(self.label, "Clip length (seconds)", "Длина фрагмента видео (с)"),
                lang.text(
                    self.help,
                    "Shorter clips improve match location accuracy and slow indexing.",
                    "Чем короче фрагменты, тем точнее определяется место совпадения и тем дольше индексация.",
                ),
            ),
            "video_overlap_s" => (
                lang.text(self.label, "Clip overlap (seconds)", "Перекрытие фрагментов видео (с)"),
                lang.text(
                    self.help,
                    "Adjacent clips share this much video. More overlap catches more scenes across boundaries and slows indexing.",
                    "Длительность общей части соседних фрагментов. Чем больше перекрытие, тем легче найти сцены на стыках и тем дольше индексация.",
                ),
            ),
            "video_frames" => (
                lang.text(self.label, "Frames per clip", "Кадров на фрагмент"),
                lang.text(
                    self.help,
                    "Sample this many evenly spaced frames per clip. More frames capture movement better and slow indexing.",
                    "Из каждого фрагмента через равные интервалы выбирается указанное число кадров. Чем их больше, тем лучше распознаётся движение и тем дольше индексация.",
                ),
            ),
            "video_audio" => (
                lang.text(self.label, "Include video audio", "Учитывать звук в видео"),
                lang.text(
                    self.help,
                    "Analyze sounds and speech alongside video frames to find spoken content. This slows indexing.",
                    "Анализировать звуки и речь вместе с кадрами, чтобы находить сказанное в видео. Это замедляет индексацию.",
                ),
            ),
            "max_doc_mb" => (
                lang.text(self.label, "Maximum document size (MB)", "Максимальный размер документа (МБ)"),
                lang.text(
                    self.help,
                    "Larger documents can only be found by file name.",
                    "Документы большего размера можно найти только по имени файла.",
                ),
            ),
            "max_image_mb" => (
                lang.text(self.label, "Maximum image size (MB)", "Максимальный размер изображения (МБ)"),
                lang.text(
                    self.help,
                    "Larger images can only be found by file name.",
                    "Изображения большего размера можно найти только по имени файла.",
                ),
            ),
            "max_image_mp" => (
                lang.text(self.label, "Maximum image resolution (megapixels)", "Максимальное разрешение изображения (Мп)"),
                lang.text(
                    self.help,
                    "Images above this limit can only be found by file name.",
                    "Изображения с более высоким разрешением можно найти только по имени файла.",
                ),
            ),
            "max_audio_min" => (
                lang.text(self.label, "Maximum audio and video duration (minutes)", "Максимальная длительность аудио и видео (мин)"),
                lang.text(
                    self.help,
                    "Longer recordings and videos can only be found by file name.",
                    "Более длинные записи и видео можно найти только по имени файла.",
                ),
            ),
            "rescan_hours" => (
                lang.text(self.label, "Check interval (hours)", "Интервал проверок (ч)"),
                lang.text(
                    self.help,
                    "Check all folders at this interval to catch missed changes.",
                    "Проверять все папки с указанным интервалом, чтобы обнаружить пропущенные изменения.",
                ),
            ),
            "min_relevance" => (
                lang.text(self.label, "Match threshold", "Порог совпадения"),
                lang.text(
                    self.help,
                    "This score corresponds to a 50% match. Content matches below it are grouped under weaker matches. Higher thresholds hide more results.",
                    "Эта оценка соответствует совпадению на 50 %. Результаты поиска по содержимому с более низкой оценкой попадают в группу менее точных совпадений. Чем выше порог, тем больше скрытых результатов.",
                ),
            ),
            "result_limit" => (
                lang.text(self.label, "Result limit", "Лимит результатов"),
                lang.text(
                    self.help,
                    "Maximum number of results shown per search.",
                    "Максимальное число результатов одного поиска.",
                ),
            ),
            "semantic_candidates" => (
                lang.text(self.label, "Candidate count", "Число кандидатов"),
                lang.text(
                    self.help,
                    "Consider this many content matches per file type before selecting the best results. Larger values improve coverage and slow searches.",
                    "Сколько совпадений по содержимому учитывать для каждого типа файлов перед отбором лучших результатов. Чем больше значение, тем полнее результаты и тем дольше поиск.",
                ),
            ),
            "weight_semantic" => (
                lang.text(self.label, "Content match weight", "Вес совпадения по содержимому"),
                lang.text(
                    self.help,
                    "How much content similarity contributes to ranking.",
                    "Насколько сходство содержимого влияет на порядок результатов.",
                ),
            ),
            "weight_name" => (
                lang.text(self.label, "File name match weight", "Вес совпадения по имени файла"),
                lang.text(
                    self.help,
                    "How much file name matches contribute to ranking.",
                    "Насколько совпадение в имени файла влияет на порядок результатов.",
                ),
            ),
            "weight_text" => (
                lang.text(self.label, "Text match weight", "Вес совпадения по тексту"),
                lang.text(
                    self.help,
                    "How much an exact search term match in document text contributes to ranking.",
                    "Насколько точное совпадение с запросом в тексте документа влияет на порядок результатов.",
                ),
            ),
            "video_top_windows" => (
                lang.text(self.label, "Matching clips per video", "Совпадений на видео"),
                lang.text(
                    self.help,
                    "Show up to this many matching clips per video. Adjacent clips are combined.",
                    "Максимальное число показываемых фрагментов одного видео. Соседние фрагменты объединяются.",
                ),
            ),
            "video_merge_gap_ms" => (
                lang.text(self.label, "Clip merge gap (ms)", "Интервал объединения фрагментов (мс)"),
                lang.text(
                    self.help,
                    "Combine matching clips when the gap between them is at most this long.",
                    "Объединять найденные фрагменты, если промежуток между ними не превышает это значение.",
                ),
            ),
            "save_history" => (
                lang.text(self.label, "Save search history", "Сохранять историю поиска"),
                lang.text(
                    self.help,
                    "Keep recent text searches on this device. Image searches are excluded.",
                    "Хранить последние текстовые запросы на этом устройстве. Поиск по изображению не сохраняется.",
                ),
            ),
            "history_limit" => (
                lang.text(self.label, "Search history limit", "Размер истории поиска"),
                lang.text(
                    self.help,
                    "Maximum number of recent searches to keep.",
                    "Максимальное число сохраняемых запросов.",
                ),
            ),
            "index_threads" => (
                lang.text(self.label, "Indexing threads", "Потоки индексации"),
                lang.text(
                    self.help,
                    "On hybrid CPUs, use the number of performance cores for best speed. Extra threads may slow indexing. Restart Rummage for the change to take full effect.",
                    "Для гибридных процессоров оптимально число производительных ядер. Дополнительные потоки могут замедлить индексацию. Перезапустите Rummage, чтобы изменение полностью вступило в силу.",
                ),
            ),
            "video_decoder" => (
                lang.text(self.label, "Video decoding", "Декодирование видео"),
                lang.text(
                    self.help,
                    "Hardware decoding uses less CPU but extracts frames more slowly. Software decoding is used when hardware decoding is unavailable.",
                    "Аппаратное декодирование снижает нагрузку на процессор, но извлекает кадры медленнее. Если оно недоступно, используется программное декодирование.",
                ),
            ),
            "engine_idle_min" => (
                lang.text(self.label, "Release memory after inactivity (minutes)", "Освобождать память при простое (мин)"),
                lang.text(
                    self.help,
                    "Unload models after this much time without indexing or searching. Models reload on demand.",
                    "Выгружать модели, если в течение этого времени нет индексации и поиска. При необходимости модели загрузятся снова.",
                ),
            ),
            "pause_on_battery" => (
                lang.text(self.label, "Pause on battery", "Пауза при работе от батареи"),
                lang.text(
                    self.help,
                    "Pause indexing while unplugged to save power.",
                    "Приостанавливать индексацию при отключении питания для экономии заряда.",
                ),
            ),
            "pause_on_low_battery" => (
                lang.text(self.label, "Pause on low battery", "Пауза при низком заряде"),
                lang.text(
                    self.help,
                    "Pause indexing below the battery level set below and resume when plugged in.",
                    "Приостанавливать индексацию, если заряд ниже указанного порога, и возобновлять при подключении питания.",
                ),
            ),
            "low_battery_percent" => (
                lang.text(self.label, "Low battery level (%)", "Низкий уровень заряда (%)"),
                lang.text(
                    self.help,
                    "Pause indexing when the battery falls below this level.",
                    "Приостанавливать индексацию, когда заряд батареи опускается ниже этого уровня.",
                ),
            ),
            "pause_when_screen_on" => (
                lang.text(self.label, "Pause while the screen is on", "Пауза при включённом экране"),
                lang.text(
                    self.help,
                    "Resume indexing when the screen turns off.",
                    "Возобновлять индексацию, когда экран гаснет.",
                ),
            ),
            "pause_on_fullscreen" => (
                lang.text(self.label, "Pause in full screen", "Пауза в полноэкранном режиме"),
                lang.text(
                    self.help,
                    "Pause indexing during full-screen games, video playback and other full-screen activities to prevent stuttering.",
                    "Приостанавливать индексацию, чтобы избежать задержек в полноэкранных играх, при просмотре видео и в других полноэкранных приложениях.",
                ),
            ),
            "min_free_disk_gb" => (
                lang.text(self.label, "Minimum free disk space (GB)", "Минимум свободного места на диске (ГБ)"),
                lang.text(
                    self.help,
                    "Pause indexing when free space falls below this value.",
                    "Приостанавливать индексацию, если свободного места меньше указанного объёма.",
                ),
            ),
            "pause_when_hot" => (
                lang.text(self.label, "Pause when overheating", "Пауза при перегреве"),
                lang.text(
                    self.help,
                    "Pause indexing until the phone cools down.",
                    "Приостанавливать индексацию, пока телефон не остынет.",
                ),
            ),
            "slow_when_hot" => (
                lang.text(self.label, "Slow down when warm", "Замедлять индексацию при нагреве"),
                lang.text(
                    self.help,
                    "Let the phone cool down by resting after each file for as long as it took to process.",
                    "Чтобы телефон остывал, после каждого файла делать паузу на время, равное длительности его обработки.",
                ),
            ),
            "thermal_slow_headroom" => (
                lang.text(self.label, "Slowdown threshold", "Порог замедления"),
                lang.text(
                    self.help,
                    "Slow indexing at the selected heat level. The system estimates this level. Very hot is close to overheating.",
                    "Замедлять индексацию при выбранном уровне нагрева. Уровень оценивает система. Очень сильный нагрев близок к перегреву.",
                ),
            ),
            "rrf_k" => (
                lang.text(self.label, "Ranking balance", "Баланс ранжирования"),
                lang.text(
                    self.help,
                    "Search combines content, file name and document text matches. Lower values favor top results in any one list. Higher values favor results that rank well across lists.",
                    "Поиск объединяет совпадения по содержимому, имени файла и тексту документа. Низкие значения дают преимущество лидерам любого списка, высокие — результатам с хорошими позициями сразу в нескольких списках.",
                ),
            ),
            "selftest_min_cosine" => (
                lang.text(self.label, "Device check threshold", "Порог проверки устройства"),
                lang.text(
                    self.help,
                    "Results must be at least this similar to the reference to pass. Higher values are stricter.",
                    "Минимальное сходство с эталоном для успешной проверки. Чем выше значение, тем строже проверка.",
                ),
            ),
            "gpu_selftest_timeout_s" => (
                lang.text(self.label, "GPU check timeout (seconds)", "Лимит времени проверки GPU (с)"),
                lang.text(
                    self.help,
                    "Skip a GPU if its check takes longer than this.",
                    "Пропускать GPU, если проверка занимает больше указанного времени.",
                ),
            ),
            "worker_mem_gb" => (
                lang.text(self.label, "Recognition process memory limit (GB)", "Лимит памяти процесса распознавания (ГБ)"),
                lang.text(
                    self.help,
                    "Limit memory used by the recognition process, including video memory when using a GPU.",
                    "Ограничивать объём памяти процесса распознавания. При использовании GPU учитывается и видеопамять.",
                ),
            ),
            "worker_init_timeout_s" => (
                lang.text(self.label, "Recognition startup timeout (seconds)", "Лимит времени запуска распознавания (с)"),
                lang.text(
                    self.help,
                    "Treat startup as failed if loading the model takes longer than this.",
                    "Считать запуск неудачным, если загрузка модели занимает больше указанного времени.",
                ),
            ),
            "infer_timeout_s" => (
                lang.text(self.label, "Recognition timeout (seconds)", "Лимит времени распознавания (с)"),
                lang.text(
                    self.help,
                    "Stop the recognition process if a single operation takes longer than this.",
                    "Останавливать процесс распознавания, если одна операция занимает больше указанного времени.",
                ),
            ),
            "file_timeout_s" => (
                lang.text(self.label, "File processing timeout (seconds)", "Лимит времени обработки файла (с)"),
                lang.text(
                    self.help,
                    "Mark a file as failed and skip it if processing takes longer than this.",
                    "Если обработка занимает больше указанного времени, отметить файл как необработанный и пропустить его.",
                ),
            ),
            "video_max_tokens" if cfg!(target_os = "android") => (
                lang.text(self.label, "Clip length limit with audio (tokens)", "Максимальная длина фрагмента со звуком (в токенах)"),
                lang.text(
                    self.help,
                    "If a clip with audio exceeds this limit, analyze only the visuals for the entire video. The NPU limit is 1024.",
                    "Если фрагмент со звуком превышает этот лимит, анализировать только изображение во всём видео. Лимит NPU — 1024 токена.",
                ),
            ),
            "video_max_tokens" => (
                lang.text(self.label, "Clip length limit with audio (tokens)", "Максимальная длина фрагмента со звуком (в токенах)"),
                lang.text(
                    self.help,
                    "If a clip with audio exceeds this limit, analyze only the visuals for the entire video.",
                    "Если фрагмент со звуком превышает этот лимит, анализировать только изображение во всём видео.",
                ),
            ),
            "write_log_file" => (
                lang.text(self.label, "Write log file", "Записывать журнал в файл"),
                lang.text(
                    self.help,
                    "Record warnings and errors for troubleshooting.",
                    "Сохранять предупреждения и ошибки для диагностики.",
                ),
            ),
            _ => (self.label, self.help),
        };
        ParamText { label, help }
    }
}

pub fn localized_unit(unit: &'static str, lang: Language) -> &'static str {
    match (lang, unit) {
        (Language::Ru, "Token") => "токенов",
        _ => unit,
    }
}

pub fn section_title(section_id: &str, lang: Language) -> &'static str {
    let zh = PARAMS
        .iter()
        .find(|d| d.section_id == section_id)
        .map_or("", |d| d.section);
    match section_id {
        "documents" => lang.text(zh, "Documents", "Документы"),
        "images" => lang.text(zh, "Images", "Изображения"),
        "video" => lang.text(zh, "Video", "Видео"),
        "media" => lang.text(zh, "Audio and video", "Аудио и видео"),
        "limits" => lang.text(
            zh,
            "File size and duration limits",
            "Ограничения размера и длительности файлов",
        ),
        "rescan" => lang.text(zh, "Periodic checks", "Периодические проверки"),
        "results" => lang.text(zh, "Results", "Результаты"),
        "ranking" => lang.text(zh, "Combined ranking", "Сводное ранжирование"),
        "performance" => lang.text(zh, "Performance", "Производительность"),
        "auto_pause" => lang.text(zh, "Automatic pause", "Автоматическая пауза"),
        "search" => lang.text(zh, "Search", "Поиск"),
        "device_checks" => lang.text(zh, "Device checks", "Проверка устройств"),
        "recognition" => lang.text(zh, "Content recognition", "Распознавание содержимого"),
        _ => "",
    }
}

pub fn option_label(key: &str, value: i64, lang: Language) -> &'static str {
    let Some(ParamKind::Named { options, .. }) = def(key).map(|d| d.kind) else {
        return "";
    };
    let Some(&(_, zh)) = options.iter().find(|(n, _)| *n == value) else {
        return "";
    };
    match (key, value) {
        ("image_tokens", 70) if !cfg!(target_os = "android") => {
            lang.text(zh, "Lowest", "Минимальная")
        }
        ("image_tokens", 140) if !cfg!(target_os = "android") => {
            lang.text(zh, "Lower", "Пониженная")
        }
        ("image_tokens", 280) => lang.text(zh, "Standard", "Стандартная"),
        ("image_tokens", 560) => lang.text(zh, "Higher", "Повышенная"),
        ("long_image_tokens", 280) => lang.text(zh, "Higher", "Повышенная"),
        ("long_image_tokens", 560) => lang.text(zh, "High", "Высокая"),
        ("image_tokens" | "long_image_tokens", 1120) => lang.text(zh, "Highest", "Максимальная"),
        ("image_tokens" | "long_image_tokens" | "video_frame_tokens", 70) => {
            lang.text(zh, "Low", "Низкая")
        }
        ("image_tokens" | "long_image_tokens" | "video_frame_tokens", 140) => {
            lang.text(zh, "Standard", "Стандартная")
        }
        ("video_preset", 0) => lang.text(zh, "Custom", "Пользовательский"),
        ("video_preset", 1) => lang.text(zh, "Objects", "Объекты"),
        ("video_preset", 2) => lang.text(zh, "Actions", "Действия"),
        ("video_preset", 3) => lang.text(zh, "Speech", "Речь"),
        ("video_decoder", 1) => lang.text(zh, "Hardware decoding", "Аппаратное декодирование"),
        ("video_decoder", 0) => lang.text(zh, "Software decoding", "Программное декодирование"),
        ("thermal_slow_headroom", 70) => lang.text(zh, "Warm", "Умеренный"),
        ("thermal_slow_headroom", 80) => lang.text(zh, "Hot", "Сильный"),
        ("thermal_slow_headroom", 90) => lang.text(zh, "Very hot", "Очень сильный"),
        _ => zh,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn translation_coverage() {
        assert_eq!(PARAMS.len(), 59);
        for d in PARAMS {
            let check = |s: &str| assert!(!s.trim().is_empty() && s.is_ascii(), "{}: {s}", d.key);
            let check_ru = |s: &str| {
                assert!(
                    s.contains(|c| matches!(c, 'А'..='я' | 'ё' | 'Ё')),
                    "{}: {s}",
                    d.key
                )
            };
            let ru = d.text(Language::Ru);
            check_ru(ru.label);
            check_ru(ru.help);
            let en = d.text(Language::En);
            check(en.label);
            check(en.help);
            assert_eq!(d.section_id.is_empty(), d.section.is_empty());
            assert_eq!(section_title(d.section_id, Language::ZhCn), d.section);
            if !d.section_id.is_empty() {
                check_ru(section_title(d.section_id, Language::Ru));
                check(section_title(d.section_id, Language::En));
            }
            if let ParamKind::Named { options, unit } = d.kind {
                if !unit.is_empty() {
                    assert_eq!(d.localized(Language::Ru).kind["Named"]["unit"], "токенов");
                }
                for &(v, zh) in options {
                    assert_eq!(option_label(d.key, v, Language::ZhCn), zh);
                    check_ru(option_label(d.key, v, Language::Ru));
                    check(option_label(d.key, v, Language::En));
                }
            }
        }
    }
}
