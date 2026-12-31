//! 命令行与 MCP 共用后台服务的结构化原因。中文沿用服务的整句，英文和俄文只插入协议中的数据参数。
use rummage_proto::{
    ApiError, ErrorArg, ErrorArgs, FailedFile, IndexStatus, Language, SelftestStatus, params,
};

use super::plain;

fn arg(args: &ErrorArgs, key: &str) -> String {
    match args.get(key) {
        Some(ErrorArg::Str(s)) => s.clone(),
        Some(ErrorArg::Int(n)) => n.to_string(),
        Some(ErrorArg::Float(n)) => n.to_string(),
        Some(ErrorArg::Bool(b)) => b.to_string(),
        None => "?".into(),
    }
}

pub fn api(err: &ApiError, lang: Language) -> String {
    if err.code == ApiError::PROTOCOL_MISMATCH
        || err.reason.as_deref() == Some("core.protocolMismatch")
    {
        return lang.text(
            "命令行与后台服务的协议版本不一致，请退出并重新启动 Rummage，确认命令行与应用版本一致。",
            "Protocol version mismatch. Restart Rummage and make sure rummage-core and Rummage are the same version.",
            "Версии протокола командной строки и фоновой службы не совпадают. Перезапустите Rummage и убедитесь, что версии rummage-core и Rummage совпадают.",
        ).into();
    }
    if lang == Language::ZhCn {
        return plain(&err.message);
    }
    let a = |key| arg(&err.args, key);
    let path = || a("path");
    match err.reason.as_deref().unwrap_or_default() {
        "folder.notDirectory" => translated!(lang, "Select a folder.", "Выберите папку.").into(),
        "folder.cloud" => translated!(lang, "Folders that download files on demand cannot be indexed.", "Папки с загрузкой файлов по требованию нельзя индексировать.").into(),
        "folder.inDataDir" => translated!(lang, "The Rummage data folder cannot be indexed.", "Папку данных Rummage нельзя индексировать.").into(),
        "folder.missing" => translated!(lang, "This folder is no longer indexed.", "Эта папка больше не индексируется.").into(),
        "folder.exists" => translated!(lang, "Folder \"{}\" is already indexed.", "Папка \"{}\" уже проиндексирована.", path()),
        "folder.inside" => translated!(lang, "This folder is inside the indexed folder \"{}\".", "Эта папка находится внутри проиндексированной папки \"{}\".", path()),
        "folder.contains" => translated!(lang, "This folder contains the indexed folder \"{}\".", "Эта папка содержит проиндексированную папку \"{}\".", path()),
        "folder.invalidExclude" => translated!(lang, "Invalid exclusion rule \"{}\". Use .gitignore syntax.", "Неверное правило исключения \"{}\". Используйте синтаксис .gitignore.", a("rule")),
        "folder.absoluteExclude" => translated!(lang, "Use a relative path in exclusion rule \"{}\".", "Укажите относительный путь в правиле исключения \"{}\".", a("rule")),
        "file.cloudPlaceholder" => translated!(lang, "Download \"{}\" before using it.", "Сначала скачайте \"{}\".", path()),
        "file.unsupportedLocation" => translated!(lang, "Unsupported location \"{}\". Use a local file or folder.", "Расположение \"{}\" не поддерживается. Укажите локальный файл или папку.", path()),
        "file.inaccessible" => translated!(lang, "Cannot access \"{}\". Check the path and permissions.", "Нет доступа к \"{}\". Проверьте путь и права доступа.", path()),
        "file.missing" => translated!(lang, "File not found. It may have been moved or deleted.", "Файл не найден. Возможно, он перемещён или удалён.").into(),
        "file.busy" => translated!(lang, "Another program is using this file.", "Файл используется другой программой.").into(),
        "file.folderMissing" => translated!(lang, "The folder containing this file is missing.", "Папка с этим файлом не найдена.").into(),
        "file.offline" => translated!(lang, "The device containing this file is disconnected.", "Устройство с этим файлом отключено.").into(),
        "file.permissionDenied" => translated!(lang, "Permission denied when reading this file.", "Нет прав на чтение файла.").into(),
        "file.readFailed" => translated!(lang, "Could not read this file.", "Не удалось прочитать файл.").into(),
        "param.unknown" => translated!(lang, "Unknown setting \"{}\".", "Неизвестный параметр \"{}\".", a("key")),
        "param.outOfRange" => translated!(lang, "{} must be between {} and {}.", "Значение {} должно быть в диапазоне от {} до {}.", a("key"), a("min"), a("max")),
        "param.invalidOption" => translated!(lang, "Invalid option for {}.", "Недопустимый вариант для {}.", a("key")),
        "param.invalidBool" => translated!(lang, "{} must be true or false.", "Для {} укажите true или false.", a("key")),
        "data.driveMissing" => translated!(lang, "Reconnect the drive containing \"{}\".", "Подключите накопитель, на котором находится \"{}\".", path()),
        "database.readOnly" => translated!(lang, "Cannot write to \"{}\". Check permissions.", "Не удалось записать данные в \"{}\". Проверьте права доступа.", path()),
        "database.tooNew" => translated!(lang, "Update Rummage to open this newer index.", "Чтобы открыть индекс более новой версии, обновите Rummage.").into(),
        "database.backupFailed" => translated!(lang, "Could not back up the index. Check available disk space.", "Не удалось создать резервную копию индекса. Проверьте свободное место на диске.").into(),
        "database.migrationFailed" => translated!(lang, "Could not upgrade the index from version {}. The previous index was restored.", "Не удалось обновить индекс с версии {}. Восстановлен предыдущий индекс.", a("version")),
        "database.restoreFailed" => translated!(lang, "Could not restore the index from \"{}\".", "Не удалось восстановить индекс из \"{}\".", path()),
        "database.corruptBackup" => translated!(lang, "Automatic recovery failed. The index backup is at \"{}\".", "Автоматическое восстановление не удалось. Резервная копия индекса находится в \"{}\".", path()),
        "database.diskFull" => translated!(lang, "Free up disk space and try again.", "Освободите место на диске и повторите попытку.").into(),
        "database.corrupt" => translated!(lang, "The index database is damaged. Open Rummage to recover it.", "База данных индекса повреждена. Откройте Rummage для восстановления.").into(),
        "database.busy" => translated!(lang, "The index is busy. Try again shortly.", "Индекс занят. Повторите попытку чуть позже.").into(),
        "database.writeFailed" => translated!(lang, "Could not save the setting. Check disk space and permissions.", "Не удалось сохранить настройку. Проверьте свободное место на диске и права доступа.").into(),
        "database.unavailable" => translated!(lang, "Cannot access the index. Open Rummage and try again.", "Нет доступа к индексу. Откройте Rummage и повторите попытку.").into(),
        "core.notReady" => translated!(lang, "The background service is starting. Try again shortly.", "Фоновая служба запускается. Повторите попытку чуть позже.").into(),
        "core.disconnected" => translated!(lang, "The background service disconnected. Try again.", "Связь с фоновой службой потеряна. Повторите попытку.").into(),
        "model.startFailed" => translated!(lang, "Could not start the model task. Try again.", "Не удалось запустить операцию с моделью. Повторите попытку.").into(),
        "search.imageTooLarge" => translated!(lang, "This image exceeds the configured resolution limit and cannot be used for search.", "Разрешение изображения превышает заданный лимит. Использовать его для поиска нельзя.").into(),
        "search.decodeFailed" => translated!(lang, "Could not decode this image. The file may be damaged or unsupported.", "Не удалось декодировать изображение. Возможно, файл повреждён или его формат не поддерживается.").into(),
        "search.notIndexed" => translated!(lang, "This file has not been indexed yet. Try finding similar files later.", "Файл ещё не проиндексирован. Попробуйте найти похожие файлы позже.").into(),
        "param.fontNameTooLong" => translated!(lang, "Font names cannot exceed {} characters.", "Максимальная длина названия шрифта в символах: {}.", a("max")),
        "param.rebuildFailed" => translated!(lang, crate::manage::REBUILD_WARNING, crate::manage::REBUILD_WARNING_RU).into(),
        "proxy.empty" => translated!(lang, "Enter a proxy address.", "Введите адрес прокси-сервера.").into(),
        "proxy.socks" => translated!(lang, "SOCKS proxies are not supported. Use the HTTP port provided by your proxy app.", "Прокси-серверы SOCKS не поддерживаются. Используйте HTTP-порт вашего прокси-приложения.").into(),
        "proxy.scheme" => translated!(lang, "Only HTTP proxies are supported. Start the address with http://, for example http://127.0.0.1:7890.", "Поддерживаются только HTTP-прокси. Начните адрес с http://, например http://127.0.0.1:7890.").into(),
        "proxy.invalid" => translated!(lang, "Invalid proxy address. Use a URL such as http://127.0.0.1:7890.", "Неверный адрес прокси-сервера. Укажите URL, например http://127.0.0.1:7890.").into(),
        "proxy.credentials" => translated!(lang, "Invalid proxy address. Use a URL such as http://127.0.0.1:7890. Use percent encoding for special characters in the username or password.", "Неверный адрес прокси-сервера. Укажите URL, например http://127.0.0.1:7890. Используйте процентное кодирование для специальных символов в имени пользователя и пароле.").into(),
        "proxy.hostOnly" => translated!(lang, "Enter only the proxy host and port, for example http://127.0.0.1:7890.", "Укажите только адрес и порт прокси-сервера, например http://127.0.0.1:7890.").into(),
        "proxy.port" => translated!(lang, "Include the proxy port, for example http://127.0.0.1:7890.", "Укажите порт прокси-сервера, например http://127.0.0.1:7890.").into(),
        "device.busy" => translated!(lang, "Wait for the device check to finish and try again.", "Дождитесь окончания проверки устройств и повторите попытку.").into(),
        "device.cpuModelRequired" => translated!(lang, "The CPU requires the general model. Download or import it in Settings → Models.", "Для CPU нужна универсальная модель. Скачайте или импортируйте её в разделе «Настройки → Модели».").into(),
        "device.gpuUnavailable" => translated!(lang, "This GPU failed the check or is unavailable. Test it again before selecting it.", "Этот GPU не прошёл проверку или недоступен. Перед выбором проверьте его ещё раз.").into(),
        "device.noFailure" => translated!(lang, "This device has no failed checks on record.", "Для этого устройства нет записей о неудачных проверках.").into(),
        "device.notBlocked" => translated!(lang, "This GPU is not blocked.", "Этот GPU не заблокирован.").into(),
        "device.modelRequired" => translated!(lang, "Download or import a model before testing devices.", "Перед проверкой устройств скачайте или импортируйте модель.").into(),
        "device.modelBusy" => translated!(lang, "Wait for the model download, import or deletion to finish before testing devices.", "Перед проверкой устройств дождитесь окончания загрузки, импорта или удаления модели.").into(),
        "device.startFailed" => translated!(lang, "Could not start the device check. Try again.", "Не удалось запустить проверку устройств. Повторите попытку.").into(),
        "device.absent" => translated!(lang, "This GPU is disconnected. It will be tested at the next device check after you reconnect it.", "Этот GPU отключён. После подключения он будет проверен при следующей проверке устройств.").into(),
        "device.retestAll" => translated!(lang, "The results are out of date. Test all devices again.", "Результаты устарели. Повторите проверку всех устройств.").into(),
        "model.invalidSource" => translated!(lang, "Enter an HTTP or HTTPS download URL without a query string or fragment.", "Укажите HTTP- или HTTPS-адрес загрузки без строки запроса и фрагмента.").into(),
        "model.noSelection" => translated!(lang, "Select the model files to import.", "Выберите файлы модели для импорта.").into(),
        "model.notInstalled" => {
            let model = match a("model").as_str() {
                "text" => translated!(lang, "The text model", "Текстовая модель"),
                "media" => translated!(lang, "The image, audio and video model", "Модель для изображений, аудио и видео"),
                "general" => translated!(lang, "The general model", "Универсальная модель"),
                "npu" => translated!(lang, "The NPU model", "Модель для NPU"),
                _ => translated!(lang, "The model", "Модель"),
            };
            translated!(lang, "{} is not installed. Download or import it first.", "{} не установлена. Сначала скачайте или импортируйте её.", model)
        },
        "model.noNpu" => translated!(lang, "No NPU model is available for this chipset.", "Для этого чипсета нет модели для NPU.").into(),
        "model.busy" => translated!(lang, "Wait for the model download, import, verification or deletion to finish and try again.", "Дождитесь окончания загрузки, импорта, проверки или удаления модели и повторите попытку.").into(),
        "image.readFailed" => translated!(lang, "Could not read this image.", "Не удалось прочитать изображение.").into(),
        "reason.invalidDimensions" => translated!(lang, "Unsupported image dimensions ({} x {}).", "Размеры изображения не поддерживаются ({} × {}).", a("width"), a("height")),
        "reason.invalidPixels" => translated!(lang, "The pixel data is invalid.", "Некорректные данные пикселей.").into(),
        "search.cancelled" => translated!(lang, "Search cancelled.", "Поиск отменён.").into(),
        code if code.starts_with("index.") => recognition(lang, code, &err.args),
        _ => match err.code.as_str() {
            ApiError::UNAUTHORIZED => translated!(lang, "Authentication failed. Restart Rummage.", "Ошибка аутентификации. Перезапустите Rummage."),
            ApiError::CANCELLED => translated!(lang, "Request cancelled.", "Запрос отменён."),
            ApiError::BAD_REQUEST => translated!(lang, "The background service rejected the request. Check the arguments and any input files.", "Фоновая служба отклонила запрос. Проверьте аргументы и входные файлы."),
            ApiError::UNAVAILABLE => translated!(lang, "The background service is unavailable. Open Rummage and try again.", "Фоновая служба недоступна. Откройте Rummage и повторите попытку."),
            _ => translated!(lang, "The background service could not complete the request. Try again.", "Фоновая служба не смогла выполнить запрос. Повторите попытку."),
        }.into(),
    }
}

