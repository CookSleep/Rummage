//! 首次使用引导在核心状态上的部分：
//! - 引导是否完成记在 `meta` 表的 `onboarded`（`1` / `0`）。全新的数据目录没有这一项，由 `configure` 记为未完成。
//!   未完成时流水线保持 `Hold::Setup`，只扫描、建文件名索引，`FinishSetup` 后才开始建内容索引。
//!   引导进行到的步骤记在 `meta` 表的 `onboarding_step`，随数据目录迁移，重启后界面从这一步继续；`FinishSetup` 时删除。
//! - 模型文件、校验记录与任务调度见 `models`，索引预估见 `estimate`。
//! - 设备自检在专用线程中运行 `selftest::run`（每个候选都在可强行结束的推理子进程中，GPU 有总时限）。开始前流水线
//!   `hold`，并等处理中的作业结束、旧引擎的推理进程退出（最多 `file_timeout_s + infer_timeout_s`）。拿到报告后让流水线
//!   `reload`，按新记录选择后端，不需要重启；引导中发起、用户此前选了 CPU 时改回自动选择，其余情况保留用户的选择；
//!   检测出错时保持原来的选择。
//! - 用户选择的设备记在 `meta` 表的 `preferred_device`（`pipeline::PREFERRED_DEVICE_KEY`），没有这一项时自动选择。
//!   只能选 CPU 或自检记录中通过检测、目前能用的显卡；选了的显卡之后不能用时流水线按自动选择，`SelftestStatus::preferred_error`
//!   说明原因。
//! - 本次运行中显卡出的问题（`State::disabled`，与流水线共用）：停用的显卡（自检中暂时性失败的，以及流水线运行中失效、
//!   唤醒验证失败的）自动检测时直接跳过，流水线选设备时也跳过；无法排除驱动原因时所有显卡都停用、只用 CPU，本次运行
//!   也不再自动检测设备（不自动重试）。用户主动的检测不算自动重试：手动检测测所有显卡，完成后
//!   停用全部清除；解除屏蔽时清掉这块显卡的停用并当场重测，所有显卡都已停用时，它通过后只恢复它，其他显卡（含上次检测中有、当时已拔出的）逐块停用到重新启动为止。流水线记下最近出问题的设备，它与实际使用的设备不同时由
//!   `SelftestStatus::failed` 指出（屏蔽后照样指出）；手动检测完成后以本次结果为准、不再指出，此刻已屏蔽的除外。每块显卡现在的情况（可用、本次运行停用、不在系统中、已屏蔽）
//!   由 `DeviceResult::state` 给出；已屏蔽的显卡一般不在检测结果中（本次测过且未通过时例外），由 `SelftestStatus::blocked` 列出，界面据此说明出问题的设备重启后是否照常使用。
//! - 解除屏蔽（`UnblockGpu`）：删除这块显卡的全部屏蔽记录，缓存的结果中它改为“已跳过”（界面显示为未检测），随即开始
//!   只测它的检测（`selftest::Mode::Retest`：其余设备照缓存原样显示、不测试，保存时只替换缓存中这一项；其余按手动检测对待，
//!   暂停建立索引、不受暂停条件限制、出错时说明原因）。不在系统中、缓存结果没测过本次需要的图片与音视频（请用户整体重新检测），或检测没能开始（缺模型、模型任务进行中）时不当场重测，
//!   回复说明原因，它保持未检测，下次手动检测或下次启动后的自动检测时重测；出错时同样保持未检测。手动检测中通过的显卡
//!   同样删除屏蔽记录。检测进行中不能解除。未通过的设备可以同样重测（`UnblockGpu` 的 `failed`）：删除它的未通过记录，其余流程相同。
//! - 缓存的自检结果过期时标记 `stale`：显卡有增减或更换、运行库或模型变化、所需模态（`index_images`、`index_audio`
//!   或 `index_video` 开启且 mmproj 可用）上次没测，或有暂时性失败、被跳过的显卡（本次运行中检测过时不算，下次启动重测）；
//!   只更新驱动不算（见 `selftest` 的 `cache` 模块）。
//! - 过期后自动在后台重新检测（`auto_selftest`，由暂停检测线程每 5 秒调用）：只在有待建立索引（含重建）的文件、
//!   不处于任何暂停（手动、电池、全屏、磁盘空间、睡眠）、不在引导、模型任务或清空索引中、本次运行显卡没出过错、
//!   用户没有选择只用 CPU 时开始；每次运行只发起一次（失败或超时也不再自动重试），用户本次运行中手动检测过也不再发起。
//!   检测期间流水线不 `hold`，改为 `Pipeline::cpu_only` 暂时只用 CPU、照常建索引（选用 NPU 时仍 `hold`：CPU 用的通用版与 NPU 的模型不同）；只测失效的部分（显卡有增减或更换时只测变化的显卡；运行库或模型变化、新需要图片与音视频模型时 CPU 也重测），
//!   不测有过屏蔽记录的显卡（`selftest::Options::auto`）。通过时按新记录切回显卡，不提示；未通过时保持 CPU，
//!   `SelftestStatus::auto` 让设置页说明原因。
//!   与模型任务的互斥、界面显示的检测状态与手动检测相同。
//!   进行中进入任何暂停（含即将睡眠）时中止（`stop_auto_selftest`，结束检测子进程，不缓存结果；已测完的显卡的屏蔽与未通过记录照常保存，正在测的显卡的子进程结束不了时屏蔽它）。自动检测出错
//!   （等引擎释放超时、样本无效）或被中止时只写日志，不写 `SelftestStatus::error`，界面照旧显示上次缓存的结果。
//! - 设备检测、检测状态与选择设备的实现在 `selftest` 子模块。
mod estimate;
mod models;
mod selftest;

