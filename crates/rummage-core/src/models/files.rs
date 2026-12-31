//! - 导入：按大小找出对应的模型文件，边复制到 `<文件名>.import.part`（不碰下载用的 `.part`）边计算哈希，
//!   与已知哈希一致才改名；不认识的文件报错。
//! - 校验（`verify`）：对已安装的文件完整核对大小与 SHA-256，结果由调用方记下。
//! - 删除（`remove`）：删除模型文件与下载、导入留下的临时文件；LiteRT 为它生成的缓存另由 `remove_caches` 删除。调用方先让推理进程退出；Windows 上文件仍被其他程序
//!   打开时删不掉，提示稍后重试，不做强制删除。
use std::fs::{self, File};
use std::io::{self, ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use rummage_embed::space::ModelFile;
use rummage_proto::ModelTaskPhase;
use sha2::{Digest, Sha256};

use super::{Error, Progress, Reporter};

const BUF: usize = 1 << 20;

pub(super) fn hex(digest: &[u8]) -> String {
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

fn read_error(path: &Path, err: io::Error) -> Error {
    log::warn!("无法读取 {}：{err}", path.display());
    Error::Read(path.to_path_buf())
}

pub(super) fn write_error(err: io::Error) -> Error {
    log::warn!("无法写入模型文件：{err}");
    if err.kind() == ErrorKind::StorageFull {
        return Error::StorageFull;
    }
    Error::Write
}

/// 改名为正式文件失败。Windows 上目标被占用（ERROR_ACCESS_DENIED、ERROR_SHARING_VIOLATION，例如推理进程正加载着
/// 旧文件）时提示退出后重试
pub(super) fn rename_error(err: io::Error) -> Error {
    if cfg!(windows) && matches!(err.raw_os_error(), Some(5 | 32)) {
        log::warn!("无法替换模型文件，文件正被使用：{err}");
        return Error::FileInUse;
    }
    write_error(err)
}

/// 计算整个文件的 SHA-256，返回哈希状态（续传时接着用）与读到的字节数；读取前检查占位文件属性
pub(super) fn hash_file(
    path: &Path,
    cancel: &AtomicBool,
    rep: &mut Reporter,
) -> Result<(Sha256, u64), Error> {
    rummage_index::ensure_local(path)?;
    let mut f = File::open(path).map_err(|err| read_error(path, err))?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; BUF];
    let mut n = 0u64;
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err(Error::Cancelled);
        }
        let len = f.read(&mut buf).map_err(|err| read_error(path, err))?;
        if len == 0 {
            return Ok((hasher, n));
        }
        hasher.update(&buf[..len]);
        n += len as u64;
        rep.advance(n);
    }
}

/// `path` 是完整、正确的模型文件；不存在或大小不对时不读内容
pub(super) fn valid(
    path: &Path,
    file: &ModelFile,
    cancel: &AtomicBool,
    rep: &mut Reporter,
) -> Result<bool, Error> {
    match fs::metadata(path) {
        Ok(m) if m.is_file() && m.len() == file.size => {}
        Ok(_) => return Ok(false),
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(false),
        Err(err) => return Err(read_error(path, err)),
    }
    let (hasher, _) = hash_file(path, cancel, rep)?;
    Ok(hex(&hasher.finalize()) == file.sha256)
}

/// 导入用户选择的模型文件：按大小在 `known` 中找到对应的文件，复制到 `dir` 并校验 SHA-256。
/// 返回导入（或已存在且正确）的文件；有不认识的文件时一个也不导入
pub fn import(
    paths: &[PathBuf],
    known: &[&'static ModelFile],
    dir: &Path,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(&Progress),
) -> Result<Vec<&'static ModelFile>, Error> {
    let mut picked = Vec::new();
    for path in paths {
        let name = path
            .file_name()
            .map_or_else(|| path.to_string_lossy(), |n| n.to_string_lossy());
        rummage_index::ensure_local(path)?;
        let len = fs::metadata(path)
            .map_err(|err| read_error(path, err))?
            .len();
        let Some(file) = known.iter().find(|f| f.size == len) else {
            return Err(Error::UnknownImport {
                name: name.into_owned(),
                expected: known.iter().map(|f| f.name).collect(),
            });
        };
        picked.push((path, *file));
    }
    let mut rep = Reporter::new(progress, picked.len());
    fs::create_dir_all(dir).map_err(write_error)?;
    let mut done = Vec::new();
    for (i, (src, file)) in picked.into_iter().enumerate() {
        let target = dir.join(file.name);
        rep.start(ModelTaskPhase::Checking, file, i, 0);
        if !valid(&target, file, cancel, &mut rep)? {
            rep.start(ModelTaskPhase::Copying, file, i, 0);
            let part = dir.join(format!("{}.import.part", file.name));
            let sha = copy_hashed(src, &part, cancel, &mut rep)?;
            if sha != file.sha256 {
                fs::remove_file(&part).map_err(write_error)?;
                let name = src.file_name().unwrap_or_default().to_string_lossy();
                return Err(Error::ImportMismatch(name.into_owned()));
            }
            fs::rename(&part, &target).map_err(rename_error)?;
        }
        if !done.iter().any(|f: &&ModelFile| f.name == file.name) {
            done.push(file);
        }
    }
    Ok(done)
}

