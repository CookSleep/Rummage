import { useRef, useState } from 'react'
import { t, useLanguage } from '../i18n'
import { useClickOutside } from '../hooks/useClickOutside'
import { useEscape } from '../hooks/useEscape'
import { isReversed } from '../lib/filter'
import ViewportTooltip from './ViewportTooltip'

interface Props {
  /** 已设的起止日期（`YYYY-MM-DD`，空字符串表示不限） */
  from: string
  to: string
  onApply: (from: string, to: string) => void
  onClose: () => void
}

// color-scheme 跟随深浅色，原生日历随之切换
const INPUT_CLASS = 'w-full rounded-lg border border-transparent bg-fill px-2.5 py-1.5 text-xs text-fg-body outline-none transition [color-scheme:light_dark] focus-visible:ring-2 focus-visible:ring-blue-500/20'

/**
 * 修改时间“自定义”的弹出层：选择起止日期，可只填一端；起点晚于终点时气泡提示，不能确定。
 * 日期用原生 `<input type="date">`：WebView2 与 Android WebView 自带日历，
 * 按 `color-scheme` 跟随深浅色，不必自己画日历。点外面或 Esc 收起
 */
export default function DateRangePopover({ from, to, onApply, onClose }: Props) {
  useLanguage()
  const [start, setStart] = useState(from)
  const [end, setEnd] = useState(to)
  const ref = useRef<HTMLDivElement>(null)
  const reversed = isReversed(start, end)

  // 返回键由 useEscape 登记，这里不再登记一层
  useClickOutside(ref, true, onClose, false)
  useEscape(onClose)

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={t('filter.customTime')}
      className="popover-panel absolute right-0 top-full z-50 mt-1.5 w-56 animate-dropdown-down rounded-xl p-3"
    >
      <label className="block text-xs text-fg-muted">
        {t('filter.start')}
        <input type="date" value={start} max={end || undefined} onChange={(e) => setStart(e.target.value)} className={`mt-1 ${INPUT_CLASS}`} />
      </label>
      <label className="mt-2 block text-xs text-fg-muted">
        {t('filter.end')}
        <span className="relative mt-1 block">
          <input type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} className={INPUT_CLASS} />
          <ViewportTooltip visible={reversed} className="whitespace-nowrap">{t('filter.reversed')}</ViewportTooltip>
        </span>
      </label>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={onClose} className="btn-secondary btn-sm flex-1">
          {t('common.cancel')}
        </button>
        <button type="button" disabled={reversed || (!start && !end)} onClick={() => onApply(start, end)} className="btn-primary btn-sm flex-1 shadow-sm">
          {t('common.confirm')}
        </button>
      </div>
    </div>
  )
}
