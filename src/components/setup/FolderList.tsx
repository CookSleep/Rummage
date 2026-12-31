import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage } from '../../i18n'
import type { AddedRoot, RootInfo } from '../../types'
import { errorMessage } from '../../lib/errors'
import { isAndroid } from '../../lib/platform'
import { CARD_ROW, CARD_ROW_HOVER, ROW_ACTIONS, ROW_ICON_TILE, ROW_LONG_TEXT } from '../../lib/uiClasses'
import { useCoreEvent } from '../../hooks/useCoreEvent'
import { useStorageAccess } from '../../hooks/useStorageAccess'
import ConfirmDialog from '../ConfirmDialog'
import LoadError from '../LoadError'
import PathText from '../PathText'
import { CloseIcon, FilterIcon, FolderIcon, PlusIcon, WarningIcon } from '../icons'
import { HoverTip } from '../Tip'
import TruncatedText from '../TruncatedText'
import { showToast } from '../Toast'

/** Android 上可一键添加的手机存储中的文件夹，与 src-tauri/src/setup.rs 的 `COMMON_ROOTS` 一致 */
const COMMON_ROOTS = ['DCIM', 'Pictures', 'Download', 'Documents']

/** 主存储（`/storage/emulated/<用户>`）下的一级文件夹，取出文件夹名 */
const STORAGE_CHILD = /^\/storage\/emulated\/\d+\/([^/]+)\/?$/

interface Props {
  onCount?: (n: number) => void
  /** 设置页中用分区标题，引导中用步骤标题 */
  section?: boolean
  /** 文件夹行内的附加编辑（设置页的排除规则）：`label` 是行尾入口的文字，`panel` 是展开后的编辑区 */
  editor?: {
    label: (root: RootInfo) => string
    panel: (root: RootInfo, close: () => void, reload: () => void) => ReactNode
  }
}

/**
 * 第 1 步：选择要索引的文件夹。文件夹由 Rust 侧的系统对话框选择后直接交给核心（前端不提交路径），
 * 添加后核心立即统计文件，统计完之前（`scanning`）显示“正在统计文件”，扫描结束（`ScanProgress` 的 `done`）时刷新；命令行或 MCP 增删、修改文件夹（`RootsChanged`）时刷新列表。
 * 设置页的“文件夹”也用它。
 * Android 上读取文件需要“所有文件访问”权限：未授权时在列表上方提示前往授权，并禁用添加；已授权时可一键添加常用文件夹。
 * 本项目不面向全盘索引：添加处一直提示只添加需要的文件夹；添加的是整个磁盘或存储时弹窗建议移除。
 * 不能添加时弹窗说明原因，移除失败用胶囊通知
 */
