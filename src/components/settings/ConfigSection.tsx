import { useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage } from '../../i18n'
import type { CoreStatus, ParamDef } from '../../types'
import { errorMessage } from '../../lib/errors'
import { rebuildConfirmText } from '../../lib/params'
import { CARD_ROW, ROW_ACTIONS, SECTION_TITLE } from '../../lib/uiClasses'
import { useConfigImport } from '../../hooks/useConfigImport'
import ConfirmDialog from '../ConfirmDialog'
import CoreStatusNotice from '../CoreStatusNotice'
import { SlidersIcon } from '../icons'
import { showToast } from '../Toast'

interface Props {
  defs: ParamDef[]
  offline: boolean
  coreStatus: CoreStatus
}

/**
 * “数据”页的“配置”：导出、导入文件夹、排除规则和参数，只能在同类设备之间导入。
 * 保存位置与导入的文件都由 Rust 侧的对话框选择；导入会改变影响索引的参数时，先确认重建，同“参数”页的修改
 */
export default function ConfigSection({ defs, offline, coreStatus }: Props) {
  useLanguage()
  const [exporting, setExporting] = useState(false)
  const imp = useConfigImport(defs)

  const exportConfig = () => {
    setExporting(true)
    invoke<boolean>('export_config')
      .then((saved) => {
        if (saved) showToast(t('data.exported'), 'success')
      })
      .catch((err) => {
        console.warn('Could not export settings', err)
        showToast(errorMessage(err, t('data.exportFailed')), 'error')
      })
      .finally(() => setExporting(false))
  }

  return (
    <section className="space-y-3">
      <h4 className={SECTION_TITLE}>{t('data.config')}</h4>
      {offline ? <CoreStatusNotice status={coreStatus} className="py-6" /> : (
        <div className="card">
          <div className={CARD_ROW}>
            <span className="icon-tile">
              <SlidersIcon className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-fg">{t('data.file')}</span>
              <span className="mt-0.5 block text-xs text-fg-muted">{t('data.exportHint')}</span>
            </span>
            <span className={`gap-1.5 ${ROW_ACTIONS}`}>
              <button type="button" className="btn-raised" disabled={exporting} onClick={exportConfig}>
                {exporting ? t('data.exporting') : t('data.export')}
              </button>
              <button type="button" className="btn-raised" disabled={imp.busy} onClick={imp.start}>
                {imp.busy ? t('onboarding.importing') : t('onboarding.import')}
              </button>
            </span>
          </div>
        </div>
      )}
      {imp.pending && (
        <ConfirmDialog
          title={t('data.rebuildIndex')}
          message={rebuildConfirmText(imp.pending)}
          confirmText={t('data.importRebuild')}
          onConfirm={imp.confirm}
          onCancel={imp.cancel}
        />
      )}
    </section>
  )
}
