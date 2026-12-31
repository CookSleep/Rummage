// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import '../test/setup'
import { detectBrowserLanguage, getLanguage, resolveLanguage, setLanguageMode, syncAutoLanguage, t } from '../i18n'
import { loadCachedAppearance } from '../lib/appearance'
import { errorMessage, formatDeviceReason, formatFailureReason, formatIndexError, formatModelTaskMessage } from '../lib/errors'
import { KIND_OPTIONS, TIME_OPTIONS } from '../lib/filter'
import { formatDuration, formatTime, trimPeriod } from '../lib/format'
import { VIDEO_PRESETS } from '../lib/kinds'
import { rebuildCounts } from '../lib/rebuild'
import { extractReleaseNotes } from '../lib/releaseUpdates'
import zhCN from './zh-CN/translation.json'
import en from './en/translation.json'
import ru from './ru/translation.json'

function flatten(tree: Record<string, unknown>, prefix = ''): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]): [string, string][] => {
    if (typeof value === 'string') return [[prefix + key, value]]
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error(prefix + key)
    return flatten(value as Record<string, unknown>, prefix + key + '.')
  })
}

const zh = new Map(flatten(zhCN))
const english = new Map(flatten(en))
const russian = new Map(flatten(ru))
const base = (key: string) => key.replace(/_(zero|one|two|few|many|other)$/, '')

describe('多语言词典', () => {
  it('基础键相同，英文和俄语的复数词条包含各自所需的全部形式', () => {
    const plurals = new Set([...english.keys()].filter((key) => key !== base(key)).map(base))
    for (const [language, dict] of [['en', english], ['ru', russian]] as const) {
      const forms = new Intl.PluralRules(language).resolvedOptions().pluralCategories
      const keys = [...zh.keys()].flatMap((key) => plurals.has(key) ? forms.map((form) => `${key}_${form}`) : [key])
      expect(new Set(dict.keys()), language).toEqual(new Set(keys))
    }
  })

  it('插值变量一致，英文和俄语不含中文或全角标点', () => {
    const variables = (text: string) => (text.match(/\{\{[^}]+\}\}/g) ?? []).sort()
    for (const [key, value] of [...english, ...russian]) {
      expect(variables(value), key).toEqual(variables(zh.get(base(key))!))
      expect(value, key).not.toMatch(/[\p{Script=Han}\u3000-\u303f\uff00-\uffef]/u)
    }
  })

  it('所有结构化错误都能直接解析到俄语词条', () => {
    for (const key of zh.keys()) {
      if (!key.startsWith('errors.')) continue
      const details = t(key, { lng: 'ru', count: 2, returnDetails: true })
      expect(details.usedLng, key).toBe('ru')
      expect(details.res, key).toMatch(/\p{Script=Cyrillic}/u)
    }
  })

  it('没有空文案或会截断 Trans 内容的 HTML 空元素', () => {
    for (const [key, value] of [...zh, ...english, ...russian]) {
      expect(value.trim(), key).not.toBe('')
      expect(value, key).not.toMatch(/<\/?(area|base|col|embed|hr|img|input|link|meta|param|source|track|wbr)\b/i)
    }
  })
})

