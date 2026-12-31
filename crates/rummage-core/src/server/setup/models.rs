//! 模型按界面上的一行（`Slot`）处理：电脑为文字模型与图片与音视频模型；Android 为 LiteRT 通用版（含全部模态，`mmproj`
//!   与它相同）与本机芯片的 NPU 模型（芯片有 NPU 版时）。一行可以有多个文件（分词器、QNN 运行库），一起下载、校验；
//!   删除 NPU 模型时连同 QNN 运行库，分词器留给通用版。
//! - 模型下载、导入、校验与删除（`models`，每一行都能删除）在专用线程中进行，同一时间只有一个任务。核心常驻，界面重启后用 `SetupStatus`
//!   取回进度；进度以 `ModelTask` 事件广播，完成后唤醒索引流水线。除校验外，任务开始前流水线 `hold` 并等推理进程退出，
//!   被它打开的模型文件才能替换或删除。设备检测的子进程也打开着模型文件，所以检测与下载、导入、删除互斥：两边都在
//!   `selftest` 锁内检查对方并登记自己（锁的顺序固定为先 `selftest` 后 `task`），不留空隙。校验只读，不受限制。
//! - 每个模型文件上次完整校验的结果记在 `meta` 表的 `model_verified:<文件名>`（`1:<大小>:<修改时间>` / `0:…`）：下载、导入成功时
//!   记为通过，手动校验与引导中进入下载模型一步时的校验（`VerifyModels`，依次校验没有记录的文件）记下结果，删除时清除。
//!   文件的大小或修改时间与记录不符（手放、替换了文件）时当作没有记录。
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use rummage_embed::npu::{self, QnnEntry};
use rummage_embed::space::{self, ModelFile};
use rummage_index::Db;
use rummage_proto::{
    AUTO_DEVICE, ApiError, CPU_DEVICE, Event, ModelFileStatus, ModelTask, ModelTaskKind,
    ModelTaskPhase, ModelTaskState, Reply, Request,
};

use super::{
    State, api_error, bad_request, config, db, lock, release_limit, selftest, unavailable,
};
use crate::models::{self, Pinned, Progress};
use crate::pipeline::{Config, Hold};
use crate::proxy::{self, Route};

const VERIFIED_KEY: &str = "model_verified:";

/// 界面上的一行模型（见模块说明）
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Slot {
    Main,
    Mmproj,
    Npu,
}

impl Slot {
    fn of(mmproj: bool, npu: bool) -> Slot {
        match (npu, mmproj) {
            (true, _) => Slot::Npu,
            (false, true) => Slot::Mmproj,
            (false, false) => Slot::Main,
        }
    }
}

/// 一行模型的文件：从 Hugging Face 下载的（第一个是这一行的主文件）与 QNN 运行库，各带本地路径
pub(super) struct Files {
    /// 给用户看的名称
    label: &'static str,
    hf: Vec<(Pinned, PathBuf)>,
    qnn: Vec<(&'static QnnEntry, PathBuf)>,
}

impl Files {
    fn main(&self) -> &(Pinned, PathBuf) {
        &self.hf[0]
    }

    /// 全部文件（含 QNN 运行库）与路径
    fn all(&self) -> Vec<(&'static ModelFile, PathBuf)> {
        let hf = self.hf.iter().map(|(p, path)| (p.file, path.clone()));
        let qnn = self.qnn.iter().map(|(e, path)| (&e.file, path.clone()));
        hf.chain(qnn).collect()
    }

    pub(super) fn ready(&self) -> bool {
        self.all().iter().all(|(f, path)| f.check(path).is_ok())
    }

    /// 全部通过才算通过，有一个未通过就是未通过，否则没有记录。
    pub(super) fn verified(&self, db: &Db) -> Result<Option<bool>, ApiError> {
        let mut all = Some(true);
        for (f, path) in self.all() {
            all = match (all, recorded(db, f.name, &path)?) {
                (Some(false), _) | (_, Some(false)) => Some(false),
                (Some(true), Some(true)) => Some(true),
                _ => None,
            };
        }
        Ok(all)
    }

