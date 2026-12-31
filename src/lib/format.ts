import { getLanguage, t } from '../i18n'
import type { FileInfo, OpenAt, SearchHit, SemanticUnavailable } from '../types'
import { formatFailureReason } from './errors'
import { isContentKind } from './kinds'
import { type Embed, parseLocator } from './locator'

/** 有内容索引的文件种类及名称，按图片、文档、音频、视频的顺序；其他文件只按文件名索引 */
export const KIND_LABELS: Record<string, string> = {
  get image() { return t('folders.image') },
  get document() { return t('folders.document') },
  get audio() { return t('folders.audio') },
  get video() { return t('folders.video') },
}

export function kindLabel(kind: string) {
  return isContentKind(kind) ? KIND_LABELS[kind] : t('data.other')
}

/** 能“找相似的”：只按文件名索引的文件没有内容向量 */
export function canFindSimilar(hit: SearchHit) {
  return isContentKind(hit.kind)
}

/** 按路径本身的写法拼回：Windows 路径用反斜杠，Android 路径用斜杠并保留开头的“/” */
function joinPath(path: string, parts: string[]) {
  if (path.includes('\\')) return parts.join('\\')
  return `${path.startsWith('/') ? '/' : ''}${parts.join('/')}`
}

/** 路径的最后一段，用作文件夹名 */
export const folderName = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path

/** 所在文件夹的缩写：保留开头（盘符或第一段）和最后两级，中间用“…”代替 */
export function abbreviateDir(path: string) {
  const parts = path.split(/[\\/]/).filter(Boolean)
  const dirs = parts.slice(0, -1)
  if (dirs.length <= 3) return joinPath(path, dirs)
  return joinPath(path, [dirs[0], '…', ...dirs.slice(-2)])
}

/** 过长的文件夹路径：保留开头（盘符或第一段）和尽量多的末尾几级，中间用“…”代替 */
export function abbreviatePath(path: string, max = 60) {
  if (path.length <= max) return path
  const parts = path.split(/[\\/]/).filter(Boolean)
  const tail: string[] = []
  for (let i = parts.length - 1; i > 0; i--) {
    if (tail.length && joinPath(path, [parts[0], '…', parts[i], ...tail]).length > max) break
    tail.unshift(parts[i])
  }
  return joinPath(path, [parts[0], '…', ...tail])
}

/** 过长的文件名：保留开头和末尾约三分之一（含扩展名），中间用“…”代替 */
export function abbreviateName(name: string, max = 40) {
  const chars = Array.from(name)
  if (chars.length <= max) return name
  const tail = Math.floor((max - 1) / 3)
  return `${chars.slice(0, max - 1 - tail).join('')}…${chars.slice(-tail).join('')}`
}

/** 补零到两位，如 5 → 05 */
export function pad2(n: number) {
  return String(n).padStart(2, '0')
}

