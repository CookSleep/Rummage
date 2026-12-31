//! 搜索、搜索历史、片段预览与文件详情。
//! - 命令把请求转给核心进程，拆开回复后返回；错误为核心的 `ApiError`（`code` 与中文 `message`）。
//! - 以图搜图只接受 `image_query` 发出的令牌，前端提交不了路径；“找相似的”只接受索引中的文件与片段 ID。
//!   以图搜图与图片的“找相似的”可附文字描述（`text`），由核心与图片合成一条查询。
//! - 筛选条（种类、文件夹范围、修改时间范围）原样转给核心，在粗排之前生效；文件夹筛选的保存与选择见 `folder_filter`。
//! - 搜索历史存在核心，前端只在用户确认了一次文字搜索时记录，以图搜图不记录。
use rummage_proto::{
    ApiError, FileInfo, FolderScope, IndexStatus, Reply, Request, SearchHit, SegmentPreview,
    SemanticUnavailable, SimilarTo,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime};

use crate::core::{self, error, file_info, unexpected};
use crate::image_query::ImageTokens;

/// 对应前端 `src/types.ts` 的 `SearchResults`
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Results {
    hits: Vec<SearchHit>,
    took_ms: u64,
    partial: bool,
    semantic_unavailable: bool,
    unavailable: Option<SemanticUnavailable>,
}

/// 搜索页的筛选条件，对应前端 `src/types.ts` 的 `SearchFilter`；为空的列表表示不限
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchFilter {
    kinds: Vec<String>,
    /// 各项的并集
    folders: Vec<FolderScope>,
    /// 修改时间的起止（Unix 毫秒，含两端）
    since: Option<i64>,
    until: Option<i64>,
}

#[tauri::command]
pub async fn search<R: Runtime>(
    app: AppHandle<R>,
    text: Option<String>,
    image_token: Option<u64>,
    similar: Option<SimilarTo>,
    filter: Option<SearchFilter>,
) -> Result<Results, ApiError> {
    let image_path = match image_token {
        Some(token) => {
            let path = app.state::<ImageTokens>().path(token).ok_or_else(|| {
                error(
                    ApiError::BAD_REQUEST,
                    crate::i18n::t(
                        "这张图片已失效，请重新选择。",
                        "This image is no longer available. Select it again.",
                        "Изображение больше недоступно. Выберите его ещё раз.",
                    ),
                )
                .with_reason("search.imageExpired")
            })?;
            Some(path.to_string_lossy().into_owned())
        }
        None => None,
    };
    let filter = filter.unwrap_or_default();
    let body = Request::Search {
        text,
        image_path,
        similar,
        kinds: filter.kinds,
        folders: filter.folders,
        since: filter.since,
        until: filter.until,
        limit: None,
        snippets: false,
        supersede: true,
    };
    match core::request(&app, body).await? {
        Reply::Results {
            hits,
            took_ms,
            partial,
            semantic_unavailable,
            unavailable,
        } => Ok(Results {
            hits,
            took_ms,
            partial,
            semantic_unavailable,
            unavailable,
        }),
        other => Err(unexpected(&other)),
    }
}

#[tauri::command]
pub async fn index_status<R: Runtime>(app: AppHandle<R>) -> Result<IndexStatus, ApiError> {
    match core::request(&app, Request::IndexStatus).await? {
        Reply::Index(status) => Ok(status),
        other => Err(unexpected(&other)),
    }
}

/// 最近的文字搜索，新的在前；设置中关闭了保存搜索历史时为空
#[tauri::command]
pub async fn get_history<R: Runtime>(app: AppHandle<R>) -> Result<Vec<String>, ApiError> {
    match core::request(&app, Request::GetHistory).await? {
        Reply::History { queries } => Ok(queries),
        other => Err(unexpected(&other)),
    }
}

#[tauri::command]
pub async fn add_history<R: Runtime>(app: AppHandle<R>, query: String) -> Result<(), ApiError> {
    core::done(&app, Request::AddHistory { query }).await
}

#[tauri::command]
pub async fn remove_history<R: Runtime>(app: AppHandle<R>, query: String) -> Result<(), ApiError> {
    core::done(&app, Request::RemoveHistory { query }).await
}

#[tauri::command]
pub async fn clear_history<R: Runtime>(app: AppHandle<R>) -> Result<(), ApiError> {
    core::done(&app, Request::ClearHistory).await
}

/// 文档预览的片段正文与前后文；片段已不存在时为空
#[tauri::command]
pub async fn segment_text<R: Runtime>(
    app: AppHandle<R>,
    segment_id: i64,
) -> Result<Option<SegmentPreview>, ApiError> {
    match core::request(&app, Request::SegmentText { segment_id }).await? {
        Reply::Segment { segment } => Ok(segment),
        other => Err(unexpected(&other)),
    }
}

/// 详情栏的文件信息与索引情况
#[tauri::command]
pub async fn file_details<R: Runtime>(
    app: AppHandle<R>,
    file_id: i64,
) -> Result<FileInfo, ApiError> {
    file_info(&app, file_id).await
}