    pub(super) fn status(&self, verified: Option<bool>) -> ModelFileStatus {
        let (main, path) = self.main();
        let ready = self.ready();
        ModelFileStatus {
            name: main.file.name.to_string(),
            bytes: self.all().iter().map(|(f, _)| f.size).sum(),
            ready,
            partial_bytes: std::fs::metadata(
                path.with_file_name(format!("{}.part", main.file.name)),
            )
            .map_or(0, |m| m.len()),
            verified: verified.filter(|_| ready),
            url: main.page(models::OFFICIAL),
        }
    }
}

/// 一行模型的文件；这个平台没有这一行时为空（电脑没有 NPU；Android 的 mmproj 就是通用版，按 `Main` 处理）
pub(super) fn files(cfg: &Config, slot: Slot) -> Option<Files> {
    let Some(lite) = &cfg.litert else {
        let (file, path, label) = match slot {
            Slot::Main => (&space::MODEL, &cfg.model, "文字模型"),
            Slot::Mmproj => (&space::MMPROJ, &cfg.mmproj, "图片与音视频模型"),
            Slot::Npu => return None,
        };
        return Some(Files {
            label,
            hf: vec![(Pinned::gguf(file), path.clone())],
            qnn: Vec::new(),
        });
    };
    let tokenizer = (Pinned::TOKENIZER, lite.tokenizer.clone());
    if slot != Slot::Npu {
        return Some(Files {
            label: "通用模型",
            hf: vec![
                (Pinned::litert(&space::LITERT_MODEL), cfg.model.clone()),
                tokenizer,
            ],
            qnn: Vec::new(),
        });
    }
    let (m, (path, dir)) = (npu::local()?, lite.npu.as_ref()?);
    Some(Files {
        label: "NPU 模型",
        hf: vec![(Pinned::litert(&m.file), path.clone()), tokenizer],
        qnn: npu::qnn_entries(m.vendor)
            .into_iter()
            .map(|e| (e, dir.join(e.file.name)))
            .collect(),
    })
}

/// 全部行的 Hugging Face 文件（导入时按它识别），同一个文件只列一次
fn known_files(cfg: &Config) -> Vec<&'static ModelFile> {
    let mut v: Vec<&'static ModelFile> = Vec::new();
    for slot in [Slot::Main, Slot::Mmproj, Slot::Npu] {
        for (p, _) in files(cfg, slot).map(|f| f.hf).unwrap_or_default() {
            if !v.iter().any(|f| f.name == p.file.name) {
                v.push(p.file);
            }
        }
    }
    v
}

fn models_dir(cfg: &Config) -> PathBuf {
    cfg.model
        .parent()
        .map_or_else(|| PathBuf::from("."), Path::to_path_buf)
}

/// 文件的大小与修改时间（纳秒），用来判断校验记录是否还对应这个文件；读不到时为空
fn file_stamp(path: &Path) -> Option<String> {
    let m = std::fs::metadata(path).ok()?;
    let t = m
        .modified()
        .ok()?
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?;
    Some(format!("{}:{}", m.len(), t.as_nanos()))
}

/// 模型文件上次完整校验的结果；没有记录，或记录对应的不是现在这个文件时为空
fn recorded(db: &Db, name: &str, path: &Path) -> Result<Option<bool>, ApiError> {
    let v = db
        .meta_get(&format!("{VERIFIED_KEY}{name}"))
        .map_err(unavailable)?;
    Ok(v.and_then(|v| {
        let (ok, stamp) = v.split_once(':')?;
        (Some(stamp) == file_stamp(path).as_deref()).then_some(ok == "1")
    }))
}

/// 记下模型文件 `path` 上次完整校验的结果 `ok`，连同它现在的大小与修改时间；`None` 或读不到文件时清除。
/// 返回是否按要求写上了（数据库不可用、读不到文件或写入失败时为否）
pub(super) fn set_verified(state: &State, name: &str, result: Option<(&Path, bool)>) -> bool {
    let Ok(core) = &state.db else {
        log::warn!("索引数据库不可用，无法记录模型的校验结果。");
        return false;
    };
    let db = lock(&core.db);
    let key = format!("{VERIFIED_KEY}{name}");
    let stamp = result.and_then(|(path, ok)| Some((ok, file_stamp(path)?)));
    let res = match &stamp {
        Some((ok, stamp)) => db.meta_set(&key, &format!("{}:{stamp}", u8::from(*ok))),
        None => db.meta_delete(&key),
    };
    if let Err(err) = res {
        log::warn!("无法记录模型的校验结果：{err}");
        return false;
    }
    result.is_none() || stamp.is_some()
}

impl State {
    fn update_task(&self, f: impl FnOnce(&mut ModelTask)) {
        let mut task = lock(&self.setup.task);
        if let Some(t) = task.as_mut() {
            f(t);
            // 在锁内广播，事件顺序与修改顺序一致；没有订阅者时 send 返回错误，忽略
            let _ = self.events.send(Event::ModelTask(t.clone()));
        }
    }
}

