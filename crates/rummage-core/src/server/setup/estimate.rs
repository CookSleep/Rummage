//! 预估只给出各文件夹按种类的数量与大小、长图切片的段数（每个文件夹随机抽 `ESTIMATE_SAMPLE` 张图片只读文件头，按当前参数
//!   切段后放大到图片总数），以及数据目录所在磁盘的剩余空间，时间与空间由界面按自检速度换算。
use std::collections::BTreeMap;
use std::path::PathBuf;

use rummage_proto::{ApiError, Estimate, KindTotal, ParamValue, RootEstimate, params};

use super::{State, db, unavailable};

/// 预估时每个文件夹抽样读取文件头的图片数：只读几 KB，几百张不到一秒
const ESTIMATE_SAMPLE: u32 = 200;

/// 按抽样的图片推算各文件夹长图切片的总段数：抽到的图片按当前参数切段，段数之和按图片总数放大
fn estimate_slices(
    sample: &[(i64, PathBuf)],
    totals: &[(i64, String, u64, u64)],
    values: &BTreeMap<String, ParamValue>,
) -> BTreeMap<i64, u64> {
    let ratio = params::float(values, "long_image_ratio");
    let max = params::int(values, "long_image_max_slices").max(0) as u32;
    let mut out = BTreeMap::new();
    for (root, path) in sample {
        // 读文件头也要先排除网盘占位文件
        if rummage_index::ensure_local(path).is_err() {
            continue;
        }
        let n = rummage_media::dimensions(path).map_or(0, |(w, h)| {
            rummage_media::slices(w, h, ratio, max).len() as u64
        });
        let e = out.entry(*root).or_insert((0u64, 0u64));
        *e = (e.0 + 1, e.1 + n);
    }
    out.into_iter()
        .map(|(root, (seen, slices))| {
            let files = totals
                .iter()
                .find(|t| t.0 == root && t.1 == "image")
                .map_or(0, |t| t.2);
            (root, slices * files / seen.max(1))
        })
        .collect()
}

pub(super) fn estimate(state: &State) -> Result<Estimate, ApiError> {
    let (roots, totals, sample) = {
        let db = db(state)?;
        (
            db.list_roots().map_err(unavailable)?,
            db.kind_totals().map_err(unavailable)?,
            db.sample_images(ESTIMATE_SAMPLE).map_err(unavailable)?,
        )
    };
    let slices = estimate_slices(&sample, &totals, &state.params());
    Ok(Estimate {
        scanning: state.scan_busy(),
        free_gb: state
            .db
            .as_ref()
            .ok()
            .and_then(|c| crate::platform::free_gb(&c.dir)),
        roots: roots
            .into_iter()
            .map(|r| RootEstimate {
                scanning: state.counting(r.id),
                id: r.id,
                path: r.path,
                files: r.files.max(0) as u64,
                kinds: totals
                    .iter()
                    .filter(|t| t.0 == r.id)
                    .map(|t| {
                        (
                            t.1.clone(),
                            KindTotal {
                                files: t.2,
                                bytes: t.3,
                                slices: if t.1 == "image" {
                                    slices.get(&r.id).copied().unwrap_or(0)
                                } else {
                                    0
                                },
                            },
                        )
                    })
                    .collect(),
            })
            .collect(),
    })
}
