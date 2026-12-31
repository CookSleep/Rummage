import { invoke, isTauri } from '@tauri-apps/api/core'
import { createInstance } from 'i18next'
import { initReactI18next, useTranslation } from 'react-i18next'
import type { Language, LanguageMode } from './types'
import { loadCachedAppearance } from './lib/appearance'
import zhCN from './locales/zh-CN/translation.json'
import en from './locales/en/translation.json'
import ru from './locales/ru/translation.json'

export type { Language, LanguageMode } from './types'

export function detectBrowserLanguage(languages?: readonly string[], fallbackLanguage?: string): Language {
  const nav = languages === undefined && fallbackLanguage === undefined && typeof navigator !== 'undefined' ? navigator : undefined
  for (const raw of [...(languages ?? nav?.languages ?? []), fallbackLanguage ?? nav?.language ?? '']) {
    const code = raw.trim().toLowerCase()
    if (code.startsWith('zh')) return 'zh-CN'
    if (code.startsWith('ru')) return 'ru'
    if (code.startsWith('en')) return 'en'
  }
  return 'en'
}

export function resolveLanguage(mode: LanguageMode): Language {
  return mode === 'auto' ? detectBrowserLanguage() : mode
}

let currentMode: LanguageMode = import.meta.env.MODE === 'test' ? 'zh-CN' : loadCachedAppearance().language
export const i18n = createInstance()
void i18n.use(initReactI18next).init({
  lng: resolveLanguage(currentMode),
  fallbackLng: 'zh-CN',
  supportedLngs: ['zh-CN', 'en', 'ru'],
  resources: { 'zh-CN': { translation: zhCN }, en: { translation: en }, ru: { translation: ru } },
  initAsync: false,
  interpolation: { escapeValue: false },
})

export const t = i18n.t
export function getLanguage(): Language {
  return i18n.language === 'zh-CN' || i18n.language === 'ru' ? i18n.language : 'en'
}

export function getLanguageMode() {
  return currentMode
}

if (typeof document !== 'undefined') document.documentElement.lang = getLanguage()

let nativeSync = Promise.resolve()
export const whenLanguageSynced = () => nativeSync

export function setLanguageMode(mode: LanguageMode) {
  currentMode = mode
  const language = resolveLanguage(mode)
  if (typeof document !== 'undefined') document.documentElement.lang = language
  if (getLanguage() !== language) void i18n.changeLanguage(language)
  if (typeof window !== 'undefined' && isTauri()) {
    nativeSync = invoke<void>('set_ui_language', { mode, language })
    void nativeSync.catch((err) => console.warn('Could not sync UI language', err))
  }
}

export function syncAutoLanguage() {
  if (currentMode === 'auto') return setLanguageMode('auto')
}

export function useLanguage() {
  useTranslation(undefined, { i18n })
  return getLanguage()
}

export function resetLanguageForTests() {
  currentMode = 'zh-CN'
  if (typeof document !== 'undefined') document.documentElement.lang = currentMode
  if (getLanguage() !== currentMode) void i18n.changeLanguage(currentMode)
}
