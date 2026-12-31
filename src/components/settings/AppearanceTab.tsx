import { useState } from 'react'
import { t, useLanguage } from '../../i18n'
import type { Appearance, CoreStatus } from '../../types'
import { errorMessage } from '../../lib/errors'
import { CLOSE_ACTION_KEY, isAndroid } from '../../lib/platform'
import { readLocal, writeLocal } from '../../lib/storage'
import { SECTION_TITLE } from '../../lib/uiClasses'
import CoreStatusNotice from '../CoreStatusNotice'
import LanguageSelect from '../LanguageSelect'
import Select from '../Select'
import { showToast } from '../Toast'
import FontSettingField from './FontSettingField'
import SettingRow from '../setup/SettingRow'

interface Props {
  appearance: Appearance
  /** 立即应用并保存；保存失败时抛出带 `message` 的错误 */
  onChange: (next: Appearance) => Promise<void>
  /** 后台服务不可用：字体存在后台服务中，这一分区只显示它的状态 */
  offline: boolean
  coreStatus: CoreStatus
}

/**
 * “外观”页：界面与等宽字体，以及关闭窗口时留在托盘还是退出；字体许可的入口在“关于”页。
 * 关闭窗口的行为只关乎界面进程，存在本地（`CLOSE_ACTION_KEY`），由关闭处理读取（`installCloseWatch`）；Android 上没有这一项
 */
export default function AppearanceTab({ appearance, onChange, offline, coreStatus }: Props) {
  useLanguage()
  const [closeAction, setCloseAction] = useState(() => (readLocal(CLOSE_ACTION_KEY) === 'quit' ? 'quit' : 'tray'))

  const change = (next: Appearance) => {
    onChange(next).catch((err) => {
      console.warn('Could not save appearance', err)
      showToast(errorMessage(err, t('appearance.saveFailed')), 'error')
    })
  }

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <h4 className={SECTION_TITLE}>{t('appearance.language')}</h4>
        <SettingRow label={t('appearance.displayLanguage')} description={t('appearance.languageDescription')}>
          <LanguageSelect value={appearance.language} onChange={(language) => change({ ...appearance, language })} />
        </SettingRow>
      </section>
      <section className="space-y-4">
        <h4 className={SECTION_TITLE}>{t('appearance.fonts')}</h4>
        {offline ? <CoreStatusNotice status={coreStatus} className="py-6" /> : (
          <>
            <FontSettingField
              slot="ui"
              label={t('appearance.ui')}
              description={t('appearance.uiDescription')}
              mode={appearance.uiFont}
              name={appearance.uiFontName}
              onChange={(mode, name) => change({ ...appearance, uiFont: mode, uiFontName: name })}
            />
            <FontSettingField
              slot="mono"
              label={t('appearance.mono')}
              description={t('appearance.monoDescription')}
              mode={appearance.monoFont}
              name={appearance.monoFontName}
              onChange={(mode, name) => change({ ...appearance, monoFont: mode, monoFontName: name })}
            />
          </>
        )}
      </section>
      {!isAndroid && (
        <section className="space-y-4">
          <h4 className={SECTION_TITLE}>{t('appearance.window')}</h4>
          <SettingRow label={t('appearance.onClose')} description={t('appearance.trayDescription')}>
            <div className="w-max shrink-0 max-w-full">
              <Select
                label={t('appearance.onClose')}
                value={closeAction}
                options={[
                  { label: t('appearance.tray'), value: 'tray' },
                  { label: t('appearance.quit'), value: 'quit' },
                ]}
                onChange={(v) => {
                  setCloseAction(v)
                  writeLocal(CLOSE_ACTION_KEY, v)
                }}
              />
            </div>
          </SettingRow>
        </section>
      )}
    </div>
  )
}
