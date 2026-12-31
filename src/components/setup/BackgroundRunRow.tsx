import { useCallback, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage } from '../../i18n'
import { errorMessage } from '../../lib/errors'
import { HEADER_BUTTON } from '../../lib/uiClasses'
import { renderMessage } from '../ConfirmDialog'
import { showToast } from '../Toast'
import SettingRow from './SettingRow'

/**
 * Android“资源”页顶部的“后台运行”：是否已不受电池优化限制，没有时可请用户允许。
 * 打开时读取一次，应用回到前台时再读一次（用户可能在系统设置中改过）；还没读到时按钮不可点。
 * 部分系统另有自己的后台管控，白名单挡不住，读不到它的状态，只能说明并打开应用信息页由用户放行；引导的最后一步也显示
 */
export default function BackgroundRunRow() {
  useLanguage()
  const [granted, setGranted] = useState<boolean | null>(null)

  const refresh = useCallback(() => {
    invoke<boolean>('battery_unrestricted')
      .then(setGranted)
      .catch((err) => {
        // 按未允许处理，“允许”兼作重试
        console.warn('Could not read battery optimization settings', err)
        setGranted(false)
      })
  }, [])

  useEffect(() => {
    refresh()
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refresh])

  const request = () => {
    invoke<boolean>('request_battery_unrestricted')
      .then(setGranted)
      .catch((err) => {
        console.warn('Could not open battery optimization settings', err)
        showToast(errorMessage(err, t('settings.batteryFailed')), 'error')
      })
  }

  const openSettings = () => {
    invoke('open_app_settings').catch((err) => {
      console.warn('Could not open app info', err)
      showToast(errorMessage(err, t('settings.appFailed')), 'error')
    })
  }

  return (
    <div className="space-y-4">
      <SettingRow label={t('settings.background')} description={t('settings.backgroundDescription')}>
        <button type="button" disabled={granted !== false} onClick={request} className={HEADER_BUTTON}>
          {granted ? t('settings.allowed') : t('settings.allow')}
        </button>
      </SettingRow>
      <SettingRow
        label={t('settings.restrictions')}
        description={
          <div className="space-y-1">
            <p>{t('settings.systems')}</p>
            <p>{renderMessage(t('settings.battery'), 'font-semibold')}</p>
            <p>{t('settings.names')}</p>
          </div>
        }
      >
        <button type="button" onClick={openSettings} className={HEADER_BUTTON}>
          {t('settings.appInfo')}
        </button>
      </SettingRow>
    </div>
  )
}
