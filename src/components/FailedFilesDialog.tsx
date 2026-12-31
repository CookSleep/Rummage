import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage } from '../i18n'
import type { FailedCursor, FailedFile, FailedPage } from '../types'
import { copyWithToast } from '../lib/clipboard'
import { errorMessage, formatFailureReason } from '../lib/errors'
import { ERROR_TEXT } from '../lib/uiClasses'
import { useModalLayer } from '../hooks/useModalLayer'
import ConfirmDialog, { renderMessage } from './ConfirmDialog'
import { CloseIcon, KindIcon } from './icons'
import ModalFrame from './ModalFrame'
import PathText from './PathText'
import { HoverTip } from './Tip'
import { showToast } from './Toast'

/** 可点击的文件名与路径：换行显示完整 */
const LINK_TEXT = 'text-left [overflow-wrap:anywhere] transition duration-200 hover:text-tone-blue'
/** 还没量过的行按这个高度（px）估算 */
const EST_HEIGHT = 76
/** 可视区域上下各多渲染这么高（px）的行 */
const OVERSCAN = 400
/** 每次读取的条数；滚动到已读取部分的末尾附近时读下一页 */
const PAGE = 200

/**
 * “失败文件”列表：建立索引失败的文件、所在路径与原因，可逐个或全部重试或忽略；点文件名打开文件，点路径在文件管理器中打开所在的文件夹，打不开时复制路径。
 * 忽略即把文件加入所属文件夹的排除规则并从索引中移除，全部忽略前先确认；操作出错时用胶囊通知。
 * 样式沿用 FontLicensesModal（ConfirmDialog 的玻璃面板）；文件名与路径换行显示完整，行高不定，按量得的行高虚拟化。按游标分页读取，合并时按文件 ID 去重，
 * 读取期间重试了某一行也不会漏行；读取失败时停止自动读取，显示原因与“重试”。加密文档没有“重试”。Esc 或点遮罩关闭
 */