fn recognition(lang: Language, code: &str, args: &ErrorArgs) -> String {
    let cause = match (code, args.get("cause")) {
        ("index.startFailed", Some(ErrorArg::Str(s))) => s.as_str(),
        _ => code,
    };
    let msg = match cause {
        "index.workerStuck" | "workerStuck" => {
            translated!(
                lang,
                "The recognition process stopped responding. Restart Rummage.",
                "Процесс распознавания не отвечает. Перезапустите Rummage."
            )
        }
        "index.npuDisabledForSession" => translated!(
            lang,
            "The NPU is disabled for this session.",
            "NPU отключён до конца сеанса."
        ),
        "index.npuUnavailable" => translated!(lang, "The NPU is unavailable.", "NPU недоступен."),
        "modelDamaged" => translated!(
            lang,
            "The model is unreadable or damaged. Download it again.",
            "Модель повреждена или недоступна для чтения. Скачайте её заново."
        ),
        "mediaModelMissing" => translated!(
            lang,
            "Download the image, audio and video model in Settings → Models.",
            "Скачайте модель для изображений, аудио и видео в разделе «Настройки → Модели»."
        ),
        "invalidInput" => translated!(
            lang,
            "The content could not be recognized.",
            "Не удалось распознать содержимое."
        ),
        "queryTooLong" => translated!(
            lang,
            "Shorten the query and try again.",
            "Сократите запрос и повторите попытку."
        ),
        "contentTooLong" => translated!(
            lang,
            "The content is too long to process.",
            "Содержимое слишком длинное для обработки."
        ),
        "incorrectResult" => translated!(
            lang,
            "Content recognition returned an invalid result.",
            "Распознавание содержимого дало неверный результат."
        ),
        "initFailed" => translated!(
            lang,
            "Content recognition could not start.",
            "Не удалось запустить распознавание содержимого."
        ),
        "deviceUnavailable" => translated!(
            lang,
            "The selected device is unavailable.",
            "Выбранное устройство недоступно."
        ),
        "initTimeout" | "inferTimeout" => {
            let task = if cause == "initTimeout" {
                translated!(lang, "Model loading", "Загрузка модели")
            } else {
                translated!(lang, "Content recognition", "Распознавание содержимого")
            };
            return if args.contains_key("seconds") {
                translated!(
                    lang,
                    "{task} timed out after {} seconds.",
                    "{task}: превышен лимит времени ({} с).",
                    arg(args, "seconds")
                )
            } else {
                translated!(lang, "{} timed out.", "{}: превышен лимит времени.", task)
            };
        }
        "workerCrashed" => translated!(
            lang,
            "The recognition process crashed.",
            "Процесс распознавания аварийно завершился."
        ),
        "deviceLost" => translated!(
            lang,
            "The graphics device stopped responding.",
            "Графическое устройство не отвечает."
        ),
        "outOfMemory" => translated!(
            lang,
            "There is not enough memory or video memory for content recognition.",
            "Для распознавания содержимого недостаточно оперативной памяти или видеопамяти."
        ),
        "recognitionFailed" => translated!(
            lang,
            "Content recognition failed.",
            "Ошибка распознавания содержимого."
        ),
        "recognitionUnavailable" => translated!(
            lang,
            "Content recognition is unavailable.",
            "Распознавание содержимого недоступно."
        ),
        "workerStopped" => translated!(
            lang,
            "The recognition process stopped.",
            "Процесс распознавания остановлен."
        ),
        "invalidSamples" => translated!(
            lang,
            "The device check samples are damaged. Reinstall Rummage.",
            "Образцы для проверки устройств повреждены. Переустановите Rummage."
        ),
        "engineBusy" => translated!(
            lang,
            "Content recognition is busy. Run the device check again later.",
            "Идёт распознавание содержимого. Повторите проверку устройств позже."
        ),
        "spaceMismatch" => translated!(
            lang,
            "The recognition result does not match the current settings.",
            "Результат распознавания не соответствует текущим настройкам."
        ),
        _ => {
            translated!(
                lang,
                "Content recognition is unavailable. Restart Rummage or select CPU in Settings → Device.",
                "Распознавание содержимого недоступно. Перезапустите Rummage или выберите CPU в разделе «Настройки → Устройства»."
            )
        }
    };
    msg.into()
}