/** 音视频中的时刻，如 03:12、1:02:05 */
export function formatClock(ms: number) {
  const s = Math.floor(ms / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h ? `${h}:${pad2(m)}:${pad2(s % 60)}` : `${pad2(m)}:${pad2(s % 60)}`
}

/** “第 3 页”“第 3–4 页”这样的范围；没有起点时为空 */
function span(start: number | undefined, end: number | undefined, kind: 'page' | 'slide' | 'line') {
  if (!start) return ''
  return end && end !== start
    ? t('format.span', { start, end, unit: t(`format.${kind}s`) })
    : t('format.single', { start, unit: t(`format.${kind}`) })
}

/** 文档内嵌媒体的位置：“第 5 页中的图片”“第 2 张幻灯片中的视频”“工作表“销售”中的图片”，Word 等没有页码的为“文档中的图片” */
function embedText(e: Embed) {
  const what = ['image', 'audio', 'video'].includes(e.kind) ? t(`format.embed.${e.kind}`) : t('format.content')
  if (e.page) return t('format.pageEmbed', { page: e.page, what })
  if (e.slide) return t('format.slideEmbed', { slide: e.slide, what })
  if (e.sheet) return t('format.sheetEmbed', { sheet: e.sheet, what })
  return t('format.documentEmbed', { what })
}

/** 命中位置：文档内嵌媒体的位置（及时间段），音频段、视频的时间段（如 03:12–03:22），文本片段的页码或幻灯片、标题与行号；没有时为空 */
export function locatorText(locatorJson: string) {
  const loc = parseLocator(locatorJson)
  const time = loc.start_ms !== undefined && loc.end_ms !== undefined ? `${formatClock(loc.start_ms)}–${formatClock(loc.end_ms)}` : ''
  if (loc.embed) return [embedText(loc.embed), time].filter(Boolean).join(' ')
  if (time) return time
  const where = span(loc.page_start, loc.page_end, 'page') || span(loc.slide_start, loc.slide_end, 'slide')
  return [where, loc.heading, span(loc.line_start, loc.line_end, 'line')].filter(Boolean).join(' · ')
}

/** “打开”按钮在默认程序能跳到命中位置时的文案 */
export function openAtText(at: OpenAt) {
  if (at.ms !== undefined) return t('format.openTime', { time: formatClock(at.ms) })
  return t('format.openPage', { page: at.page })
}

/**
 * 把正文按查询中的词切开，标出要高亮的部分（不分大小写）。查询按空白分词；只有一个字的词在查询不止一个词时不高亮，
 * 免得满屏都是。没有可高亮的词时整段原样返回
 */
export function highlight(text: string, query: string) {
  const words = query.trim().split(/\s+/).filter(Boolean)
  const terms = words.filter((w) => words.length === 1 || [...w].length > 1).sort((a, b) => b.length - a.length)
  if (!terms.length) return [{ text, hit: false }]
  const re = new RegExp(`(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')
  // 带捕获组的 split：奇数位是匹配到的词
  return text
    .split(re)
    .map((part, i) => ({ text: part, hit: i % 2 === 1 }))
    .filter((p) => p.text)
}

/** 匹配方式 */
export function matchText(hit: SearchHit) {
  const parts = []
  if (hit.cosine !== null) parts.push(t('format.semantic'))
  if (hit.nameHit) parts.push(t('format.nameHit'))
  if (hit.textSegments.length) parts.push(t('format.textHit'))
  return parts.join(' · ')
}

/**
 * 匹配度，由核心按校准分数换算（`rummage-core` 的 `server/search.rs`）；
 * 没有校准分数（只有关键词命中、还没有校准）时为空
 */
export function matchPercent(hit: SearchHit) {
  return hit.matchPct === null ? null : `${hit.matchPct}%`
}

/** 折叠区的标题，如“匹配度较低的结果（12）” */
export function lowRelevanceText(count: number) {
  return t('format.low', { count })
}

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = bytes / 1024
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`
}

/** 剩余时间，如“不到 1 分钟”“约 5 分钟”“约 2 小时 5 分钟”“约 1 天 3 小时”；先取整到分钟再分档 */
export function formatDuration(sec: number) {
  if (sec < 60) return t('format.short')
  const min = Math.round(sec / 60)
  if (min < 60) return t('format.aboutMinutes', { count: min })
  if (min < 24 * 60) {
    const m = min % 60
    return t('format.aboutHours', { count: Math.floor(min / 60), extra: m ? t('format.extraMinutes', { count: m }) : '' })
  }
  const h = Math.floor(min / 60) % 24
  return t('format.aboutDays', { count: Math.floor(min / 1440), extra: h ? t('format.extraHours', { count: h }) : '' })
}

/** 本地时间，形如 2026-10-13 09:05 */
export function formatTime(ms: number) {
  if (getLanguage() !== 'zh-CN') return new Intl.DateTimeFormat(getLanguage(), { dateStyle: 'medium', timeStyle: 'short' }).format(ms)
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/**
 * 详情栏中的索引状态。没有作业的文件（`rummage-index` 的 `scan` 只为开启了内容识别的图片、文档、音频、视频建作业）：
 * 仅在云端、超过上限，或类型不支持、未开启内容识别时从未识别过内容，只能按文件名搜索；
 * 已识别过的文件变成这些情况时作业保留（`scan/write.rs`），不会走到这里，有片段时仍按已建的索引说明
 */
export function indexStateText(info: FileInfo) {
  const job = info.job
  if (!job) {
    if (info.segments > 0) return t('format.indexed')
    if (info.status === 'cloud') return t('format.cloud')
    if (info.status === 'too_large') return info.kind === 'audio' || info.kind === 'video' ? t('format.tooLong') : t('format.tooLarge')
    if (isContentKind(info.kind)) return t('format.disabled', { kind: kindLabel(info.kind) })
    return t('format.unsupported')
  }
  if (job.stage === 'stored') return t('format.indexed')
  const reason = formatFailureReason(job.reasonCode, job.reasonArgs, job.lastError)
  if (job.stage === 'failed') return t('format.failed', { error: reason || t('format.unknown') })
  if (job.stage === 'pending') return reason ? t('format.retry', { error: reason }) : t('format.pending')
  return t('format.indexing')
}

/** 语义检索不可用时的说明，文字搜索仍可返回文件名和正文命中 */
export function unavailableText(reason: SemanticUnavailable | null, mode: 'text' | 'image' | 'similar') {
  const what = mode === 'image' ? t('search.image') : mode === 'similar' ? t('results.similar') : null
  if (reason === 'paused') {
    return what
      ? t('search.paused', { feature: what })
      : t('search.pausedText')
  }
  if (reason === 'no_model') {
    return what
      ? t('search.needText', { feature: what })
      : t('search.missingText')
  }
  if (what && reason === 'images_off') return t('search.imagesOff', { feature: what })
  if (what && reason === 'no_mmproj') return t('search.needMedia', { feature: what })
  if (reason === 'query_too_long') return what ? t('search.long') : t('search.longText')
  return what ? t('search.unavailable', { feature: what }) : t('search.unavailableText')
}

// 西文句末标点后需要有空白，避免把文件名、路径和版本号内的点当作分句。
export function hasMultipleSentences(msg: string) {
  return /[。！？](?=.)|[.!?]\s+\S|\n/.test(msg)
}

export function trimPeriod(msg: string) {
  return /[。.]$/.test(msg) && !msg.endsWith('...') && !hasMultipleSentences(msg) ? msg.slice(0, -1) : msg
}