describe('语言与外观', () => {
  it('按候选顺序匹配中英俄三种语言，其他语言回退英文', () => {
    expect(detectBrowserLanguage(['fr', ' ZH-hant', 'en'])).toBe('zh-CN')
    expect(detectBrowserLanguage(['en-GB', 'zh'])).toBe('en')
    expect(detectBrowserLanguage(['ru'])).toBe('ru')
    expect(detectBrowserLanguage(['fr', 'ru-RU', 'en'])).toBe('ru')
    expect(detectBrowserLanguage([], ' RU-kz ')).toBe('ru')
    expect(detectBrowserLanguage([], 'zh-TW')).toBe('zh-CN')
    expect(detectBrowserLanguage(['fr', 'de'])).toBe('en')
    expect(resolveLanguage('zh-CN')).toBe('zh-CN')
    setLanguageMode('auto')
    syncAutoLanguage()
    expect(getLanguage()).toBe(detectBrowserLanguage())
    expect(document.documentElement.lang).toBe(getLanguage())
  })

  it('旧缓存和损坏的语言字段均保留字体', () => {
    for (const language of [undefined, 'fr', 42, 'en', 'ru']) {
      localStorage.setItem('rummage.appearance', JSON.stringify({ language, uiFont: 'custom', uiFontName: 'Example' }))
      expect(loadCachedAppearance()).toMatchObject({ language: language === 'en' || language === 'ru' ? language : 'auto', uiFont: 'custom', uiFontName: 'Example' })
    }
    localStorage.clear()
  })

  it('已取得的选项、数字与标点跟随语言', () => {
    const image = KIND_OPTIONS[1]
    expect(image.label).toBe('图片')
    setLanguageMode('en')
    expect(image.label).toBe('Images')
    expect(TIME_OPTIONS[1].label).toBe('Today')
    expect(VIDEO_PRESETS[0].title).toBe('Objects')
    expect(formatDuration(60)).toBe('About 1 minute')
    expect(formatDuration(120)).toBe('About 2 minutes')
    expect(trimPeriod('Saved D:\\v1.2\\a.jpg.')).toBe('Saved D:\\v1.2\\a.jpg')
    expect(trimPeriod('File missing. Try again.')).toBe('File missing. Try again.')
  })

  it('俄语数量按个位、十几和小数变化，日期使用俄语格式', () => {
    setLanguageMode('ru')
    expect(getLanguage()).toBe('ru')
    for (const count of [1, 21, 101]) expect(t('folders.files', { count })).toBe(`${count} файл`)
    for (const count of [2, 3, 4, 22]) expect(t('folders.files', { count })).toBe(`${count} файла`)
    for (const count of [0, 5, 10, 11, 12, 14, 20, 111]) expect(t('folders.files', { count })).toBe(`${count} файлов`)
    expect(t('format.hours', { count: 1.5 })).toBe('1.5 часа')
    expect(formatDuration(2 * 3600 + 21 * 60)).toBe('примерно 2 часа 21 минута')
    expect(rebuildCounts({ image: 10021, document: 2 })).toBe('10\u00a0021 изображение, 2 документа')
    expect(formatFailureReason('partialMediaFailure', { count: 3 }, '')).toContain('3 встроенных медиафайла')
    const date = new Date(2026, 9, 13, 9, 5)
    expect(formatTime(date.getTime())).toBe(new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeStyle: 'short' }).format(date))
  })

  it('双语发布说明选择对应正文，单语说明保留原文与分隔线', () => {
    const body = '## v1.2.3（2026-01-01）\r\n\r\n### 新增\r\n- 中文。\r\n\r\n---\r\n\r\n## v1.2.3 (2026-01-01)\r\n### Added\r\n- English.'
    expect(extractReleaseNotes(body, '1.2.3', 'zh-CN')).toBe('### 新增\n- 中文。')
    expect(extractReleaseNotes(body, '1.2.3', 'en')).toBe('### Added\n- English.')
    expect(extractReleaseNotes(body, '1.2.3', 'ru')).toBe('### Added\n- English.')
    expect(extractReleaseNotes('## v1.2.3\n说明', '1.2.3', 'en')).toBe('说明')
    expect(extractReleaseNotes('Old\n---\nNotes', '1.0', 'zh-CN')).toBe('Old\n---\nNotes')
  })

  it('结构化原因优先，未知原因按错误码、消息与调用处提示回退', () => {
    setLanguageMode('en')
    const err = { code: 'protocol_mismatch', message: '旧版本', reason: 'folder.exists', args: { path: 'D:\\a.jpg' } }
    expect(errorMessage(err, 'fallback')).toContain('“D:\\a.jpg”')
    expect(errorMessage({ ...err, reason: 'unknown' }, '')).toContain('protocol versions')
    expect(errorMessage({ code: 'bad_request', message: 'original' }, 'fallback')).toBe('original')
    expect(errorMessage(null, 'fallback')).toBe('fallback')
    expect(formatFailureReason('blacklisted', { count: 1 }, '')).toContain('1 failed attempt.')
    expect(formatFailureReason('blacklisted', { count: 3 }, '')).toContain('3 failed attempts.')
    expect(errorMessage({ reason: 'device.retestAll', args: { unblocked: true }, message: 'fallback' }, '')).toContain('Unblocked. ')
    expect(errorMessage({ reason: 'param.rebuildFailed', message: 'fallback' }, '')).toContain('reindexing')
    expect(formatFailureReason('partialMediaFailure', { count: 2 }, '')).toContain('2 embedded media items')
    expect(formatFailureReason('mediaTimeout', { media: 'video', seconds: 3 }, '')).toContain('video timed out after 3 s')
    expect(formatDeviceReason('deviceLost', '')).toContain('Device')
    expect(formatIndexError('index.startFailed', { cause: 'initTimeout', seconds: 12 }, '')).toContain('12 s')
    expect(formatModelTaskMessage({ reason: 'model.verified', args: { models: 'general,npu' }, message: null })).toContain('General model, NPU model')
  })
})