pub fn index(i: &IndexStatus, lang: Language) -> String {
    if lang == Language::ZhCn {
        return plain(i.error.as_deref().unwrap_or(
            "内容识别无法启动，目前只能按文件名搜索。请重新启动 Rummage，或在 Rummage 的 设置 → 设备 中选择使用 CPU。",
        ));
    }
    recognition(
        lang,
        i.error_reason.as_deref().unwrap_or_default(),
        &i.error_args,
    )
}

pub fn device_notes(out: &mut String, st: &SelftestStatus, lang: Language) {
    if st.error.is_some() || st.reason_code.is_some() {
        out.push_str(lang.text(
            "\n设备检测：",
            "\nDevice check: ",
            "\nПроверка устройства: ",
        ));
        if lang == Language::ZhCn {
            out.push_str(st.error.as_deref().unwrap_or("无法完成检测，请重试。"));
        } else {
            out.push_str(&recognition(
                lang,
                st.reason_code.as_deref().unwrap_or_default(),
                &ErrorArgs::new(),
            ));
        }
    }
    if st.preferred_error.is_some() || st.preferred_error_code.is_some() {
        out.push('\n');
        if lang == Language::ZhCn {
            out.push_str(
                st.preferred_error
                    .as_deref()
                    .unwrap_or("所选显卡不可用，已改为自动选择。"),
            );
            return;
        }
        let reason = match st.preferred_error_code.as_deref() {
            Some("deviceBlocked") => translated!(
                lang,
                "The selected GPU is blocked.",
                "Выбранный GPU заблокирован."
            ),
            Some("deviceNotFound") => translated!(
                lang,
                "The selected GPU was not found.",
                "Выбранный GPU не найден."
            ),
            Some("testFailed") => translated!(
                lang,
                "The selected GPU failed its last check.",
                "Выбранный GPU не прошёл последнюю проверку."
            ),
            _ => translated!(
                lang,
                "The selected GPU is unavailable.",
                "Выбранный GPU недоступен."
            ),
        };
        out.push_str(reason);
        out.push_str(translated!(
            lang,
            " Rummage is selecting a device automatically.",
            " Rummage автоматически выберет устройство."
        ));
    }
}