export default function FolderList({ onCount, section, editor }: Props) {
  useLanguage()
  const storage = useStorageAccess()
  const [roots, setRoots] = useState<RootInfo[] | null>(null)
  // 不能添加的原因
  const [addError, setAddError] = useState('')
  const [loadError, setLoadError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  // 等待确认移除的文件夹
  const [removing, setRemoving] = useState<RootInfo | null>(null)
  // 展开了附加编辑的文件夹
  const [editing, setEditing] = useState<number | null>(null)
  // 刚添加的整个磁盘或存储，等用户决定是否移除
  const [wholeDrive, setWholeDrive] = useState<AddedRoot | null>(null)

  const load = useCallback(() => {
    invoke<RootInfo[]>('list_roots')
      .then((list) => {
        setRoots(list)
        setLoadError(null)
        onCount?.(list.length)
      })
      .catch((err) => {
        console.warn('Could not read folder list', err)
        setLoadError(err ?? new Error(''))
      })
  }, [onCount])

  useEffect(() => {
    load()
  }, [load])

  useCoreEvent((ev) => {
    if (ev.type === 'RootsChanged' || (ev.type === 'ScanProgress' && ev.done)) load()
  })

  // 添加期间列表不可操作：选择器关闭、页面重新可见时，以及点击页面任意处时，用胶囊通知说明原因。
  // 可见后稍等再提示，取消选择时请求很快结束，不会闪出提示
  useEffect(() => {
    if (!busy) return
    const hint = () => showToast(t('folders.adding'))
    let timer: ReturnType<typeof setTimeout> | undefined
    const onVisible = () => {
      if (document.visibilityState === 'visible') timer = setTimeout(hint, 300)
    }
    document.addEventListener('pointerdown', hint)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('pointerdown', hint)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [busy])

  const add = () => {
    setBusy(true)
    invoke<AddedRoot | null>('add_root')
      .then((added) => {
        if (!added) return
        load()
        if (added.wholeDrive) setWholeDrive(added)
      })
      .catch((err) => {
        console.warn('Could not add folder', err)
        setAddError(errorMessage(err, t('folders.addFailed')))
      })
      .finally(() => setBusy(false))
  }

  const addCommon = (name: string) => {
    setBusy(true)
    invoke('add_common_root', { name })
      .then(load)
      .catch((err) => {
        console.warn('Could not add folder', err)
        setAddError(errorMessage(err, t('folders.addFailed')))
      })
      .finally(() => setBusy(false))
  }

  const addedCommon = new Set(roots?.map((r) => STORAGE_CHILD.exec(r.path)?.[1]))

  const remove = (id: number) => {
    invoke('remove_root', { id })
      .then(load)
      .catch((err) => {
        console.warn('Could not remove folder', err)
        showToast(errorMessage(err, t('folders.removeFailed')), 'error')
      })
  }

  return (
    <div>
      {section ? (
        <>
          <h4 className="text-sm font-bold text-fg">{t('common.folders')}</h4>
          <p className="mt-1 text-xs text-fg-muted">{t('folders.readOnly')}</p>
        </>
      ) : (
        <>
          <h2 className="text-base font-bold text-fg">{t('filter.select')}</h2>
          <p className="mt-1 text-sm text-fg-muted">{t('folders.readOnly')}</p>
        </>
      )}

      {storage.granted === false && (
        <div className="mt-4 flex items-center gap-3 rounded-2xl bg-tint-amber px-4 py-3 max-sm:flex-wrap">
          <WarningIcon className="h-4 w-4 shrink-0 text-tone-amber max-sm:self-start max-sm:mt-0.5" />
          <span className="min-w-0 flex-1 max-sm:basis-[calc(100%-1.75rem)]">
            <span className="block text-sm font-medium text-amber-800 dark:text-amber-300">{t('folders.permission')}</span>
            <span className="mt-0.5 block text-xs text-amber-700 dark:text-amber-400/90">{t('folders.permissionHint')}</span>
          </span>
          <button type="button" onClick={storage.request} className="btn-primary btn-sm shrink-0 max-sm:ml-7 shadow-sm">
            {t('folders.grant')}
          </button>
        </div>
      )}

      <div className="card mt-4">
        {roots?.map((r) => (
          <div key={r.id}>
            <div className={CARD_ROW}>
              <span className={`${ROW_ICON_TILE} icon-tile`}>
                <FolderIcon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <TruncatedText text={r.path} selectable className={`block text-sm text-fg ${ROW_LONG_TEXT}`}>
                  <PathText path={r.path} />
                </TruncatedText>
                <span className={`mt-0.5 block text-xs ${r.offline ? 'text-tone-amber' : 'text-fg-muted'}`}>
                  {r.missing ? t('common.folderMissing') : r.offline ? t('common.offline') : r.scanning ? t('onboarding.counting') : t('folders.files', { count: r.files })}
                </span>
              </span>
              {/* 只有移除按钮时留在行尾，手机宽度下也不另起一行 */}
              <span className={`gap-3 ${editor ? ROW_ACTIONS : 'flex shrink-0 items-center'}`}>
                {editor && (
                  <button
                    type="button"
                    onClick={() => setEditing(editing === r.id ? null : r.id)}
                    aria-expanded={editing === r.id}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-xs transition hover:bg-fill-hover hover:text-fg-secondary ${editing === r.id ? 'bg-fill-hover text-fg-secondary' : 'text-fg-faint'}`}
                  >
                    <FilterIcon className="h-3.5 w-3.5" />
                    {editor.label(r)}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setRemoving(r)}
                  aria-label={t('folders.remove')}
                  className="btn-icon shrink-0 p-1.5"
                >
                  <CloseIcon className="h-4 w-4" />
                  <HoverTip label={t('folders.removeHint')} />
                </button>
              </span>
            </div>
            {editor && editing === r.id && <div className="px-4 pb-4">{editor.panel(r, () => setEditing(null), load)}</div>}
          </div>
        ))}
        <button type="button" disabled={busy || !storage.granted} onClick={add} className={`${CARD_ROW} ${CARD_ROW_HOVER}`}>
          <span className="icon-tile">
            <PlusIcon className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm text-fg-body">{t('folders.add')}</span>
            <span className="mt-0.5 block text-xs text-fg-muted">{roots && !roots.length ? t('folders.empty') : ''}{t('folders.choose', { scope: isAndroid ? t('folders.storage') : t('folders.drive') })}</span>
          </span>
        </button>
        {isAndroid && storage.granted && (
          <div className={`${CARD_ROW} flex-wrap`}>
            <span className="text-xs text-fg-muted">{t('folders.quick')}</span>
            {COMMON_ROOTS.map((name) => (
              <button key={name} type="button" disabled={busy || addedCommon.has(name)} onClick={() => addCommon(name)} className="btn-raised">
                {name}
              </button>
            ))}
            <span className="basis-full text-xs text-fg-faint">{t('folders.picker')}</span>
          </div>
        )}
      </div>
      {loadError !== null && <LoadError message={errorMessage(loadError, t('folders.loadFailed'))} onRetry={load} className="mt-2" />}
      {addError && (
        <ConfirmDialog
          title={t('folders.cannotAdd')}
          message={addError}
          confirmText={t('common.gotIt')}
          hideCancel
          onConfirm={() => setAddError('')}
          onCancel={() => setAddError('')}
        />
      )}
      {removing && (
        <ConfirmDialog
          title={t('folders.remove')}
          message={t('folders.confirm', { path: removing.path })}
          confirmText={t('agent.remove')}
          danger
          onConfirm={() => {
            remove(removing.id)
            setRemoving(null)
          }}
          onCancel={() => setRemoving(null)}
        />
      )}
      {wholeDrive && (
        <ConfirmDialog
          title={t('folders.selection')}
          message={t('folders.whole', { path: wholeDrive.path, scope: isAndroid ? t('folders.storage') : t('folders.drive') })}
          confirmText={t('agent.remove')}
          danger
          hideCancel
          extra={{ label: t('folders.keep'), onClick: () => setWholeDrive(null) }}
          onConfirm={() => {
            remove(wholeDrive.id)
            setWholeDrive(null)
          }}
          onCancel={() => setWholeDrive(null)}
        />
      )}
    </div>
  )
}