pub(super) fn respond(state: &Arc<State>, body: Request) -> Result<Reply, ApiError> {
    match body {
        Request::DownloadModels {
            source,
            mmproj,
            npu,
        } => {
            let hub =
                models::hub(&source).map_err(|msg| bad_request("model.invalidSource", msg))?;
            let cfg = config(state)?;
            let mut rows = Vec::new();
            if npu {
                rows.push(files(cfg, Slot::Npu).ok_or_else(no_npu)?);
            } else {
                rows.push(files(cfg, Slot::Main).expect("每个平台都有主模型"));
                if mmproj && cfg.litert.is_none() {
                    rows.extend(files(cfg, Slot::Mmproj));
                }
            }
            let dir = models_dir(cfg);
            let hf: Vec<Pinned> = rows.iter().flat_map(|r| r.hf.iter().map(|x| x.0)).collect();
            let qnn: Vec<&'static QnnEntry> = rows
                .iter()
                .flat_map(|r| r.qnn.iter().map(|x| x.0))
                .collect();
            let qnn_dir = rows
                .iter()
                .find_map(|r| r.qnn.first().and_then(|(_, p)| p.parent()))
                .map_or_else(|| dir.clone(), Path::to_path_buf);
            let all: Vec<(&'static ModelFile, PathBuf)> =
                rows.iter().flat_map(Files::all).collect();
            let setting = proxy::load(&*db(state)?).map_err(unavailable)?;
            let route = Route::from_setting(&setting);
            let s = state.clone();
            start_task(state, ModelTaskKind::Download, move |cancel, progress| {
                models::download(&hub, &hf, &dir, &qnn, &qnn_dir, &route, cancel, progress)?;
                for (f, path) in &all {
                    set_verified(&s, f.name, Some((path, true)));
                }
                Ok(("model.ready", "模型已就绪。".to_string(), String::new()))
            })
        }
        Request::ImportModels { paths } => {
            if paths.is_empty() {
                return Err(bad_request("model.noSelection", "请选择要导入的模型文件。"));
            }
            let cfg = config(state)?;
            let dir = models_dir(cfg);
            let known = known_files(cfg);
            let labels: Vec<(&'static str, &'static str)> = [Slot::Main, Slot::Mmproj, Slot::Npu]
                .into_iter()
                .filter_map(|slot| files(cfg, slot))
                .map(|f| (f.main().0.file.name, f.label))
                .collect();
            let paths: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
            let s = state.clone();
            start_task(state, ModelTaskKind::Import, move |cancel, progress| {
                models::import(&paths, &known, &dir, cancel, progress).map(|got| {
                    for f in &got {
                        set_verified(&s, f.name, Some((&dir.join(f.name), true)));
                    }
                    let mut names: Vec<&str> = Vec::new();
                    for (name, label) in &labels {
                        if got.iter().any(|f| f.name == *name) && !names.contains(label) {
                            names.push(label);
                        }
                    }
                    if names.is_empty() {
                        return ("model.imported", "已导入。".to_string(), String::new());
                    }
                    (
                        "model.imported",
                        format!("已导入{}。", names.join("和")),
                        names
                            .iter()
                            .map(|n| models::model_key(n))
                            .collect::<Vec<_>>()
                            .join(","),
                    )
                })
            })
        }
        Request::CancelModelTask => {
            lock(&state.setup.cancel).store(true, Ordering::Relaxed);
            Ok(Reply::Done)
        }
        Request::VerifyModel { mmproj, npu } => {
            let cfg = config(state)?;
            let row = files(cfg, Slot::of(mmproj, npu)).ok_or_else(no_npu)?;
            if !row.ready() {
                return Err(bad_request(
                    "model.notInstalled",
                    format!("{}尚未安装，请先下载或导入。", row.label),
                )
                .arg(
                    "model",
                    rummage_proto::ErrorArg::Str(models::model_key(row.label).into()),
                ));
            }
            let label = row.label;
            let list = row.all().into_iter().map(|(f, p)| (f, p, label)).collect();
            verify_models(state, list, format!("{label}校验通过。"))
        }
        Request::VerifyModels { mmproj, npu } => {
            let cfg = config(state)?;
            let mut rows = vec![Slot::Main];
            if mmproj && cfg.litert.is_none() {
                rows.push(Slot::Mmproj);
            }
            if npu {
                rows.push(Slot::Npu);
            }
            let mut list = Vec::new();
            {
                let db = db(state)?;
                // 记为未通过的不重校，由用户重新下载或导入；换了文件时记录失效，会重新校验
                for row in rows.into_iter().filter_map(|slot| files(cfg, slot)) {
                    for (f, path) in row.all() {
                        let seen = list
                            .iter()
                            .any(|(x, _, _): &(&ModelFile, PathBuf, &str)| x.name == f.name);
                        if !seen
                            && f.check(&path).is_ok()
                            && recorded(&db, f.name, &path)?.is_none()
                        {
                            list.push((f, path, row.label));
                        }
                    }
                }
            }
            if list.is_empty() {
                return Ok(Reply::Done);
            }
            verify_models(state, list, "模型校验通过。".to_string())
        }
        Request::DeleteModel { mmproj, npu } => {
            let cfg = config(state)?;
            let row = files(cfg, Slot::of(mmproj, npu)).ok_or_else(no_npu)?;
            let label = row.label;
            // 分词器留给通用版；NPU 模型连同 QNN 运行库
            let main = row.main().clone();
            let qnn: Vec<(&'static ModelFile, PathBuf)> =
                row.qnn.iter().map(|(e, p)| (&e.file, p.clone())).collect();
            let cache = cfg.litert.as_ref().map(|l| l.cache_dir.clone());
            let s = state.clone();
            // 删除主模型后流水线取不到引擎，状态为 `no_model`，不再识别新内容（`pipeline::engine`）
            start_task(state, ModelTaskKind::Delete, move |_, progress| {
                progress(&Progress {
                    phase: ModelTaskPhase::Preparing,
                    file: main.0.file.name,
                    index: 1,
                    count: 1,
                    done: 0,
                    total: 0,
                    speed: None,
                });
                let dir = main
                    .1
                    .parent()
                    .map_or_else(|| PathBuf::from("."), Path::to_path_buf);
                let installed = models::remove(&dir, main.0.file, label)?;
                set_verified(&s, main.0.file.name, None);
                if let Some(cache) = &cache {
                    models::remove_caches(cache, main.0.file.name);
                }
                for (f, path) in &qnn {
                    let dir = path
                        .parent()
                        .map_or_else(|| PathBuf::from("."), Path::to_path_buf);
                    models::remove(&dir, f, label)?;
                    set_verified(&s, f.name, None);
                }
                // 选了 CPU 而 CPU 要用的通用版已删除：改回自动选择（只有 NPU 模型时不能选 CPU）
                if s.preferred_device() == CPU_DEVICE
                    && s.config.get().is_some_and(|c| !c.cpu_model_ok())
                    && let Err(err) = selftest::set_preferred_device(&s, AUTO_DEVICE.to_string())
                {
                    log::warn!("无法把所选的设备改回自动选择：{}", err.message);
                }
                Ok(if installed {
                    (
                        "model.deleted",
                        format!("已删除{label}。"),
                        models::model_key(label).into(),
                    )
                } else {
                    (
                        "model.partialDeleted",
                        "已删除下载了一部分的文件。".to_string(),
                        String::new(),
                    )
                })
            })
        }
        other => unreachable!("server::respond 只把引导相关的请求交给这里：{other:?}"),
    }
}

/// 芯片没有 NPU 版模型时请求 NPU 模型的回复
fn no_npu() -> ApiError {
    bad_request("model.noNpu", "这台设备的芯片没有对应的 NPU 模型。")
}

/// 在后台依次完整校验 `files`（文件、路径、给用户看的名称）并记下结果，成功时的消息为 `done`；
/// 一个文件校验不通过时继续校验其余的，一次说明所有出问题的模型
fn verify_models(
    state: &Arc<State>,
    files: Vec<(&'static ModelFile, PathBuf, &'static str)>,
    done: String,
) -> Result<Reply, ApiError> {
    let s = state.clone();
    start_task(state, ModelTaskKind::Verify, move |cancel, progress| {
        let mut failed = Vec::new();
        for (i, (file, path, label)) in files.iter().enumerate() {
            let ok = models::verify(path, file, cancel, &mut |p| {
                progress(&Progress {
                    index: i as u32 + 1,
                    count: files.len() as u32,
                    ..p.clone()
                })
            })?;
            // 没记下时引导会一直等校验记录，按失败结束
            if !set_verified(&s, file.name, Some((path, ok))) {
                return Err(models::Error::SaveVerification);
            }
            if !ok {
                failed.push(*label);
            }
        }
        if !failed.is_empty() {
            return Err(models::Error::Verification(failed));
        }
        let models = files
            .iter()
            .map(|(_, _, label)| models::model_key(label))
            .collect::<std::collections::BTreeSet<_>>()
            .into_iter()
            .collect::<Vec<_>>()
            .join(",");
        Ok(("model.verified", done, models))
    })
}

/// 开始一个模型任务；已有任务在进行时拒绝。`work` 在专用线程中运行，成功时返回给用户看的完成说明。
/// 校验只读文件，不暂停建立索引；其他任务要替换或删除模型文件，先暂停并等推理进程退出，设备检测进行中时拒绝
fn start_task(
    state: &Arc<State>,
    kind: ModelTaskKind,
    work: impl FnOnce(
        &AtomicBool,
        &mut dyn FnMut(&Progress),
    ) -> Result<(&'static str, String, String), models::Error>
    + Send
    + 'static,
) -> Result<Reply, ApiError> {
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let selftest = lock(&state.setup.selftest);
        let mut task = lock(&state.setup.task);
        if task
            .as_ref()
            .is_some_and(|t| t.state == ModelTaskState::Running)
        {
            return Err(bad_request(
                "model.busy",
                "模型正在下载、导入、校验或删除，请等它完成后再试。",
            ));
        }
        if kind != ModelTaskKind::Verify && selftest.running {
            return Err(bad_request(
                "device.busy",
                "设备检测正在进行，请等它完成后再试。",
            ));
        }
        *lock(&state.setup.cancel) = cancel.clone();
        let t = ModelTask {
            kind,
            state: ModelTaskState::Running,
            phase: ModelTaskPhase::Preparing,
            file: None,
            index: 0,
            count: 0,
            done: 0,
            total: 0,
            speed: None,
            message: None,
            reason: None,
            args: Default::default(),
        };
        let _ = state.events.send(Event::ModelTask(t.clone()));
        *task = Some(t);
    }
    let s = state.clone();
    let spawned = std::thread::Builder::new()
        .name("model-task".into())
        .spawn(move || {
            // 任务期间推理暂停；先等旧引擎的推理进程退出，被它打开的模型文件才能替换或删除。等不到时照常进行，
            // 改名或删除失败时由 models 提示文件正被使用
            let pipeline = s.pipeline.get().filter(|_| kind != ModelTaskKind::Verify);
            if let Some(p) = pipeline {
                let released = p.hold(Hold::Models, true);
                if !p.wait_released(released, release_limit(&s.params())) {
                    log::warn!("等待推理引擎释放模型文件超时，继续模型任务。");
                }
            }
            let res = work(&cancel, &mut |p| {
                s.update_task(|t| {
                    t.phase = p.phase;
                    t.file = Some(p.file.to_string());
                    t.index = p.index;
                    t.count = p.count;
                    t.done = p.done;
                    t.total = p.total;
                    t.speed = p.speed;
                })
            });
            let verb = match kind {
                ModelTaskKind::Download => "下载",
                ModelTaskKind::Import => "导入",
                ModelTaskKind::Verify => "校验",
                ModelTaskKind::Delete => "删除",
            };
            let mut args = rummage_proto::ErrorArgs::new();
            let (state, reason, message) = match res {
                Ok((reason, msg, models)) => {
                    if !models.is_empty() {
                        args.insert("models".into(), rummage_proto::ErrorArg::Str(models));
                    }
                    (ModelTaskState::Done, reason, msg)
                }
                Err(models::Error::Cancelled) => (
                    ModelTaskState::Cancelled,
                    if kind == ModelTaskKind::Download {
                        "model.cancelledKeepPartial"
                    } else {
                        "model.cancelled"
                    },
                    match kind {
                        ModelTaskKind::Download => {
                            "已取消下载，已下载的部分会保留，下次继续。".to_string()
                        }
                        _ => format!("已取消{verb}。"),
                    },
                ),
                Err(err) => {
                    let msg = err.to_string();
                    log::warn!("模型{verb}失败：{msg}");
                    let (reason, details) = err.details();
                    args = details;
                    (ModelTaskState::Failed, reason, msg)
                }
            };
            s.update_task(|t| {
                t.speed = None;
                t.state = state;
                t.message = Some(message);
                t.reason = Some(reason.into());
                t.args = args;
            });
            if let Some(p) = pipeline {
                p.hold(Hold::Models, false);
            }
        });
    if let Err(err) = spawned {
        log::error!("无法启动模型任务线程：{err}");
        state.update_task(|t| {
            t.state = ModelTaskState::Failed;
            t.reason = Some("model.startFailed".into());
            t.message = Some("无法开始任务，请重试。".into());
        });
        return Err(api_error(ApiError::INTERNAL, "无法开始任务，请重试。")
            .with_reason("model.startFailed"));
    }
    Ok(Reply::Done)
}