pub fn failure(f: &FailedFile, lang: Language) -> String {
    if lang == Language::ZhCn {
        return plain(f.reason.as_deref().unwrap_or("原因未知。"));
    }
    let a = |key| arg(&f.reason_args, key);
    let media = || match (lang, a("media")) {
        (Language::Ru, kind) if kind == "video" => "видео".to_string(),
        (Language::Ru, _) => "аудио".to_string(),
        (_, kind) => kind,
    };
    let code = f.reason_code.as_deref().unwrap_or_default();
    let msg = match code {
        "fileBusy" => translated!(
            lang,
            "Another program is using this file.",
            "Файл используется другой программой."
        ),
        "fileMissing" => translated!(
            lang,
            "File not found. It may have been moved or deleted.",
            "Файл не найден. Возможно, он перемещён или удалён."
        ),
        "permissionDenied" => translated!(
            lang,
            "Permission denied when reading this file.",
            "Нет прав на чтение файла."
        ),
        "ioError" => translated!(
            lang,
            "Could not read this file.",
            "Не удалось прочитать файл."
        ),
        "cloudPlaceholder" => translated!(
            lang,
            "This file is only available in the cloud. Download it first.",
            "Файл доступен только в облаке. Сначала скачайте его."
        ),
        "unsupportedLocation" => translated!(
            lang,
            "This file is in an unsupported location.",
            "Расположение файла не поддерживается."
        ),
        "fileInaccessible" => translated!(
            lang,
            "Cannot access this file. Check the path and permissions.",
            "Нет доступа к файлу. Проверьте путь и права доступа."
        ),
        "fileTooLarge" | "imageTooLarge" | "mediaTooLong" => {
            let label = params::def(&a("key")).map_or(
                translated!(lang, "the configured limit", "заданный лимит"),
                |d| d.text(lang).label,
            );
            return translated!(
                lang,
                "This file exceeds {}.",
                "Превышено ограничение «{}».",
                label
            );
        }
        "notText" => translated!(
            lang,
            "This file does not contain plain text.",
            "Файл не содержит обычного текста."
        ),
        "encrypted" => translated!(lang, "The document is encrypted.", "Документ зашифрован."),
        "extractFailed" => translated!(
            lang,
            "Could not extract text. The file may be damaged or unsupported.",
            "Не удалось извлечь текст. Возможно, файл повреждён или его формат не поддерживается."
        ),
        "decodeFailed" => translated!(
            lang,
            "Could not decode this file. It may be damaged or unsupported.",
            "Не удалось декодировать файл. Возможно, он повреждён или его формат не поддерживается."
        ),
        "invalidDimensions" => {
            return translated!(
                lang,
                "Unsupported frame dimensions ({} x {}).",
                "Размеры кадра не поддерживаются ({} × {}).",
                a("width"),
                a("height")
            );
        }
        "invalidPixels" => translated!(
            lang,
            "The pixel data is invalid.",
            "Некорректные данные пикселей."
        ),
        "mediaToolMissing" => translated!(
            lang,
            "The media reader is missing. Reinstall Rummage.",
            "Модуль чтения медиафайлов не найден. Переустановите Rummage."
        ),
        "mediaToolStartFailed" => translated!(
            lang,
            "The media reader could not start. Restart Rummage.",
            "Не удалось запустить модуль чтения медиафайлов. Перезапустите Rummage."
        ),
        "mediaTimeout" => {
            return translated!(
                lang,
                "Reading {} timed out after {} seconds.",
                "При чтении {} превышен лимит времени ({} с).",
                media(),
                a("seconds")
            );
        }
        "mediaDecodeFailed" => {
            return translated!(
                lang,
                "Could not decode the {}. The file may be damaged or unsupported.",
                "Не удалось декодировать {}. Возможно, файл повреждён или его формат не поддерживается.",
                media()
            );
        }
        "noAudio" => translated!(
            lang,
            "No audio track was found.",
            "Звуковая дорожка не найдена."
        ),
        "noVideo" => translated!(
            lang,
            "No video frames were found.",
            "Видеокадры не найдены."
        ),
        "mediaUnsupported" => translated!(
            lang,
            "This system does not support audio or video recognition.",
            "Эта система не поддерживает распознавание аудио или видео."
        ),
        "databaseReadFailed" | "databaseWriteFailed" => {
            translated!(
                lang,
                "Could not access the index. Try again later.",
                "Нет доступа к индексу. Повторите попытку позже."
            )
        }
        "fileNameTooLong" => translated!(
            lang,
            "The file name is too long for content recognition.",
            "Имя файла слишком длинное для распознавания содержимого."
        ),
        "fileTimeout" => {
            return translated!(
                lang,
                "Processing timed out after {} seconds.",
                "Превышен лимит времени обработки ({} с).",
                a("seconds")
            );
        }
        "processingFailed" => translated!(
            lang,
            "An error occurred while processing this file.",
            "При обработке файла произошла ошибка."
        ),
        "interrupted" => translated!(lang, "Indexing was interrupted.", "Индексация прервана."),
        "crashed" => translated!(
            lang,
            "Rummage exited unexpectedly while processing this file.",
            "Во время обработки файла Rummage неожиданно завершил работу."
        ),
        "blacklisted" => {
            return translated!(
                lang,
                "Skipped after {} failed attempts.",
                "Файл пропущен. Число неудачных попыток: {}.",
                a("count")
            );
        }
        "partialMediaFailure" => {
            return translated!(
                lang,
                "Unreadable embedded media items: {}. Document text is searchable.",
                "Не удалось прочитать встроенные медиафайлы ({}). Текст документа доступен для поиска.",
                a("count")
            );
        }
        "" => {
            if let Some(reason) = f.reason.as_deref().filter(|s| !s.is_empty()) {
                return plain(reason);
            }
            translated!(
                lang,
                "The cause of the indexing failure is unknown.",
                "Причина ошибки индексации неизвестна."
            )
        }
        _ if !f.retryable => {
            translated!(lang, "The document is encrypted.", "Документ зашифрован.")
        }
        _ => return recognition(lang, code, &f.reason_args),
    };
    msg.into()
}
