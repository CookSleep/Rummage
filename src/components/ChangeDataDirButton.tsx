import { useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage } from '../i18n'
import type { DataDirChange } from '../types'
import { errorMessage } from '../lib/errors'
import { formatSize } from '../lib/format'
import ConfirmDialog from './ConfirmDialog'
import PathBox from './PathBox'
import { showToast } from './Toast'

type Dialog = { type: 'blocked'; message: string; rows?: [string, string][] } | { type: 'change'; change: DataDirChange }

interface Props {
  label: string
  className: string
  disabled?: boolean
}

/**
 * 更改数据目录的按钮与确认流程，设置“数据”页与引导的预估页共用：
 * 目录由 Rust 侧的对话框选择，不能使用时弹窗说明原因；确认后重启，下次启动时迁移并显示进度，重启失败用胶囊通知
 */
export default function ChangeDataDirButton({ label, className, disabled }: Props) {
  useLanguage()
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [restarting, setRestarting] = useState(false)

  const pick = () => {
    invoke<DataDirChange | null>('data_dir_pick')
      .then((change) => {
        if (!change) return
        if (change.blocked) {
          setDialog({ type: 'blocked', message: change.blocked, rows: [[t('data.currentFolder'), change.from], [t('data.newFolder'), change.to]] })
          return
        }
        setDialog({ type: 'change', change })
      })
      .catch((err) => {
        console.warn('Could not select data folder', err)
        setDialog({ type: 'blocked', message: errorMessage(err, t('data.selectFailed')) })
      })
  }

  const confirmChange = () => {
    setRestarting(true)
    invoke('data_dir_change').catch((err) => {
      console.warn('Could not change data folder', err)
      setRestarting(false)
      setDialog(null)
      showToast(errorMessage(err, t('data.changeFailed')), 'error')
    })
  }

  return (
    <>
      <button type="button" className={className} disabled={disabled} onClick={pick}>
        {label}
      </button>
      {dialog?.type === 'blocked' && (
        <ConfirmDialog title={t('data.invalidFolder')} message={dialog.message} confirmText={t('common.gotIt')} hideCancel onConfirm={() => setDialog(null)} onCancel={() => setDialog(null)}>
          {dialog.rows && <PathBox rows={dialog.rows} />}
        </ConfirmDialog>
      )}
      {dialog?.type === 'change' && (
        <ConfirmDialog
          title={t('data.changeFolder')}
          message={t('data.move', { count: dialog.change.files, size: formatSize(dialog.change.bytes) })}
          confirmText={t('data.restartMove')}
          busy={restarting ? t('data.restarting') : undefined}
          onConfirm={confirmChange}
          onCancel={() => setDialog(null)}
        >
          <div className="space-y-3">
            <PathBox rows={[[t('data.currentFolder'), dialog.change.from], [t('data.newFolder'), dialog.change.to]]} />
            <p className="text-xs leading-relaxed text-fg-muted">{t('data.moveHint')}</p>
          </div>
        </ConfirmDialog>
      )}
    </>
  )
}
