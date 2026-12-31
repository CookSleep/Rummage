import type { Appearance, FontMode } from '../types'
import { readLocal, writeLocal } from './storage'

const DEFAULT_APPEARANCE: Appearance = { language: 'auto', uiFont: 'builtin', uiFontName: '', monoFont: 'builtin', monoFontName: '' }

/** 外观设置在本地的缓存键：用于首次绘制前应用字体与语言 */
const APPEARANCE_KEY = 'rummage.appearance'
const LANGUAGE_PENDING_KEY = 'rummage.languagePending'

function languageMode(mode: unknown) {
  return mode === 'auto' || mode === 'zh-CN' || mode === 'en' || mode === 'ru' ? mode : null
}

export function pendingLanguage() {
  return languageMode(readLocal(LANGUAGE_PENDING_KEY))
}

export function setPendingLanguage(mode: Appearance['language'] | null) {
  if (mode) return writeLocal(LANGUAGE_PENDING_KEY, mode)
  try {
    localStorage.removeItem(LANGUAGE_PENDING_KEY)
  } catch (err) {
    console.warn('Could not clear pending language', err)
  }
}

const FONT_MODES: FontMode[] = ['builtin', 'system', 'custom']

/** 读本地缓存；没有、读不到或内容不对时用内置字体 */
export function loadCachedAppearance(): Appearance {
  const raw = readLocal(APPEARANCE_KEY)
  if (!raw) return DEFAULT_APPEARANCE
  try {
    const v = JSON.parse(raw)
    const mode = (m: unknown) => (FONT_MODES.includes(m as FontMode) ? (m as FontMode) : 'builtin')
    const name = (n: unknown) => (typeof n === 'string' ? n : '')
    return {
      language: languageMode(v?.language) ?? 'auto',
      uiFont: mode(v?.uiFont),
      uiFontName: name(v?.uiFontName),
      monoFont: mode(v?.monoFont),
      monoFontName: name(v?.monoFontName),
    }
  } catch {
    return DEFAULT_APPEARANCE
  }
}

export function saveCachedAppearance(a: Appearance) {
  // 存储不可用时下次启动先用内置字体，拿到核心中的设置后再切换
  writeLocal(APPEARANCE_KEY, JSON.stringify(a))
}
