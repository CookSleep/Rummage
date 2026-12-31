import { t } from '../i18n'
import type { FolderFilterEntry, FolderScope, SearchFilter } from '../types'
import { kindLabel } from './format'

// 搜索页的筛选条，条件在本次运行内保持

/** 类型多选菜单的选项，键为文件种类；`other` 是只按文件名索引的文件 */
export const KIND_OPTIONS = ['document', 'image', 'audio', 'video', 'other'].map((kind) => ({ kind, get label() { return kindLabel(kind) } }))

/** 按修改时间筛选；天数为空表示不限，0 表示今天 */
export const TIME_OPTIONS = [
  { value: 'any', get label() { return t('filter.any') }, days: null },
  { value: 'today', get label() { return t('filter.today') }, days: 0 },
  { value: 'week', get label() { return t('filter.week') }, days: 7 },
  { value: 'month', get label() { return t('filter.month') }, days: 30 },
  { value: 'year', get label() { return t('filter.year') }, days: 365 },
  { value: 'custom', get label() { return t('common.custom') }, days: null },
] as const

export type TimeRange = (typeof TIME_OPTIONS)[number]['value']

export interface Filters {
  kinds: string[]
  /** 实际生效的搜索范围；为空表示全部文件夹 */
  folders: FolderScope[]
  time: TimeRange
  /** 自定义的起止日期（本地时区的 `YYYY-MM-DD`，都含当天），空字符串表示这一端不限；`time` 为 `custom` 时生效 */
  from: string
  to: string
}

export const DEFAULT_FILTERS: Filters = {
  kinds: KIND_OPTIONS.map((o) => o.kind),
  folders: [],
  time: 'any',
  from: '',
  to: '',
}

/**
 * 保存的文件夹筛选换成搜索范围：子文件夹用来缩小所在根目录的范围。勾选的根目录中有勾选的子文件夹时只搜这些子文件夹，
 * 否则搜整个根目录；未勾选的根目录连同其下的子文件夹都不参与
 */
export function folderScope(entries: FolderFilterEntry[]): FolderScope[] {
  return entries
    .filter((e) => !e.rel && e.checked)
    .flatMap((root) => {
      const subs = entries.filter((e) => e.rootId === root.rootId && e.rel && e.checked)
      return (subs.length ? subs : [root]).map((e) => ({ rootId: e.rootId, rel: e.rel }))
    })
}

const DAY_MS = 86_400_000

/** `YYYY-MM-DD` 在本地时区当天 0 点的 Date；格式不对时为 null */
function localDay(s: string, offset = 0) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + offset) : null
}

/** 自定义范围的起点晚于终点 */
export const isReversed = (from: string, to: string) => !!from && !!to && from > to

/** 触发器上的自定义范围，如“2025-03-01 – 2025-06-30”“2025-03-01 以后”；都没填时为空 */
export function customLabel(from: string, to: string) {
  if (from && to) return `${from} – ${to}`
  if (from) return t('filter.from', { date: from })
  if (to) return t('filter.to', { date: to })
  return ''
}

/**
 * 换成搜索请求的筛选条件；“今天”从本地时间的零点算起，其余从现在往前推。
 * 自定义范围按本地时区含当天：起点为当天 0 点，终点为次日 0 点前 1 毫秒，与命令行的 `--since`、`--until` 相同
 */
export function toSearchFilter(f: Filters, now = new Date()): SearchFilter {
  const kinds = f.kinds.length === KIND_OPTIONS.length ? [] : f.kinds
  if (f.time === 'custom') {
    const next = localDay(f.to, 1)
    return { kinds, folders: f.folders, since: localDay(f.from)?.getTime() ?? null, until: next ? next.getTime() - 1 : null }
  }
  const days = TIME_OPTIONS.find((o) => o.value === f.time)?.days ?? null
  const since = days === null ? null : days === 0 ? new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() : now.getTime() - days * DAY_MS
  return { kinds, folders: f.folders, since, until: null }
}