/// 完整校验 `path` 处已安装的模型文件；文件不存在或大小不对时为 false
pub fn verify(
    path: &Path,
    file: &'static ModelFile,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(&Progress),
) -> Result<bool, Error> {
    let mut rep = Reporter::new(progress, 1);
    rep.start(ModelTaskPhase::Checking, file, 0, 0);
    valid(path, file, cancel, &mut rep)
}

/// 删除 `dir` 中的模型文件及其 `.part`、`.import.part`；不存在的跳过。`label` 是给用户看的模型名称。
/// 返回模型文件本身是否存在（否则只删了下载或导入了一部分的文件）
pub fn remove(dir: &Path, file: &ModelFile, label: &str) -> Result<bool, Error> {
    let installed = dir.join(file.name).is_file();
    let names = [
        file.name.to_string(),
        format!("{}.part", file.name),
        format!("{}.import.part", file.name),
    ];
    for name in names {
        match fs::remove_file(dir.join(&name)) {
            Ok(()) => {}
            Err(err) if err.kind() == ErrorKind::NotFound => {}
            // ERROR_ACCESS_DENIED、ERROR_SHARING_VIOLATION：文件仍被打开（推理进程没有及时退出，或被杀毒软件等扫描）
            Err(err) if cfg!(windows) && matches!(err.raw_os_error(), Some(5 | 32)) => {
                log::warn!("无法删除 {name}，文件正被使用：{err}");
                return Err(Error::DeleteInUse(label.into()));
            }
            Err(err) => {
                log::warn!("无法删除 {name}：{err}");
                return Err(Error::Delete(label.into()));
            }
        }
    }
    Ok(installed)
}

/// 删除 LiteRT 在 `dir` 中为模型文件 `name` 生成的权重与程序缓存（`<name>.…`、`<name>_…`）。缓存名带模型文件的修改时间
/// 与大小，重新下载的模型不会再用旧缓存；删不掉的只记录警告
pub fn remove_caches(dir: &Path, name: &str) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let file = entry.file_name();
        let is_cache = file
            .to_string_lossy()
            .strip_prefix(name)
            .is_some_and(|rest| rest.starts_with(['.', '_']));
        if is_cache && let Err(err) = fs::remove_file(entry.path()) {
            log::warn!("无法删除模型缓存 {}：{err}", entry.path().display());
        }
    }
}

/// 复制文件并计算 SHA-256；取消或出错时删除写了一半的目标
fn copy_hashed(
    src: &Path,
    dst: &Path,
    cancel: &AtomicBool,
    rep: &mut Reporter,
) -> Result<String, Error> {
    let mut input = File::open(src).map_err(|err| read_error(src, err))?;
    let mut out = File::create(dst).map_err(write_error)?;
    let res = (|| {
        let mut hasher = Sha256::new();
        let mut buf = vec![0u8; BUF];
        let mut n = 0u64;
        loop {
            if cancel.load(Ordering::Relaxed) {
                return Err(Error::Cancelled);
            }
            let len = input.read(&mut buf).map_err(|err| read_error(src, err))?;
            if len == 0 {
                break;
            }
            out.write_all(&buf[..len]).map_err(write_error)?;
            hasher.update(&buf[..len]);
            n += len as u64;
            rep.advance(n);
        }
        out.sync_all().map_err(write_error)?;
        Ok(hex(&hasher.finalize()))
    })();
    if res.is_err() {
        drop(out);
        let _ = fs::remove_file(dst);
    }
    res
}
