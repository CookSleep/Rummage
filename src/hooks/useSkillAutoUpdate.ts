import { useEffect } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { getLanguage, t, useLanguage, whenLanguageSynced } from '../i18n'
import type { AgentInfo } from '../types'
import { isAndroid, isTauri } from '../lib/platform'
import { SKILL_LABEL } from '../lib/agent'
import { showToast } from '../components/Toast'

// 串行执行安装，切换语言后等待已有写入结束，再按当前语言检查。
let updating = Promise.resolve()

export function useSkillAutoUpdate(ready: boolean) {
  const language = useLanguage()
  useEffect(() => {
    if (!isTauri || isAndroid || !ready) return
    let active = true
    updating = updating.then(async () => {
      await whenLanguageSynced()
      if (!active || language !== getLanguage()) return
      const info = await invoke<AgentInfo>('agent_info')
      const outdated = info.skills.filter((s) => s.state === 'outdated')
      if (!outdated.length) return
      const failed: string[] = []
      for (const s of outdated) {
        if (!active || language !== getLanguage()) return
        try {
          await invoke('skill_install', { target: s.id })
        } catch (err) {
          console.warn(`Could not update Skill for ${SKILL_LABEL[s.id]}`, err)
          failed.push(SKILL_LABEL[s.id])
        }
      }
      if (!active || language !== getLanguage()) return
      window.dispatchEvent(new Event('skills-updated'))
      showToast(
        failed.length ? t('agent.autoFailed', { targets: failed.join(t('common.separator')) }) : t('agent.autoUpdated'),
        failed.length ? 'error' : 'success',
      )
    }).catch((err) => console.warn('Could not read Skill status', err))
    return () => { active = false }
  }, [ready, language])
}
