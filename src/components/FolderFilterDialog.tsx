import { useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { getLanguage, t, useLanguage } from '../i18n'
import type { FolderFilter, FolderFilterEntry, PickedFolder, RootInfo } from '../types'
import { errorMessage } from '../lib/errors'
import { folderScope } from '../lib/filter'
import { abbreviatePath, folderName } from '../lib/format'
import { useModalLayer } from '../hooks/useModalLayer'
import Checkbox from './Checkbox'
import ConfirmDialog from './ConfirmDialog'
import { BroomIcon, ChevronDownIcon, CloseIcon, PlusIcon } from './icons'
import ModalFrame from './ModalFrame'
import { HoverTip } from './Tip'
import { showToast } from './Toast'
import TooltipButton from './TooltipButton'

interface Props {
  roots: RootInfo[]
  /** 已保存的筛选，打开时作为草稿 */
  filter: FolderFilter
  onSaved: (next: FolderFilter) => void
  onClose: () => void
}

/** 选择子文件夹后等待用户决定的情况 */
type Pending = { root: RootInfo; picked: PickedFolder }

/**
 * “选择要搜索的文件夹”弹窗：每个根目录一行，可展开其中添加的子文件夹。子文件夹用来缩小根目录的范围（`folderScope`）：
 * 根目录未勾选时其下的子文件夹变淡、不能切换，但保留勾选状态。
 * 改动只在草稿中，点“保存”才写入后台服务；取消、Esc 或点遮罩丢弃。样式沿用 FailedFilesDialog 的玻璃面板
 */
export default function FolderFilterDialog({ roots, filter, onSaved, onClose }: Props) {
  useLanguage()
  const [entries, setEntries] = useState<FolderFilterEntry[]>(() => [
    ...roots.map((r) => ({ rootId: r.id, rel: '', checked: filter.entries.some((e) => e.rootId === r.id && !e.rel && e.checked) })),
    ...filter.entries.filter((e) => e.rel && roots.some((r) => r.id === e.rootId)),
  ])
  // 有已勾选子文件夹的根目录默认展开
  const [expanded, setExpanded] = useState(() => new Set(filter.entries.filter((e) => e.rel && e.checked).map((e) => e.rootId)))
  const [pending, setPending] = useState<Pending | null>(null)
  const [busy, setBusy] = useState(false)

  useModalLayer(onClose, { enabled: !pending })

  const isChecked = (rootId: number, rel: string) => entries.some((e) => e.rootId === rootId && e.rel === rel && e.checked)
  const setChecked = (rootId: number, rel: string, checked: boolean) => setEntries((prev) => prev.map((e) => (e.rootId === rootId && e.rel === rel ? { ...e, checked } : e)))
  const anyChecked = entries.some((e) => !e.rel && e.checked)

  // 加入的子文件夹要在勾选的根目录下才生效，一并勾选根目录
  const add = (root: RootInfo, picked: PickedFolder) => {
    const on = (e: FolderFilterEntry) => e.rootId === root.id && (e.rel === '' || e.rel === picked.rel)
    setEntries((prev) => {
      const next = prev.map((e) => (on(e) ? { ...e, checked: true } : e))
      return picked.status === 'root' || prev.some((e) => e.rootId === root.id && e.rel === picked.rel) ? next : [...next, { rootId: root.id, rel: picked.rel, checked: true }]
    })
  }

  const pick = (root: RootInfo) => {
    setPending(null)
    setBusy(true)
    invoke<PickedFolder | null>('pick_subfolder', { rootId: root.id })
      .then((picked) => {
        if (!picked) return
        if (picked.status === 'outside' || picked.status === 'empty') return setPending({ root, picked })
        add(root, picked)
      })
      .catch((err) => {
        console.warn('Could not select subfolder', err)
        showToast(errorMessage(err, t('filter.pickFailed')), 'error')
      })
      .finally(() => setBusy(false))
  }

  const save = () => {
    if (!anyChecked) return
    const scope = folderScope(entries)
    const all = scope.length === roots.length && scope.every((s) => !s.rel)
    const next = { custom: !all, entries }
    setBusy(true)
    invoke('set_folder_filter', { custom: next.custom, entries: next.entries })
      .then(() => onSaved(next))
      .catch((err) => {
        console.warn('Could not save folder filter', err)
        showToast(errorMessage(err, t('filter.saveFailed')), 'error')
      })
      .finally(() => setBusy(false))
  }

  return (
    <ModalFrame label={t('filter.select')} className="max-h-[min(640px,100%)] max-w-md animate-confirm-in" onBackdrop={onClose}>
      <div className="flex shrink-0 items-center justify-between gap-4 px-6 pb-3 pt-6">
        <h3 className="text-base font-bold text-fg">{t('filter.select')}</h3>
        <button
          type="button"
          onClick={onClose}
          className="modal-close"
          aria-label={t('common.close')}
        >
          <CloseIcon className="h-5 w-5" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 [scrollbar-gutter:stable]">
        {roots.map((root) => {
          const name = folderName(root.path)
          const open = expanded.has(root.id)
          const rootOn = isChecked(root.id, '')
          const base = `${root.path.replace(/[\\/]+$/, '')}${root.path.includes('\\') ? '\\' : '/'}`
          const subs = entries.filter((e) => e.rootId === root.id && e.rel).sort((a, b) => a.rel.localeCompare(b.rel, getLanguage()))
          const clearLabel = t('filter.clearIn', { name })
          const toggleLabel = open ? t('filter.collapse') : t('filter.expand')
          const narrowed = rootOn && subs.some((s) => s.checked)
          return (
            <div key={root.id} className="border-b border-line py-1 last:border-b-0">
              <div className="flex min-h-10 items-center gap-1">
                <div className="min-w-0 flex-1">
                  <Checkbox
                    checked={rootOn}
                    onChange={(on) => setChecked(root.id, '', on)}
                    label={
                      <span className="[overflow-wrap:anywhere]">
                        {name}
                        <HoverTip label={abbreviatePath(root.path)} wrap />
                      </span>
                    }
                  />
                </div>
                {narrowed && <span className="shrink-0 text-xs text-fg-faint">{t('filter.onlySubs')}</span>}
                <TooltipButton
                  tooltip={clearLabel}
                  onClick={() => setEntries((prev) => prev.map((e) => (e.rootId === root.id ? { ...e, checked: false } : e)))}
                  className="btn-icon relative p-1.5"
                >
                  <BroomIcon className="h-4 w-4" />
                </TooltipButton>
                <TooltipButton
                  tooltip={toggleLabel}
                  aria-expanded={open}
                  onClick={() =>
                    setExpanded((prev) => {
                      const next = new Set(prev)
                      if (open) next.delete(root.id)
                      else next.add(root.id)
                      return next
                    })
                  }
                  className="btn-icon relative p-1.5"
                >
                  <ChevronDownIcon className={`h-4 w-4 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
                </TooltipButton>
              </div>
              {open && (
                <div className="pb-1 pl-6">
                  {subs.map((sub) => (
                    <div key={sub.rel} className="flex min-h-10 items-center gap-1">
                      <div className="min-w-0 flex-1">
                        <Checkbox
                          checked={sub.checked}
                          disabled={!rootOn}
                          onChange={(on) => setChecked(root.id, sub.rel, on)}
                          label={
                            <span className="[overflow-wrap:anywhere]">
                              {sub.rel}
                              <HoverTip label={rootOn ? abbreviatePath(base + sub.rel) : t('filter.requires', { name })} wrap />
                            </span>
                          }
                        />
                      </div>
                      <TooltipButton
                        tooltip={t('filter.remove')}
                        onClick={() => setEntries((prev) => prev.filter((e) => e !== sub))}
                        className="btn-icon relative p-1.5"
                      >
                        <CloseIcon className="h-4 w-4" />
                      </TooltipButton>
                    </div>
                  ))}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => pick(root)}
                    className="-ml-1.5 flex items-center gap-2 rounded-lg px-1.5 py-2 text-[13px] text-fg-muted transition hover:bg-fill hover:text-fg-body disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <PlusIcon className="h-4 w-4" />
                    {t('filter.addSub')}
                  </button>
                </div>
              )}
            </div>
          )
        })}
      </div>

      <div className="flex shrink-0 gap-2 px-6 pb-6 pt-4">
        <button type="button" className="btn-secondary whitespace-nowrap max-sm:px-3" onClick={() => setEntries((prev) => prev.map((e) => ({ ...e, checked: false })))}>
          {t('filter.clear')}
        </button>
        <button type="button" className="btn-secondary ml-auto whitespace-nowrap max-sm:px-3" onClick={onClose}>
          {t('common.cancel')}
        </button>
        {/* 不用 disabled：禁用的按钮收不到悬停，气泡出不来 */}
        <button
          type="button"
          aria-disabled={!anyChecked || undefined}
          disabled={busy}
          onClick={save}
          className={`relative whitespace-nowrap max-sm:px-3 btn-primary ${anyChecked ? '' : 'cursor-not-allowed opacity-50'}`}
        >
          {t('common.save')}
          {!anyChecked && <HoverTip label={t('filter.required')} />}
        </button>
      </div>

      {/* 放在面板内：点遮罩取消时不连带关闭本弹窗 */}
      {pending?.picked.status === 'outside' && (
        <ConfirmDialog
          title={t('filter.chooseIn', { name: folderName(pending.root.path) })}
          message={t('filter.outside', { path: pending.picked.path, name: folderName(pending.root.path) })}
          confirmText={t('filter.reselect')}
          onConfirm={() => pick(pending.root)}
          onCancel={() => setPending(null)}
        />
      )}
      {pending?.picked.status === 'empty' && (
        <ConfirmDialog
          title={t('filter.noFiles')}
          message={t('filter.emptyReason')}
          confirmText={t('filter.add')}
          hideCancel
          extra={{ label: t('filter.reselect'), onClick: () => pick(pending.root) }}
          onConfirm={() => {
            add(pending.root, pending.picked)
            setPending(null)
          }}
          onCancel={() => setPending(null)}
        />
      )}
    </ModalFrame>
  )
}
