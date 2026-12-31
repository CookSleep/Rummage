import { useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { getLanguage, t, useLanguage } from '../i18n'
import type { IndexStatus, PauseFor, PauseReason } from '../types'
import { useClickOutside } from '../hooks/useClickOutside'
import { errorMessage, formatIndexError } from '../lib/errors'
import { DROPDOWN_OPTION_CLASS } from '../lib/dropdown'
import { formatDuration, pad2 } from '../lib/format'
import { renderMessage } from './ConfirmDialog'
import { PauseIcon, WarningIcon } from './icons'
import { showToast } from './Toast'
import TooltipButton from './TooltipButton'

const PAUSE_TEXT: Record<PauseReason['type'], string> = {
  manual: 'index.manual',
  sleeping: 'index.sleeping',
  disk_low: 'index.diskLow',
  quota: 'index.quota',
  hot: 'index.hot',
  battery: 'index.battery',
  low_battery: 'index.lowBattery',
  screen_on: 'index.screenOn',
  fullscreen: 'index.fullscreen',
}

/** 可在“设置 → 资源”中调整的自动暂停原因与对应的参数 */
const ADJUST_PARAM: Partial<Record<PauseReason['type'], string>> = {
  disk_low: 'min_free_disk_gb',
  hot: 'pause_when_hot',
  battery: 'pause_on_battery',
  low_battery: 'pause_on_low_battery',
  screen_on: 'pause_when_screen_on',
  fullscreen: 'pause_on_fullscreen',
}

/** 与托盘菜单（src-tauri/src/tray.rs）的选项一致 */
const PAUSE_OPTIONS: { label: string; value: PauseFor }[] = [
  { label: 'index.hour', value: 'hour' },
  { label: 'index.tomorrow', value: 'tomorrow' },
  { label: 'index.manualResume', value: 'manual' },
]

/** 手动暂停何时恢复，时刻写法与托盘菜单（src-tauri/src/tray.rs 的 manual_text）一致；直到手动恢复时为空 */
function resumeText(until: number | null, now: Date) {
  if (until == null) return ''
  // 已到期、核心还没清除（每 5 秒判定一次）
  if (until <= now.getTime()) return t('index.soon')
  const date = new Date(until)
  const clock = getLanguage() === 'zh-CN'
    ? `${date.getHours()}:${pad2(date.getMinutes())}`
    : new Intl.DateTimeFormat(getLanguage(), { timeStyle: 'short' }).format(date)
  if (date.toDateString() === now.toDateString()) return t('index.resumeTime', { time: clock })
  const day = new Intl.DateTimeFormat(getLanguage(), { month: 'short', day: 'numeric' }).format(date)
  return t('index.resumeDate', { day, time: clock })
}

/** 进度条的比例；没有进度条时为空：建立索引中，或按新设置重建中 */
function progress(s: IndexStatus) {
  const r = s.round
  if (r && r.total > 0) return r.done / r.total
  if (s.rebuild) return s.rebuild.done / s.rebuild.total
  return null
}

/**
 * 索引未完成或语义检索不可用时的提示；没有需要说明的情况时为空。
 * `device`：原本要用的设备出了问题而改用的设备，或用户没选只用 CPU 却用 CPU 时的 CPU，及原因（`indexDevice`），
 * 写成“正在用「{设备}」建立索引（原因）”。自动暂停时并没有在算，只说暂停原因、不说设备，免得两个括号叠在一起
 */
export function indexHint(s: IndexStatus, now = new Date(), device: { name: string; why: string } | null = null) {
  // 本轮的进度由核心统一计算，与托盘、Android 的进度通知一致；有待处理的文件时才有
  const r = s.round
  if (s.state === 'no_model') return formatIndexError(s.errorReason, s.errorArgs, s.error) || t('index.noModel')
  if (s.state === 'error') return formatIndexError(s.errorReason, s.errorArgs, s.error) || t('index.unavailable')
  if (s.state === 'no_mmproj') return t('index.noMedia')
  if (s.paused?.type === 'manual') {
    const resume = resumeText(s.paused.until, now)
    if (!r) return t('index.paused', { resume })
    return t('index.pausedProgress', { done: r.done, total: r.total, resume })
  }
  const paused = s.paused ? t('common.parentheses', { value: t(PAUSE_TEXT[s.paused.type]) }) : s.slow ? t('index.slowed') : ''
  const eta = s.etaS != null ? t('index.eta', { time: formatDuration(s.etaS) }) : ''
  const used = s.paused ? null : device
  const by = used ? t('index.using', { device: used.name }) : ''
  const why = used ? t('common.parentheses', { value: used.why }) : ''
  if (r) return t('index.progress', { by, why, done: r.done, total: r.total, paused, eta })
  // 新文件都处理完后才重建；重建期间旧索引照常可搜
  const rb = s.rebuild
  if (!rb) return null
  return t('index.rebuilding', { by, why, done: rb.done, total: rb.total, paused, eta })
}

interface Props {
  status: IndexStatus | null
  /** 点击“N 个文件失败”；失败文件弹窗也由搜索页管理，提示换位置时不关掉 */
  onFailed: () => void
  /** 点击“调整”：自动暂停或发热放慢时打开“设置 → 资源”，并滚动到参数 `key` */
  onAdjust: (key: string) => void
  /** 放在窗口底部时，暂停菜单向上展开 */
  up?: boolean
  /** 见 `indexHint` */
  device?: { name: string; why: string } | null
}

export default function IndexHint({ status, onFailed, onAdjust, up = false, device = null }: Props) {
  useLanguage()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useClickOutside(menuRef, open, () => setOpen(false))

  const text = status && indexHint(status, new Date(), device)
  const failed = status?.failed ?? 0
  if (!status || (!text && !failed)) return null
  const ratio = progress(status)
  const running = ratio != null
  const manual = status.paused?.type === 'manual'
  // 缺模型、内容识别无法启动：需要用户处理，用提示框（与设置页的提示相同）
  const warn = status.state === 'no_model' || status.state === 'no_mmproj' || status.state === 'error'
  // 提示中写了暂停或放慢的原因时才有“调整”
  const adjust = !text || warn ? undefined : status.paused ? ADJUST_PARAM[status.paused.type] : status.slow ? 'slow_when_hot' : undefined

  // 暂停状态以核心为准，成功后由 core-event 中的 IndexProgress 更新
  const run = (cmd: string, args?: Record<string, unknown>) => {
    setOpen(false)
    setBusy(true)
    invoke(cmd, args)
      .catch((err) => {
        console.warn('Could not pause or resume indexing', err)
        showToast(errorMessage(err, t('common.failed')), 'error')
      })
      .finally(() => setBusy(false))
  }

  // 手动暂停时的“恢复”：有进度条时在进度条右端，没有时跟在文字这一行的右端
  const resume = (
    <button
      type="button"
      disabled={busy}
      onClick={() => run('resume_indexing')}
      className="flex-shrink-0 rounded-md px-1.5 py-0.5 text-xs text-tone-blue transition hover:bg-fill-hover disabled:opacity-50"
    >
      {t('index.resume')}
    </button>
  )

  return (
    <div className="px-1">
      {/* 有进度条时按钮在进度条右端，没有时跟在文字这一行的右端；没有文字（只剩失败文件）时居中。
          手机宽度下失败文件数单独一行，居中放在最上方 */}
      <div className={`flex items-center gap-2 max-sm:flex-wrap max-sm:gap-y-1 ${text ? '' : 'justify-center'}`}>
        {text && warn && (
          <div className="notice-box min-w-0 flex-1">
            <WarningIcon className="mt-px h-4 w-4 flex-shrink-0" />
            <span data-selectable-text>{renderMessage(text, 'font-semibold')}</span>
          </div>
        )}
        {text && !warn && <p className="min-w-0 flex-1 text-xs text-fg-faint">{text}</p>}
        {adjust && (
          <button
            type="button"
            onClick={() => onAdjust(adjust)}
            className="flex-shrink-0 text-xs text-tone-blue underline underline-offset-2 transition hover:text-blue-600 dark:hover:text-blue-300"
          >
            {t('index.adjust')}
          </button>
        )}
        {failed > 0 && (
          <button
            type="button"
            onClick={onFailed}
            className="flex-shrink-0 text-xs text-tone-blue transition max-sm:order-first max-sm:basis-full max-sm:text-center hover:text-blue-600 dark:hover:text-blue-300"
          >
            {t('index.failedCount', { count: failed })}
          </button>
        )}
        {!running && manual && resume}
      </div>
      {running && (
        <div className="mt-1.5 flex items-center gap-2">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-fill-hover">
            <div className="h-full rounded-full bg-blue-500/70 transition-all duration-200" style={{ width: `${ratio * 100}%` }} />
          </div>
          {manual ? (
            resume
          ) : (
            <div ref={menuRef} className="relative flex-shrink-0">
              <TooltipButton
                tooltip={t('index.pause')}
                hideTip={open}
                aria-haspopup="menu"
                aria-expanded={open}
                disabled={busy}
                onClick={() => setOpen(!open)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && open) {
                    e.stopPropagation()
                    setOpen(false)
                  }
                }}
                className="btn-icon flex rounded-md p-0.5"
              >
                <PauseIcon className="h-4 w-4" />
              </TooltipButton>
              {open && (
                <div
                  role="menu"
                  className={`popover-panel absolute right-0 z-50 w-max min-w-32 overflow-hidden rounded-xl ${up ? 'bottom-full mb-1.5 animate-dropdown-up' : 'top-full mt-1.5 animate-dropdown-down'}`}
                >
                  {PAUSE_OPTIONS.map((o) => (
                    <div
                      key={o.value}
                      role="menuitem"
                      onClick={() => run('pause_indexing', { until: o.value })}
                      className={`${DROPDOWN_OPTION_CLASS} cursor-pointer whitespace-nowrap text-fg-body hover:bg-fill`}
                    >
                      {t(o.label)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