use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use rummage_proto::{
    AUTO_DEVICE, ApiError, ModelTask, ParamValue, Reply, Request, SelftestStatus, SetupStatus,
    params,
};

use self::models::{Slot, files};
use super::{State, api_error, db, lock, unavailable};
use crate::models::{OFFICIAL, Pinned};
use crate::pipeline::{
    self, Config, Hold, ONBOARDED_KEY, ONBOARDING_STEP_KEY, PREFERRED_DEVICE_KEY,
};
use crate::proxy::{self, SaveError};

/// 引导相关的运行状态
#[derive(Default)]
pub(super) struct Setup {
    /// 最近一次模型任务
    task: Mutex<Option<ModelTask>>,
    /// 当前任务的取消标志
    cancel: Mutex<Arc<AtomicBool>>,
    /// 本次运行中最近一次自检的状态；`preferred`、`stale` 等在读取时填入
    selftest: Mutex<SelftestStatus>,
    /// 本次运行中拿到过检测报告（已写入缓存）：其中暂时性失败、被跳过的显卡下次启动才重测，现在不算过期
    tested: AtomicBool,
    /// 本次运行中开始过检测（自动或手动），之后不再自动发起
    started: AtomicBool,
    /// 自动检测的中止标志（`State::stop_auto_selftest`）；每次运行只自动检测一次，不需要复位
    auto_cancel: Arc<AtomicBool>,
    /// 最近一次检测只测的设备（解除屏蔽后的重测，`selftest::Mode::Retest`）；其他检测为空。
    /// 判断检测结果中哪些已屏蔽的显卡是本次真正测过的
    only: Mutex<Option<String>>,
}

fn bad_request(reason: &str, msg: impl Into<String>) -> ApiError {
    api_error(ApiError::BAD_REQUEST, msg).with_reason(reason)
}

pub(super) fn config(state: &State) -> Result<&Config, ApiError> {
    state.config.get().ok_or_else(|| {
        api_error(ApiError::UNAVAILABLE, "后台服务尚未就绪，请稍后再试。")
            .with_reason("core.notReady")
    })
}

/// 开启了需要 mmproj 的类型（图片、音频或视频）
fn mmproj_on(values: &std::collections::BTreeMap<String, ParamValue>) -> bool {
    ["index_images", "index_audio", "index_video"]
        .iter()
        .any(|k| params::flag(values, k))
}

/// 等引擎释放的上限：处理中的作业最多还要 `file_timeout_s`，推理最多 `infer_timeout_s`
pub(super) fn release_limit(values: &std::collections::BTreeMap<String, ParamValue>) -> Duration {
    let secs = ["file_timeout_s", "infer_timeout_s"]
        .iter()
        .map(|k| pipeline::int(values, k).max(0) as u64)
        .sum();
    Duration::from_secs(secs)
}

impl State {
    /// 交给核心运行库、模型与黄金样本的位置；数据库可用且还没有引导记录（全新的数据目录）时记为未完成。
    /// 会读写数据库，在阻塞线程中调用
    pub fn configure(&self, cfg: Config) {
        if let Ok(core) = &self.db {
            let db = lock(&core.db);
            match db.meta_get(ONBOARDED_KEY) {
                Ok(Some(_)) => {}
                Ok(None) => {
                    if let Err(err) = db.meta_set(ONBOARDED_KEY, "0") {
                        log::warn!("无法记录引导状态：{err}");
                    }
                }
                Err(err) => log::warn!("无法读取引导状态：{err}"),
            }
        }
        let _ = self.config.set(cfg);
    }

