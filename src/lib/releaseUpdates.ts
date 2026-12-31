import { t, type Language } from '../i18n'

// 版本信息：解析、合并与缓存 GitHub Releases API 的版本列表

/**
 * 仓库只在这里和 src-tauri/src/releases.rs 的 `RELEASE_REPO`（读取版本列表的地址）定义，两处保持一致；
 * tauri.conf.json 中 updater 插件的更新地址也要一起改
 */
const RELEASE_REPO = 'CookSleep/Rummage'
export const REPO_URL = `https://github.com/${RELEASE_REPO}`
export const RELEASES_PAGE_URL = `${REPO_URL}/releases`
export const ISSUES_URL = `${REPO_URL}/issues`
export const LICENSE_URL = `${REPO_URL}/blob/main/LICENSE`
// 与 src-tauri/src/releases.rs 的 `PER_PAGE` 保持一致
export const RELEASES_PER_PAGE = 10
// GitHub API 未登录每小时限 60 次，一小时内复用本地缓存
export const RELEASE_CACHE_TTL_MS = 60 * 60 * 1000
// 手动检查更新时，一分钟内仍复用缓存，避免连续点击重复请求
export const MANUAL_CHECK_MIN_INTERVAL_MS = 60 * 1000

export interface ReleaseInfo {
  tag: string
  /** 去掉前缀 v 的版本号 */
  version: string
  body: string
  publishedAt: string
  url: string
}

export interface ReleaseCache {
  fetchedAt: number
  /** 已加载的页数，下一页为 pages + 1 */
  pages: number
  hasMore: boolean
  releases: ReleaseInfo[]
}

/** 按数字逐段比较版本号，忽略前缀 v 和预发布后缀 */
export function compareVersions(a: string, b: string) {
  const toParts = (v: string) => v.trim().replace(/^v/i, '').split(/[-+]/)[0].split('.').map((part) => Number.parseInt(part, 10) || 0)
  const aParts = toParts(a)
  const bParts = toParts(b)
  const length = Math.max(aParts.length, bParts.length)
  for (let i = 0; i < length; i += 1) {
    const diff = (aParts[i] ?? 0) - (bParts[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

function normalizeRelease(raw: unknown): ReleaseInfo | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  if (record.draft === true || record.prerelease === true) return null
  const tag = typeof record.tag_name === 'string' ? record.tag_name.trim() : ''
  if (!tag) return null
  return {
    tag,
    version: tag.replace(/^v/i, ''),
    body: typeof record.body === 'string' ? record.body : '',
    publishedAt: typeof record.published_at === 'string' ? record.published_at : '',
    url: typeof record.html_url === 'string' && record.html_url.startsWith('https://') ? record.html_url : `${RELEASES_PAGE_URL}/tag/${encodeURIComponent(tag)}`,
  }
}

/** 去掉正文开头与版本号对应的标题（如“## v0.1.0（2026-10-08）”），版本卡顶部已显示版本号与日期 */
export function stripReleaseHeading(body: string, version: string) {
  const lines = body.split(/\r?\n/)
  const idx = lines.findIndex((line) => line.trim())
  const heading = lines[idx]?.match(/^\s*#{1,6}\s+(.*)$/)
  if (!heading) return body
  // 按完整的数字段比较，避免 0.7.1 误匹配 0.7.17
  if (!heading[1].match(/\d+(?:\.\d+)*/g)?.includes(version)) return body
  return lines.slice(idx + 1).join('\n').replace(/^(\s*\n)+/, '')
}

/** 同一版本的两段发布说明以分隔线隔开。历史单语正文中的分隔线原样保留。 */
export function extractReleaseNotes(body: string, version: string, language: Language) {
  const parts = body.split(/^\s*---\s*$/m)
  if (parts.length === 2) {
    const notes = parts.map((part) => stripReleaseHeading(part.trim(), version))
    if (notes.every((note, i) => note !== parts[i].trim()) || (/\p{Script=Han}/u.test(notes[0]) && !/\p{Script=Han}/u.test(notes[1]) && notes[1])) {
      return notes[language === 'zh-CN' ? 0 : 1].trim()
    }
  }
  return stripReleaseHeading(body, version)
}

export interface ReleaseLine {
  type: 'heading' | 'item' | 'text'
  text: string
  /** 缩进的子条目 */
  nested?: boolean
}

/**
 * 把更新说明拆成标题、列表项与普通段落，按 RELEASE.md 的格式显示：
 * `### 分类`、`- 条目`、缩进的 `  - 子条目`。其他 Markdown 记号原样显示为文字
 */
export function parseReleaseBody(body: string): ReleaseLine[] {
  return body.split(/\r?\n/).flatMap((line): ReleaseLine[] => {
    if (!line.trim()) return []
    const heading = line.match(/^\s*#{1,6}\s+(.*)$/)
    if (heading) return [{ type: 'heading', text: heading[1].trim() }]
    const item = line.match(/^(\s*)[-*+]\s+(.*)$/)
    if (item) return [{ type: 'item', text: item[2].trim(), nested: item[1].length >= 2 }]
    return [{ type: 'text', text: line.trim() }]
  })
}

/** 解析 Releases API 的一页；rawCount 用于判断是否还有下一页（草稿和预发布会被过滤掉） */
export function parseReleasePage(data: unknown) {
  if (!Array.isArray(data)) throw new Error(t('errors.invalidRelease'))
  return {
    rawCount: data.length,
    releases: data.map(normalizeRelease).filter((item): item is ReleaseInfo => item !== null),
  }
}

/** 把新加载的一页合并进缓存；page 为 1 时视为重新获取，丢弃旧列表 */
export function mergeReleasePage(cache: ReleaseCache | null, page: number, result: ReturnType<typeof parseReleasePage>, now: number): ReleaseCache {
  const base = page === 1 || !cache ? [] : cache.releases
  const seen = new Set(base.map((item) => item.tag))
  return {
    fetchedAt: page === 1 || !cache ? now : cache.fetchedAt,
    pages: page,
    hasMore: result.rawCount >= RELEASES_PER_PAGE,
    releases: [...base, ...result.releases.filter((item) => !seen.has(item.tag))],
  }
}

/** 从本地存储恢复缓存，格式不对时视为没有缓存 */
export function parseReleaseCache(raw: string | null): ReleaseCache | null {
  if (!raw) return null
  try {
    const data = JSON.parse(raw) as Partial<ReleaseCache>
    if (typeof data.fetchedAt !== 'number' || typeof data.pages !== 'number' || !Array.isArray(data.releases)) return null
    const releases = parseReleasePage(data.releases.map((item: Partial<ReleaseInfo>) => ({
      tag_name: item?.tag,
      body: item?.body,
      published_at: item?.publishedAt,
      html_url: item?.url,
    }))).releases
    return { fetchedAt: data.fetchedAt, pages: data.pages, hasMore: data.hasMore === true, releases }
  } catch {
    return null
  }
}

export function isReleaseCacheFresh(cache: ReleaseCache | null, now: number, ttl = RELEASE_CACHE_TTL_MS): cache is ReleaseCache {
  // 时间戳在未来（系统时间被调回）时同样视为过期
  return Boolean(cache && cache.pages > 0 && now >= cache.fetchedAt && now - cache.fetchedAt < ttl)
}

/** 最新版本高于当前版本，且高于已忽略的版本时才提示 */
export function shouldShowUpdate(latest: ReleaseInfo | undefined, currentVersion: string, ignoredVersion: string) {
  if (!latest || compareVersions(latest.version, currentVersion) <= 0) return false
  return !ignoredVersion || compareVersions(latest.version, ignoredVersion) > 0
}