export default function FailedFilesDialog({ onClose }: { onClose: () => void }) {
  const language = useLanguage()
  const [files, setFiles] = useState<FailedFile[]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [retryable, setRetryable] = useState(0)
  const [hasMore, setHasMore] = useState(true)
  const [pageError, setPageError] = useState('')
  // 进行中的操作：某一行，或全部重试、全部忽略
  const [busy, setBusy] = useState<number | 'all' | 'ignoreAll' | null>(null)
  const [confirmIgnore, setConfirmIgnore] = useState(false)
  const [view, setView] = useState({ top: 0, height: 0 })
  const listRef = useRef<HTMLDivElement>(null)
  const loading = useRef(false)
  // 已读取的最后一页的最后一行；与当前列表无关，重试移除了这一行也照常从它之后取
  const cursor = useRef<FailedCursor | null>(null)
  // 量过的行高，按文件 ID；变化时 measured 加一触发重新排布
  const heights = useRef(new Map<number, number>())
  const [measured, setMeasured] = useState(0)
  const [ro] = useState(
    () =>
      new ResizeObserver((entries) => {
        let changed = false
        for (const e of entries) {
          const el = e.target as HTMLElement
          const id = Number(el.dataset.id)
          if (heights.current.get(id) === el.offsetHeight) continue
          heights.current.set(id, el.offsetHeight)
          changed = true
        }
        if (changed) setMeasured((n) => n + 1)
      }),
  )
  useEffect(() => () => ro.disconnect(), [ro])
  const observe = useCallback(
    (el: HTMLDivElement | null) => {
      if (!el) return
      ro.observe(el)
      return () => ro.unobserve(el)
    },
    [ro],
  )

  // 确认对话框打开时由它处理 Esc
  useModalLayer(onClose, { enabled: !confirmIgnore })

  const load = useCallback(() => {
    if (loading.current) return
    loading.current = true
    setPageError('')
    invoke<FailedPage>('failed_files', { after: cursor.current, limit: PAGE })
      .then((page) => {
        const last = page.files[page.files.length - 1]
        if (last) cursor.current = { failedAt: last.failedAt, fileId: last.fileId }
        setFiles((prev) => {
          const seen = new Set(prev.map((f) => f.fileId))
          return [...prev, ...page.files.filter((f) => !seen.has(f.fileId))]
        })
        setTotal(page.total)
        setRetryable(page.retryable)
        setHasMore(page.files.length === PAGE)
      })
      .catch((err) => {
        console.warn('Could not load failed files', err)
        setPageError(errorMessage(err, t('failures.loadFailed')))
      })
      .finally(() => {
        loading.current = false
      })
  }, [])

  useEffect(load, [load])

  useLayoutEffect(() => {
    const el = listRef.current
    if (!el) return
    let width = -1
    const measure = () => {
      if (width !== el.clientWidth) {
        width = el.clientWidth
        // 换行位置随宽度改变。视口外的行回到估算高度，已挂载的行立即重测。
        heights.current.clear()
        for (const row of el.querySelectorAll<HTMLElement>('[data-id]')) {
          heights.current.set(Number(row.dataset.id), row.offsetHeight)
        }
        setMeasured((n) => n + 1)
      }
      setView({ top: el.scrollTop, height: el.clientHeight })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [language])

  // 末尾多存一个边界，既是最后一行的底部，也是列表总高度。
  const tops = useMemo(() => {
    const offsets = [0]
    for (const file of files) {
      offsets.push(offsets[offsets.length - 1] + (heights.current.get(file.fileId) ?? EST_HEIGHT))
    }
    return offsets
  }, [files, measured])
  const height = tops[files.length]
  // 找到行底尚未滚出预渲染区域的第一行。
  let start = 0
  let end = files.length
  while (start < end) {
    const mid = Math.floor((start + end) / 2)
    if (tops[mid + 1] < view.top - OVERSCAN) start = mid + 1
    else end = mid
  }
  while (end < files.length && tops[end] < view.top + view.height + OVERSCAN) end++

  // 快滚到已读取部分的末尾时读下一页；读取失败后等用户点“重试”
  useEffect(() => {
    if (total !== null && hasMore && !pageError && end >= files.length - 20) load()
  }, [end, files.length, total, hasMore, pageError, load])

  /** 重试或忽略一行，成功后从列表中移除 */
  const act = (file: FailedFile, ignore: boolean) => {
    setBusy(file.fileId)
    invoke(ignore ? 'ignore_failed' : 'retry_failed', { fileId: file.fileId })
      .then(() => {
        setFiles((prev) => prev.filter((f) => f.fileId !== file.fileId))
        setTotal((n) => (n === null ? n : Math.max(0, n - 1)))
        if (file.retryable) setRetryable((n) => Math.max(0, n - 1))
      })
      .catch((err) => {
        console.warn(ignore ? 'Could not ignore file' : 'Could not retry file', err)
        showToast(errorMessage(err, ignore ? t('failures.ignoreFailed') : t('failures.retryFailed')), 'error')
      })
      .finally(() => setBusy(null))
  }

  const open = (file: FailedFile) => {
    invoke('open_file', { fileId: file.fileId }).catch((err) => {
      console.warn('Could not open file', err)
      showToast(errorMessage(err, t('failures.openFailed')), 'error')
    })
  }

  const ignoreAll = () => {
    setConfirmIgnore(false)
    setBusy('ignoreAll')
    invoke('ignore_all_failed')
      .then(onClose)
      .catch((err) => {
        console.warn('Could not ignore failed files', err)
        showToast(errorMessage(err, t('failures.ignoreFailed')), 'error')
      })
      .finally(() => setBusy(null))
  }

  const retryAll = () => {
    setBusy('all')
    invoke('retry_all_failed')
      .then(onClose)
      .catch((err) => {
        console.warn('Could not retry failed files', err)
        showToast(errorMessage(err, t('failures.retryFailed')), 'error')
      })
      .finally(() => setBusy(null))
  }

  return (
    <ModalFrame label={t('failures.title')} className="h-[85vh] max-h-[min(640px,100%)] max-w-2xl animate-confirm-in" onBackdrop={onClose}>
      <div className="shrink-0 px-6 pb-3 pt-6">
        <div className="flex items-center justify-between gap-4">
          <h3 className="text-base font-bold text-fg">
            {t('failures.title')}
            {total !== null && <span className="ml-2 text-sm font-normal text-fg-faint">{t('failures.count', { count: total })}</span>}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="modal-close"
            aria-label={t('common.close')}
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>
        <div className="mt-2 space-y-1.5 text-sm leading-relaxed text-fg-muted">
          <p>{t('failures.description')}</p>
          <p>{t('failures.help')}</p>
        </div>
      </div>

      <div
        ref={listRef}
        onScroll={(e) => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 [scrollbar-gutter:stable]"
      >
        {total === 0 && <p className="py-10 text-center text-sm text-fg-faint">{t('failures.empty')}</p>}
        <div className="relative" style={{ height }}>
          {files.slice(start, end).map((f, i) => {
            const dir = f.path.slice(0, Math.max(0, f.path.length - f.name.length - 1))
            return (
              <div
                key={f.fileId}
                data-id={f.fileId}
                ref={observe}
                className="absolute inset-x-0 flex items-start gap-3 border-b border-line py-3"
                style={{ top: tops[start + i] }}
              >
                <span className="icon-tile">
                  <KindIcon kind={f.kind} className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <button type="button" onClick={() => open(f)} className={`block text-sm text-fg ${LINK_TEXT}`}>
                    {f.name}
                  </button>
                  <button type="button" onClick={() => void copyWithToast(f.path, t('common.path'))} className={`mt-0.5 block text-xs text-fg-faint ${LINK_TEXT}`}>
                    <PathText path={dir} />
                    <HoverTip label={t('common.copyPath')} />
                  </button>
                  {(f.reason || f.reasonCode) && (
                    <span data-selectable-text className="mt-0.5 block text-xs text-tone-red [overflow-wrap:anywhere]">
                      {renderMessage(formatFailureReason(f.reasonCode, f.reasonArgs, f.reason), 'font-semibold')}
                    </span>
                  )}
                  <span className="mt-2 flex justify-end gap-1.5">
                    {f.retryable && (
                      <button type="button" className="btn-raised" disabled={busy !== null} onClick={() => act(f, false)}>
                        {t('common.retry')}
                      </button>
                    )}
                    <button type="button" className="btn-raised" disabled={busy !== null} onClick={() => act(f, true)}>
                      {t('failures.ignore')}
                    </button>
                  </span>
                </span>
              </div>
            )
          })}
        </div>
        {pageError && (
          <div className="flex items-center gap-3 py-3">
            <p data-selectable-text className={`flex-1 ${ERROR_TEXT}`}>{pageError}</p>
            <button type="button" className="btn-raised flex-shrink-0" onClick={load}>
              {t('common.retry')}
            </button>
          </div>
        )}
      </div>

      <div className="shrink-0 px-6 pb-6 pt-4">
        <div className="flex gap-2">
          <button type="button" className="btn-secondary flex-1 whitespace-nowrap max-sm:px-2" onClick={onClose}>
            {t('common.close')}
          </button>
          <button type="button" className="btn-secondary flex-1 whitespace-nowrap max-sm:px-2" disabled={busy !== null || !total} onClick={() => setConfirmIgnore(true)}>
            {busy === 'ignoreAll' ? t('failures.ignoring') : t('failures.ignoreAll')}
          </button>
          <button type="button" className="btn-primary flex-1 whitespace-nowrap max-sm:px-2" disabled={busy !== null || !retryable} onClick={retryAll}>
            {busy === 'all' ? t('failures.retrying') : t('failures.retryAll')}
          </button>
        </div>
      </div>
      {/* 放在面板内：点遮罩取消时不连带关闭本弹窗 */}
      {confirmIgnore && (
        <ConfirmDialog
          title={t('failures.ignoreAll')}
          message={t('failures.confirm', { count: total ?? 0 })}
          confirmText={t('failures.ignoreAll')}
          onConfirm={ignoreAll}
          onCancel={() => setConfirmIgnore(false)}
        />
      )}
    </ModalFrame>
  )
}
