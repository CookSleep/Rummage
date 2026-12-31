import { useCallback, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage } from '../../i18n'
import type { CoreStatus, ParamDef, StorageInfo } from '../../types'
import { errorMessage } from '../../lib/errors'
import { formatSize } from '../../lib/format'
import { isAndroid } from '../../lib/platform'
import { CARD_ROW, ROW_ACTIONS, ROW_ICON_TILE, ROW_LONG_TEXT, SECTION_TITLE } from '../../lib/uiClasses'
import ChangeDataDirButton from '../ChangeDataDirButton'
import ConfirmDialog from '../ConfirmDialog'
import CoreStatusNotice from '../CoreStatusNotice'
import { FolderIcon, TrashIcon } from '../icons'
import LoadError from '../LoadError'
import TruncatedText from '../TruncatedText'
import PathText from '../PathText'
import { showToast } from '../Toast'
import ConfigSection from './ConfigSection'

/** 占用的各部分，固定顺序；颜色在浅色与深色模式下都取柔和的中间色 */
const PARTS: { key: keyof Omit<StorageInfo, 'dataDir'>; label: string; color: string }[] = [
  { key: 'models', label: 'data.models', color: 'bg-blue-400 dark:bg-blue-400/80' },
  { key: 'db', label: 'data.database', color: 'bg-violet-400 dark:bg-violet-400/80' },
  { key: 'thumbs', label: 'data.thumbnails', color: 'bg-teal-400 dark:bg-teal-400/80' },
  { key: 'logs', label: 'data.logs', color: 'bg-amber-400 dark:bg-amber-400/80' },
  { key: 'other', label: 'data.other', color: 'bg-gray-300 dark:bg-gray-500' },
]

const PLACEHOLDER = 'animate-pulse rounded bg-fill-hover'

/**
 * “数据”页：数据目录（打开、更改位置）、各部分的空间占用、配置的导出与导入（`ConfigSection`）与清空索引。
 * 更改位置的目录由 Rust 侧的对话框选择，确认后重启，下次启动时迁移并显示进度。
 * 配置与清空索引要用后台服务，不可用（`offline`）时这两个分区只显示它的状态。
 * Android 上数据目录是应用私有目录，其他应用打不开，也不能更改，不显示这两个按钮
 */
export default function DataTab({ defs, offline, coreStatus }: { defs: ParamDef[]; offline: boolean; coreStatus: CoreStatus }) {
  useLanguage()
  const [info, setInfo] = useState<StorageInfo | null>(null)
  const [loadError, setLoadError] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const [clearing, setClearing] = useState(false)

  const load = useCallback(() => {
    invoke<StorageInfo>('storage_info')
      .then((i) => {
        setInfo(i)
        setLoadError('')
      })
      .catch((err) => {
        console.warn('Could not measure disk usage', err)
        setLoadError(errorMessage(err, t('data.usageFailed')))
      })
  }, [])

  useEffect(load, [load])

  const open = () => {
    invoke('open_data_dir').catch((err) => {
      console.warn('Could not open data folder', err)
      showToast(errorMessage(err, t('data.openFailed')), 'error')
    })
  }

  const clearIndex = () => {
    setConfirmClear(false)
    setClearing(true)
    invoke('clear_index')
      .then(() => {
        showToast(t('data.cleared'), 'success')
        load()
      })
      .catch((err) => {
        console.warn('Could not clear index', err)
        showToast(errorMessage(err, t('data.clearFailed')), 'error')
      })
      .finally(() => setClearing(false))
  }

  const total = info ? PARTS.reduce((sum, p) => sum + info[p.key], 0) : 0

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h4 className={SECTION_TITLE}>{t('data.folder')}</h4>
        <div className="card">
          <div className={CARD_ROW}>
            <span className={`${ROW_ICON_TILE} icon-tile`}>
              <FolderIcon className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              {info ? (
                <TruncatedText text={info.dataDir} selectable className={`block text-sm text-fg ${ROW_LONG_TEXT}`}>
                  <PathText path={info.dataDir} />
                </TruncatedText>
              ) : (
                // 外层与文字行高相同，加载前后高度不变
                <span className="flex h-5 items-center">
                  <span className={`h-4 w-48 max-w-full ${PLACEHOLDER}`} />
                </span>
              )}
              {info ? (
                <span className="mt-0.5 block text-xs text-fg-muted">{t('failures.total')} {formatSize(total)}</span>
              ) : (
                <span className="mt-0.5 flex h-4 items-center">
                  <span className={`h-3 w-16 ${PLACEHOLDER}`} />
                </span>
              )}
            </span>
            {!isAndroid && (
              <span className={`gap-1.5 ${ROW_ACTIONS}`}>
                <button type="button" className="btn-raised" disabled={!info} onClick={open}>
                  {t('common.open')}
                </button>
                <ChangeDataDirButton label={t('data.change')} className="btn-raised" disabled={!info} />
              </span>
            )}
          </div>
        </div>
        {loadError && <LoadError message={loadError} onRetry={load} />}
      </section>

      <section className="space-y-3">
        <h4 className={SECTION_TITLE}>{t('data.usage')}</h4>
        <div className="card">
          <div className="px-4 py-3.5">
            <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-fill-hover">
              {info &&
                total > 0 &&
                PARTS.filter((p) => info[p.key] > 0).map((p) => (
                  <span key={p.key} className={`h-full min-w-[2px] ${p.color}`} style={{ width: `${(info[p.key] / total) * 100}%` }} />
                ))}
            </div>
          </div>
          {PARTS.map((p) => (
            <div key={p.key} className="flex items-center gap-2.5 px-4 py-2.5">
              <span className={`h-2 w-2 flex-shrink-0 rounded-full ${p.color}`} />
              <span className="flex-1 text-sm text-fg-secondary">{t(p.label)}</span>
              {info ? (
                <span className="text-xs tabular-nums text-fg-muted">{formatSize(info[p.key])}</span>
              ) : (
                <span className={`h-3 w-12 ${PLACEHOLDER}`} />
              )}
            </div>
          ))}
        </div>
      </section>

      <ConfigSection defs={defs} offline={offline} coreStatus={coreStatus} />

      <section className="space-y-3">
        <h4 className={SECTION_TITLE}>{t('results.index')}</h4>
        {offline ? <CoreStatusNotice status={coreStatus} className="py-6" /> : (
          <div className="card">
            <div className={CARD_ROW}>
              <span className={`${ROW_ICON_TILE} icon-tile`}>
                <TrashIcon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-fg">{t('data.clearIndex')}</span>
                <span className="mt-0.5 block text-xs text-fg-muted">{t('data.clearHint')}</span>
              </span>
              <span className={ROW_ACTIONS}>
                <button type="button" className="btn-raised-danger" disabled={clearing} onClick={() => setConfirmClear(true)}>
                  {clearing ? t('data.clearingNow') : t('data.clear')}
                </button>
              </span>
            </div>
          </div>
        )}
      </section>

      {confirmClear && (
        <ConfirmDialog
          title={t('data.clearIndex')}
          message={t('data.clearMessage')}
          confirmText={t('data.clear')}
          danger
          onConfirm={clearIndex}
          onCancel={() => setConfirmClear(false)}
        />
      )}
    </div>
  )
}
