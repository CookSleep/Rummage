import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { Appearance } from '../types'
import { getLanguageMode, setLanguageMode, syncAutoLanguage } from '../i18n'
import { loadCachedAppearance, pendingLanguage, saveCachedAppearance, setPendingLanguage } from '../lib/appearance'
import { applyAppearance } from '../lib/fonts'
import { isTauri } from '../lib/platform'

export function useAppearance(connected: boolean) {
  const [appearance, setAppearance] = useState(() => ({ ...loadCachedAppearance(), language: getLanguageMode() }))
  const [ready, setReady] = useState(false)
  const pending = useRef<Appearance | null>(null)
  const revision = useRef(0)
  const saving = useRef(Promise.resolve())

  useLayoutEffect(() => applyAppearance(appearance), [appearance])
  useLayoutEffect(() => {
    setLanguageMode(appearance.language)
    window.addEventListener('languagechange', syncAutoLanguage)
    return () => window.removeEventListener('languagechange', syncAutoLanguage)
  }, [appearance.language, connected])

  // 连续切换时按顺序保存，旧请求完成不能清除较新的离线修改。
  const persist = useCallback((next: Appearance) => {
    const save = saving.current.then(async () => {
      await invoke('set_appearance', { appearance: next })
      if (pending.current === next) {
        pending.current = null
        if (pendingLanguage() === next.language) setPendingLanguage(null)
      }
    })
    saving.current = save.catch((err) => console.warn('Could not save appearance', err))
    return save
  }, [])

  useEffect(() => {
    if (!isTauri || !connected) return
    let active = true
    const id = revision.current
    void invoke<Appearance>('get_appearance').then((saved) => {
      if (!active || id !== revision.current) return
      // 离线时只能切换语言，合并服务端字体，避免用过期缓存覆盖它们。
      const language = pending.current?.language ?? pendingLanguage()
      const next = language ? { ...saved, language } : saved
      setAppearance(next)
      saveCachedAppearance(next)
      setReady(true)
      if (language) {
        pending.current = next
        void persist(next)
      }
    }).catch((err) => console.warn('Could not read appearance', err))
    return () => { active = false }
  }, [connected, persist])

  const update = useCallback(async (next: Appearance) => {
    revision.current++
    pending.current = next
    setAppearance(next)
    saveCachedAppearance(next)
    if (isTauri && next.language !== getLanguageMode()) setPendingLanguage(next.language)
    setReady(true)
    if (connected && isTauri) await persist(next)
  }, [connected, persist])

  return { appearance, update, ready }
}
