import { useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage } from '../i18n'
import type { CoreStatus } from '../types'
import { errorMessage } from '../lib/errors'
import { SpinnerIcon } from './icons'
import { showToast } from './Toast'

interface Props {
  status: CoreStatus
  /** 外层的版面（高度、留白），文案与样式各处一致 */
  className?: string
}

/**
 * 后台服务不可用时的统一提示，居中的灰字：
 * 无法启动时说明并提供“重试”（`restart_core`，失败原因用胶囊通知）；
 * 其余都是正在启动或重新启动（断开后守护会自动拉起，状态为 `restarting`），只显示加载指示。
 * `running` 只出现在启动时“已连上、还没取到引导状态”（App），按正在启动显示
 */
export default function CoreStatusNotice({ status, className = '' }: Props) {
  useLanguage()
  const [busy, setBusy] = useState(false)

  const retry = () => {
    setBusy(true)
    invoke('restart_core')
      .catch((err) => {
        console.warn('Could not restart background service', err)
        showToast(errorMessage(err, t('errors.startService')), 'error')
      })
      .finally(() => setBusy(false))
  }

  if (status === 'failed' || status === 'protocol_mismatch') {
    return (
      <div className={`flex flex-col items-center justify-center gap-3 text-center text-sm text-fg-muted ${className}`}>
        <div data-selectable-text className="space-y-1">
          <p className="font-medium text-fg-body">{status === 'protocol_mismatch' ? t('errors.core.protocolMismatch') : t('errors.serviceFailed')}</p>
          <p className="text-xs">{t('errors.report')}</p>
        </div>
        <button type="button" className="btn-secondary" disabled={busy} onClick={retry}>
          {t('common.retry')}
        </button>
      </div>
    )
  }
  return (
    <div className={`flex items-center justify-center gap-2 text-center text-sm text-fg-muted ${className}`}>
      <SpinnerIcon className="h-4 w-4 flex-shrink-0 animate-spin text-blue-500" />
      {status === 'restarting' ? t('errors.serviceRestarting') : t('errors.serviceStarting')}
    </div>
  )
}
