import { useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage } from '../../i18n'
import type { ParamDef, ParamValue, ParamValues } from '../../types'
import { errorMessage } from '../../lib/errors'
import { saveParam } from '../../lib/params'
import { isAndroid } from '../../lib/platform'
import { ROW_DESC, SECTION_TITLE } from '../../lib/uiClasses'
import { renderMessage } from '../ConfirmDialog'
import { ResetIcon } from '../icons'
import { HoverTip } from '../Tip'
import { showToast } from '../Toast'
import ParamField from '../setup/ParamField'
import SettingRow from '../setup/SettingRow'
import Toggle from '../setup/Toggle'

/** 日志开关的参数：参数表中小标题为空，不在参数页的列表中，只在本区显示 */
const LOG_KEY = 'write_log_file'

interface Props {
  defs: ParamDef[]
  values: ParamValues
  setParam: (key: string, value: ParamValue) => Promise<string | null>
}

/**
 * “高级”页底部的诊断：写入日志文件、打开日志目录、导出诊断包。
 * 诊断包的保存位置由 Rust 侧的对话框选择，只在本地生成。Android 上日志在应用私有目录中，其他应用打不开，不显示“日志目录”
 */
export default function DiagnosticsSection({ defs, values, setParam }: Props) {
  useLanguage()
  const [keepPaths, setKeepPaths] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [status, setStatus] = useState('')
  const def = defs.find((d) => d.key === LOG_KEY)

  const openLogs = () => {
    invoke('open_log_dir').catch((err) => {
      console.warn('Could not open logs folder', err)
      showToast(errorMessage(err, t('settings.logsFailed')), 'error')
    })
  }

  const exportPackage = () => {
    setExporting(true)
    setStatus('')
    invoke<string | null>('export_diagnostics', { keepPaths })
      .then((path) => {
        if (path) setStatus(t('settings.saved', { path }))
      })
      .catch((err) => {
        console.warn('Could not export diagnostics', err)
        showToast(errorMessage(err, t('settings.exportFailed')), 'error')
      })
      .finally(() => setExporting(false))
  }

  return (
    <section className="space-y-4">
      <h4 className={SECTION_TITLE}>{t('settings.diagnostics')}</h4>
      {def && (
        <ParamField
          def={def}
          value={values[LOG_KEY] ?? def.default}
          onChange={(v) => void saveParam(setParam, LOG_KEY, v)}
        />
      )}
      {!isAndroid && (
        <SettingRow label={t('settings.logs')} description={t('settings.logsHint')}>
          <button type="button" className="btn-raised" onClick={openLogs}>
            {t('common.open')}
          </button>
        </SettingRow>
      )}
      <SettingRow label={t('settings.paths')} description={t('settings.pathsHint')}>
        {/* 恢复默认按钮与 ParamField 一致：默认关闭 */}
        <div className="flex items-center gap-1.5">
            <Toggle checked={keepPaths} onChange={setKeepPaths} label={t('settings.paths')} />
            <button
              type="button"
              disabled={!keepPaths}
              onClick={() => setKeepPaths(false)}
              aria-label={t('settings.pathsReset')}
              className="btn-icon shrink-0 rounded-full p-1 disabled:pointer-events-none disabled:opacity-30"
            >
              <ResetIcon className="h-3.5 w-3.5" />
              <HoverTip label={t('settings.reset')} />
            </button>
        </div>
      </SettingRow>
      <div>
        <SettingRow label={t('settings.export')} description={t('settings.exportHint')}>
          <button type="button" className="btn-raised" disabled={exporting} onClick={exportPackage}>
            {exporting ? t('data.exporting') : t('settings.exportButton')}
          </button>
        </SettingRow>
        {status && <div data-selectable-text className={`mt-1 break-all ${ROW_DESC}`}>{renderMessage(status, 'font-semibold')}</div>}
      </div>
    </section>
  )
}
