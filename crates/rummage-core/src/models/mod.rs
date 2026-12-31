//! 模型文件的下载、导入与校验。
//! - 给用户看的错误都是带处理建议的中文整句，英文的系统与网络错误只写进日志。
//! - 读取文件内容前都先检查网盘占位文件属性（`rummage_index::ensure_local`）。
//! - 网络错误转换成中文原因，能区分是不是代理服务器的问题。
//!
//! 任务在调用方的线程上运行（核心为每个任务开专用线程）；下载用一个单线程 tokio 运行时，读取与取消同时等待。

mod download;
mod files;
#[cfg(test)]
mod tests;

use std::path::PathBuf;
use std::time::{Duration, Instant};

use reqwest::Url;
use rummage_embed::space::{self, ModelFile};
use rummage_proto::{ModelSource, ModelTaskPhase};

pub use download::download;
pub use files::{import, remove, remove_caches, verify};

pub const OFFICIAL: &str = "https://huggingface.co";
pub const MODELSCOPE: &str = "https://modelscope.cn";
/// 进度回调的最小间隔
const REPORT_EVERY: Duration = Duration::from_millis(250);

#[derive(Debug, PartialEq, thiserror::Error)]
pub enum Error {
    #[error("已取消。")]
    Cancelled,
    #[error("无法开始下载，请重试；仍然失败时请重新启动 Rummage。")]
    Runtime,
    #[error("无法创建网络连接，请检查代理设置后重试。")]
    Client,
    #[error("下载源地址格式不正确，请检查后重试。")]
    InvalidUrl,
    #[error("下载 NPU 运行库时服务器返回的数据不对，请稍后重试。")]
    QnnRange,
    #[error("下载 NPU 运行库时连接中断，请重试。")]
    QnnInterrupted,
    #[error("下载的 NPU 运行库与预期的不同，请稍后重试。")]
    QnnHeader,
    #[error("下载的 NPU 运行库已损坏，请重试。")]
    QnnCorrupt,
    #[error("下载源不接受续传，已删除下载了一部分的文件，请重试。")]
    RangeNotSupported,
    #[error("下载源返回的数据不完整，请重试或换一个下载源。")]
    InvalidRange,
    #[error("磁盘空间不足，无法保存模型文件，请清理数据目录所在的磁盘后重试。")]
    StorageFull,
    #[error("无法保存模型文件，请检查数据目录所在磁盘的剩余空间与权限后重试。")]
    Write,
    #[error("模型文件正被使用，请从托盘退出 Rummage 后重试。")]
    FileInUse,
    #[error("下载的 \"{0}\" 不完整或已损坏，请重试。")]
    QnnChecksum(&'static str),
    #[error("下载源提供的 \"{0}\" 与 Rummage 需要的版本不一致，请换一个下载源。")]
    RemoteMismatch(&'static str),
    #[error("下载源返回的 \"{0}\" 比预期的大，可能不是所需的版本，请换一个下载源。")]
    TooLarge(&'static str),
    #[error("下载的 \"{0}\" 不完整或已损坏，已删除。请重试，或换一个下载源。")]
    Checksum(&'static str),
    #[error("\"{0}\" 的内容与 Rummage 需要的模型不一致，可能已损坏或不是所需的版本。")]
    ImportMismatch(String),
    #[error("{0}正被使用，暂时无法删除，请稍后再试。")]
    DeleteInUse(String),
    #[error("无法删除{0}，请检查数据目录的权限后重试。")]
    Delete(String),
    #[error("下载中断（\"{file}\" 只收到 {have} / {size} 字节），请重试，会从中断处继续。")]
    Incomplete {
        file: &'static str,
        have: u64,
        size: u64,
    },
    #[error(transparent)]
    Local(#[from] rummage_index::FsError),
    #[error("无法读取 \"{}\"，请确认文件存在、没有被其他程序占用后重试。", .0.display())]
    Read(PathBuf),
    #[error("\"{name}\" 不是 Rummage 使用的模型文件，请选择 {}。", .expected.iter().map(|n| format!("\"{n}\"")).collect::<Vec<_>>().join(" 或 "))]
    UnknownImport {
        name: String,
        expected: Vec<&'static str>,
    },
    #[error("无法保存校验结果，请重试。")]
    SaveVerification,
    #[error("{}已损坏或不完整，请重新下载或导入。", .0.join("和"))]
    Verification(Vec<&'static str>),
    #[error("下载源上找不到模型文件，请换一个下载源。")]
    NotFound,
    #[error("下载源拒绝了访问（HTTP {0}），请换一个下载源。")]
    Forbidden(u16),
    #[error("代理服务器要求身份验证，请检查代理地址中的用户名和密码。")]
    ProxyAuth,
    #[error("下载源限制了请求频率，请稍后再试或换一个下载源。")]
    RateLimited,
    #[error("下载源暂时不可用（HTTP {0}），请稍后再试或换一个下载源。")]
    Server(u16),
    #[error("下载源返回了错误（HTTP {0}），请换一个下载源。")]
    Http(u16),
    #[error("{reason}{}。", .code.map_or_else(String::new, |c| format!("（错误码 {c}）")))]
    Network {
        reason: NetworkError,
        code: Option<i32>,
    },
}

impl Error {
    pub fn details(&self) -> (&'static str, rummage_proto::ErrorArgs) {
        use rummage_proto::ErrorArg::{Int, Str};
        let mut args = rummage_proto::ErrorArgs::new();
        let reason = match self {
            Self::Cancelled => "model.cancelled",
            Self::Runtime => "model.runtime",
            Self::Client => "model.client",
            Self::InvalidUrl => "model.invalidUrl",
            Self::QnnRange => "model.qnnRange",
            Self::QnnInterrupted => "model.qnnInterrupted",
            Self::QnnHeader => "model.qnnHeader",
            Self::QnnCorrupt => "model.qnnCorrupt",
            Self::RangeNotSupported => "model.rangeNotSupported",
            Self::InvalidRange => "model.invalidRange",
            Self::StorageFull => "model.storageFull",
            Self::Write => "model.write",
            Self::FileInUse => "model.fileInUse",
            Self::QnnChecksum(name) => {
                args.insert("file".into(), Str(name.to_string()));
                "model.qnnChecksum"
            }
            Self::RemoteMismatch(name) => {
                args.insert("file".into(), Str(name.to_string()));
                "model.remoteMismatch"
            }
            Self::TooLarge(name) => {
                args.insert("file".into(), Str(name.to_string()));
                "model.tooLarge"
            }
            Self::Checksum(name) => {
                args.insert("file".into(), Str(name.to_string()));
                "model.checksum"
            }
            Self::ImportMismatch(name) => {
                args.insert("file".into(), Str(name.to_string()));
                "model.importMismatch"
            }
            Self::DeleteInUse(name) => {
                args.insert("model".into(), Str(model_key(name).into()));
                "model.deleteInUse"
            }
            Self::Delete(name) => {
                args.insert("model".into(), Str(model_key(name).into()));
                "model.delete"
            }
            Self::Incomplete { file, have, size } => {
                args.insert("file".into(), Str(file.to_string()));
                args.insert("have".into(), Int(*have as i64));
                args.insert("size".into(), Int(*size as i64));
                "model.incomplete"
            }
            Self::Local(err) => {
                use rummage_index::FsError;
                let (reason, path) = match err {
                    FsError::Placeholder(path) => ("model.cloudPlaceholder", path),
                    FsError::Unsupported { path, .. } => ("model.unsupportedLocation", path),
                    FsError::Inaccessible(path) => ("model.fileInaccessible", path),
                };
                args.insert("path".into(), Str(path.clone()));
                reason
            }
            Self::Read(path) => {
                args.insert("path".into(), Str(path.to_string_lossy().into_owned()));
                "model.read"
            }
            Self::UnknownImport { name, expected } => {
                args.insert("file".into(), Str(name.clone()));
                args.insert("expected".into(), Str(expected.join(", ")));
                "model.unknownImport"
            }
            Self::SaveVerification => "model.saveVerification",
            Self::Verification(names) => {
                args.insert(
                    "models".into(),
                    Str(names
                        .iter()
                        .map(|n| model_key(n))
                        .collect::<Vec<_>>()
                        .join(",")),
                );
                "model.verification"
            }
            Self::NotFound => "model.notFound",
            Self::Forbidden(status) => {
                args.insert("status".into(), Int((*status).into()));
                "model.forbidden"
            }
            Self::ProxyAuth => "model.proxyAuth",
            Self::RateLimited => "model.rateLimited",
            Self::Server(status) => {
                args.insert("status".into(), Int((*status).into()));
                "model.server"
            }
            Self::Http(status) => {
                args.insert("status".into(), Int((*status).into()));
                "model.http"
            }
            Self::Network { reason, code } => {
                if let Some(code) = code {
                    args.insert("code".into(), Int((*code).into()));
                }
                match reason {
                    NetworkError::ProxyAuth => "model.network.proxyAuth",
                    NetworkError::Tunnel => "model.network.tunnel",
                    NetworkError::ProxyConnect => "model.network.proxyConnect",
                    NetworkError::Timeout => "model.network.timeout",
                    NetworkError::Dns => "model.network.dns",
                    NetworkError::Refused => "model.network.refused",
                    NetworkError::Reset => "model.network.reset",
                    NetworkError::Closed => "model.network.closed",
                    NetworkError::Tls => "model.network.tls",
                    NetworkError::Redirect => "model.network.redirect",
                    NetworkError::Other => "model.network.other",
                }
            }
        };
        (reason, args)
    }
}

pub fn model_key(label: &str) -> &str {
    match label {
        "文字模型" => "text",
        "图片与音视频模型" => "media",
        "通用模型" => "general",
        "NPU 模型" => "npu",
        _ => label,
    }
}

/// 网络错误的原因，系统错误码在外层统一显示。
#[derive(Debug, PartialEq, thiserror::Error)]
pub enum NetworkError {
    #[error("代理服务器要求身份验证，请检查代理地址中的用户名和密码")]
    ProxyAuth,
    #[error("代理服务器未能连接到下载源，请检查代理软件的设置，或换一个下载源")]
    Tunnel,
    #[error("无法连接代理服务器，请检查代理地址和端口是否正确、代理软件是否已启动")]
    ProxyConnect,
    #[error("连接下载源超时，请检查网络，或换一个下载源、设置代理")]
    Timeout,
    #[error("无法解析下载源的域名，请检查网络，或换一个下载源、设置代理")]
    Dns,
    #[error("连接被拒绝，请检查下载源地址是否正确")]
    Refused,
    #[error("连接被重置，请检查网络，或换一个下载源、设置代理")]
    Reset,
    #[error("下载源未返回数据就关闭了连接，请重试")]
    Closed,
    #[error("TLS 握手失败，无法验证下载源的证书，请检查网络环境或代理设置")]
    Tls,
    #[error("下载源重定向次数过多，请换一个下载源")]
    Redirect,
    #[error("网络连接出错，请检查网络，或换一个下载源、设置代理")]
    Other,
}

/// 钉定在某个仓库提交上的模型文件
#[derive(Debug, Clone, Copy)]
pub struct Pinned {
    pub file: &'static ModelFile,
    pub repo: &'static str,
    pub commit: &'static str,
    /// 魔搭上同名仓库的提交
    pub ms_commit: &'static str,
}

impl Pinned {
    /// 电脑的 GGUF 模型（`space::REPO`）
    pub const fn gguf(file: &'static ModelFile) -> Self {
        Pinned {
            file,
            repo: space::REPO,
            commit: space::COMMIT,
            ms_commit: space::MODELSCOPE_COMMIT,
        }
    }

    /// LiteRT 的通用版与 NPU 版模型（`space::LITERT_REPO`）
    pub const fn litert(file: &'static ModelFile) -> Self {
        Pinned {
            file,
            repo: space::LITERT_REPO,
            commit: space::LITERT_COMMIT,
            ms_commit: space::LITERT_MODELSCOPE_COMMIT,
        }
    }

    /// LiteRT 数切片长度用的分词器（`space::TOKENIZER_REPO`）
    pub const TOKENIZER: Pinned = Pinned {
        file: &space::TOKENIZER,
        repo: space::TOKENIZER_REPO,
        commit: space::TOKENIZER_COMMIT,
        ms_commit: space::TOKENIZER_MODELSCOPE_COMMIT,
    };

    /// 钉定版本的文件页面
    pub fn page(&self, base: &str) -> String {
        format!(
            "{base}/{}/blob/{}/{}",
            self.repo, self.commit, self.file.name
        )
    }
}

/// 当前文件的进度
#[derive(Debug, Clone, PartialEq)]
pub struct Progress {
    pub phase: ModelTaskPhase,
    pub file: &'static str,
    /// 第几个文件（从 1 开始）与共几个
    pub index: u32,
    pub count: u32,
    pub done: u64,
    pub total: u64,
    /// 下载速度（字节每秒）
    pub speed: Option<u64>,
}

/// 安装进程默认的 ring 加密实现；已安装时什么也不做
pub fn install_crypto() {
    let _ = rustls::crypto::ring::default_provider().install_default();
}

/// 解析后的下载源，带基地址（不带末尾的 `/`）
#[derive(Debug, Clone, PartialEq)]
pub enum Hub {
    /// Hugging Face 或接口兼容的地址
    HuggingFace(String),
    ModelScope(String),
}

impl Hub {
    fn file_url(&self, f: &Pinned) -> String {
        match self {
            Hub::HuggingFace(base) => {
                format!("{base}/{}/resolve/{}/{}", f.repo, f.commit, f.file.name)
            }
            Hub::ModelScope(base) => format!(
                "{base}/models/{}/resolve/{}/{}",
                f.repo, f.ms_commit, f.file.name
            ),
        }
    }

    fn list_url(&self, f: &Pinned) -> String {
        match self {
            Hub::HuggingFace(base) => format!("{base}/api/models/{}/tree/{}", f.repo, f.commit),
            Hub::ModelScope(base) => format!(
                "{base}/api/v1/models/{}/repo/files?Revision={}&Recursive=true",
                f.repo, f.ms_commit
            ),
        }
    }
}

/// 自定义地址可以带路径前缀，但必须是 http 或 https，不能带查询参数
pub fn hub(source: &ModelSource) -> Result<Hub, String> {
    let url = match source {
        ModelSource::Official => return Ok(Hub::HuggingFace(OFFICIAL.into())),
        ModelSource::ModelScope => return Ok(Hub::ModelScope(MODELSCOPE.into())),
        ModelSource::Custom { url } => url.trim().trim_end_matches('/'),
    };
    const HINT: &str = "例如 https://hf-mirror.com";
    if url.is_empty() {
        return Err(format!("请填写下载源地址，{HINT}。"));
    }
    let parsed = Url::parse(url).map_err(|_| format!("下载源地址格式不正确，{HINT}。"))?;
    if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() {
        return Err(format!("下载源地址需以 http:// 或 https:// 开头，{HINT}。"));
    }
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err(format!("下载源地址不能带查询参数，{HINT}。"));
    }
    Ok(Hub::HuggingFace(url.to_string()))
}

/// 节流后交给回调的进度
struct Reporter<'a> {
    cb: &'a mut dyn FnMut(&Progress),
    p: Progress,
    last: Instant,
    /// 计算速度的起点：时刻与当时已处理的字节数
    since: (Instant, u64),
}

impl<'a> Reporter<'a> {
    fn new(cb: &'a mut dyn FnMut(&Progress), count: usize) -> Self {
        let now = Instant::now();
        Reporter {
            cb,
            p: Progress {
                phase: ModelTaskPhase::Preparing,
                file: "",
                index: 0,
                count: count as u32,
                done: 0,
                total: 0,
                speed: None,
            },
            last: now,
            since: (now, 0),
        }
    }

    /// 进入新的一步，立即回调；`index` 从 0 开始
    fn start(&mut self, phase: ModelTaskPhase, file: &ModelFile, index: usize, done: u64) {
        let now = Instant::now();
        self.p = Progress {
            phase,
            file: file.name,
            index: index as u32 + 1,
            count: self.p.count,
            done,
            total: file.size,
            speed: None,
        };
        self.since = (now, done);
        self.last = now;
        (self.cb)(&self.p);
    }

    fn advance(&mut self, done: u64) {
        self.p.done = done;
        let now = Instant::now();
        if now.duration_since(self.last) < REPORT_EVERY {
            return;
        }
        self.last = now;
        if self.p.phase == ModelTaskPhase::Downloading {
            let secs = now.duration_since(self.since.0).as_secs_f64();
            self.p.speed = Some(((done - self.since.1) as f64 / secs.max(0.001)) as u64);
        }
        (self.cb)(&self.p);
    }
}
