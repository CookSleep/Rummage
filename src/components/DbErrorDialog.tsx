import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage } from '../i18n'
import type { DbStatus } from '../types'
import { errorMessage, formatIndexError } from '../lib/errors'
import { isTauri } from '../lib/platform'
import ConfirmDialog, { renderMessage } from './ConfirmDialog'
import ModalFrame from './ModalFrame'
import { showToast } from './Toast'

/**
 * “索引数据库无法打开”：核心连上后查一次数据库状态，
 * 打不开时弹出，不能关闭。原因（核心给出的整句，含用户能做的事）之外：
 * - 清除后重建能解决的（损坏、从备份恢复失败）多一个“清除并重建”，确认后只删除索引数据库，迁移备份保留，
 *   核心随后重启并新建；文件夹与设置也在库中，需要重新引导。
 * - 其余（磁盘未连接、不可写、版本过新、被占用、升级失败等）只提供“打开数据目录”和“退出”，处理好后重新打开 Rummage。
 * “退出”连同核心一起退出，下次打开时重新读取数据库；默认焦点在“退出”上，避免误按回车清除
 */
export default function DbErrorDialog({ connected }: { connected: boolean }) {
  useLanguage()
  // 只在打不开时记下
  const [status, setStatus] = useState<DbStatus | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!isTauri || !connected) return
    invoke<DbStatus>('db_status')
      .then((s) => setStatus(s.error || s.errorReason ? s : null))
      .catch((err) => console.warn('Could not read database status', err))
  }, [connected])

  if (!status) return null

  const fail = (fallback: string) => (err: unknown) => {
    console.warn(fallback, err)
    showToast(errorMessage(err, fallback), 'error')
  }

  const rebuild = () => {
    setBusy(true)
    invoke('reset_index')
      .then(() => {
        setConfirming(false)
        setStatus(null)
      })
      .catch((err) => {
        setConfirming(false)
        fail(t('data.resetFailed'))(err)
      })
      .finally(() => setBusy(false))
  }

  return (
    <>
      <ModalFrame role="alertdialog" label={t('data.cannotOpen')} className="max-h-full max-w-sm animate-confirm-in p-6">
        <h3 className="mb-2 shrink-0 text-base font-bold text-fg">{t('data.cannotOpen')}</h3>
        {/* 原因可能以空行分段，过长时在这里滚动，同 ConfirmDialog */}
        <div data-selectable-text className="-mx-2 mb-3 min-h-0 space-y-2 overflow-y-auto overscroll-contain px-2 text-pretty text-sm leading-relaxed text-fg-muted">
          {formatIndexError(status.errorReason, status.errorArgs, status.error).split(/\n{2,}/).map((para, idx) => <p key={idx}>{renderMessage(para)}</p>)}
        </div>
        <p className="mb-6 shrink-0 text-xs leading-relaxed text-fg-muted">
          {status.rebuildable
            ? t('data.resetHint')
            : t('data.unchanged')}
        </p>
        <div className="flex shrink-0 flex-col gap-2">
          {status.rebuildable && (
            <button type="button" disabled={busy} onClick={() => setConfirming(true)} className="btn-danger w-full">
              {t('data.rebuild')}
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => invoke('open_data_dir').catch(fail(t('data.openFailed')))} className="btn-secondary w-full">
            {t('data.open')}
          </button>
          <button type="button" autoFocus disabled={busy} onClick={() => invoke('exit_app').catch(fail(t('data.quitFailed')))} className="btn-secondary w-full">
            {t('common.quit')}
          </button>
        </div>
      </ModalFrame>
      {confirming && (
        <ConfirmDialog
          title={t('data.resetTitle')}
          message={t('data.resetMessage')}
          confirmText={t('data.rebuild')}
          danger
          busy={busy ? t('data.clearing') : undefined}
          onConfirm={rebuild}
          onCancel={() => setConfirming(false)}
        />
      )}
    </>
  )
}
