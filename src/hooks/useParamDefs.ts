import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { ParamDef } from '../types'
import { t, useLanguage } from '../i18n'
import { errorMessage } from '../lib/errors'

export function useParamDefs(enabled = true) {
  const language = useLanguage()
  const [defs, setDefs] = useState<ParamDef[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!enabled) return
    let active = true
    setLoadError('')
    invoke<ParamDef[]>('param_defs', { language })
      .then((list) => {
        if (active) setDefs(list)
      })
      .catch((err) => {
        if (!active) return
        console.warn('Could not read settings', err)
        setLoadError(errorMessage(err, t('devices.readFailed')))
      })
    return () => { active = false }
  }, [enabled, language, attempt])

  return { defs, loadError, load: () => setAttempt((n) => n + 1) }
}