    /// 用户选择的设备，没有选择或读取失败时为 `auto`
    fn preferred_device(&self) -> String {
        let saved = match &self.db {
            Ok(core) => lock(&core.db)
                .meta_get(PREFERRED_DEVICE_KEY)
                .unwrap_or_else(|err| {
                    log::warn!("无法读取所选的设备：{err}");
                    None
                }),
            Err(_) => None,
        };
        saved.unwrap_or_else(|| AUTO_DEVICE.to_string())
    }

    /// 已完成引导；数据库不可用或读取失败时为否
    fn onboarded(&self) -> bool {
        let Ok(core) = &self.db else {
            return false;
        };
        lock(&core.db)
            .meta_get(ONBOARDED_KEY)
            .is_ok_and(|v| v.as_deref() == Some("1"))
    }
}

/// 引导相关的请求（`Request::SetupStatus` 等，见 `rummage_proto::Request`）
pub(super) fn respond(state: &Arc<State>, body: Request) -> Result<Reply, ApiError> {
    match body {
        Request::SetupStatus => status(state).map(|s| Reply::Setup(Box::new(s))),
        Request::FinishSetup => {
            let db = db(state)?;
            db.meta_delete(ONBOARDING_STEP_KEY).map_err(unavailable)?;
            db.meta_set(ONBOARDED_KEY, "1").map_err(unavailable)?;
            drop(db);
            if let Some(p) = state.pipeline.get() {
                p.hold(Hold::Setup, false);
            }
            Ok(Reply::Done)
        }
        Request::SetProxy { setting } => match proxy::save(&*db(state)?, setting) {
            Ok(saved) => Ok(Reply::Proxy(saved)),
            Err(SaveError::Invalid { reason, message }) => Err(bad_request(reason, message)),
            Err(SaveError::Db(err)) => Err(unavailable(err)),
        },
        Request::RunSelftest { onboarding } => {
            selftest::start_selftest(state, onboarding, selftest::Mode::Manual)
        }
        Request::SetPreferredDevice { device } => selftest::set_preferred_device(state, device),
        Request::UnblockGpu { device, failed } => selftest::unblock_gpu(state, device, failed),
        Request::SetOnboardingStep { step } => {
            db(state)?
                .meta_set(ONBOARDING_STEP_KEY, &step.to_string())
                .map_err(unavailable)?;
            Ok(Reply::Done)
        }
        Request::Estimate => estimate::estimate(state).map(Reply::Estimate),
        other => models::respond(state, other),
    }
}

fn status(state: &State) -> Result<SetupStatus, ApiError> {
    let cfg = config(state)?;
    let mut rows =
        [Slot::Main, Slot::Mmproj, Slot::Npu].map(|slot| files(cfg, slot).map(|row| (row, None)));
    let (onboarded, step, proxy) = {
        let db = db(state)?;
        let onboarded = db.meta_get(ONBOARDED_KEY).map_err(unavailable)?;
        // 格式不对时从头开始
        let step = db.meta_get(ONBOARDING_STEP_KEY).map_err(unavailable)?;
        for (row, verified) in rows.iter_mut().flatten() {
            *verified = row.verified(&db)?;
        }
        (
            onboarded.as_deref() == Some("1"),
            step.and_then(|s| s.parse().ok()).unwrap_or(0),
            proxy::load(&db).map_err(unavailable)?,
        )
    };
    // 先取出任务再读自检状态，避免同时持有 task 与 selftest 两把锁。
    let task = lock(&state.setup.task).clone();
    let [model, mmproj, npu] = rows.map(|row| row.map(|(files, verified)| files.status(verified)));
    let model = model.expect("每个平台都有主模型");
    let npu_chip = npu.as_ref().map(|_| rummage_embed::cpu_name().to_string());
    Ok(SetupStatus {
        onboarded,
        step,
        mmproj: mmproj.unwrap_or_else(|| model.clone()),
        model,
        npu,
        tokenizer_url: cfg
            .litert
            .as_ref()
            .map(|_| Pinned::TOKENIZER.page(OFFICIAL)),
        npu_chip,
        task,
        selftest: state.selftest_status(),
        proxy,
    })
}

#[cfg(test)]
mod tests;
