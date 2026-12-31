import { useEffect, useRef, type ReactNode } from 'react'
import { useTooltip } from '../hooks/useTooltip'
import ViewportTooltip from './ViewportTooltip'

/** 气泡里的长路径可换行 */
const WRAP_CLASS = 'max-w-[min(36rem,calc(100vw-16px))] whitespace-normal break-all'

/** 悬停、键盘聚焦或触屏长按时在上方显示文字说明的包装，用于只有图标的状态、标签 */
export default function Tip({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  const tooltip = useTooltip({ longPress: true })
  return (
    <span tabIndex={0} aria-label={label} {...tooltip.handlers} className={`relative inline-flex items-center outline-none ${className}`}>
      {children}
      <ViewportTooltip {...tooltip.tooltipProps} className="whitespace-nowrap">{label}</ViewportTooltip>
    </span>
  )
}

/**
 * 放在按钮、截断文字等元素内部，悬停或键盘聚焦该元素时显示说明气泡；不包一层元素，不影响定位与布局。
 * wrap 用于长路径，气泡可换行；hide 用于菜单展开等时暂不显示；longPress 时触屏长按也显示，
 * 长按松手后不再触发该元素的点击
 */
export function HoverTip({ label, wrap, hide, longPress }: { label: ReactNode; wrap?: boolean; hide?: boolean; longPress?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  const tooltip = useTooltip({ longPress })
  // 原生监听只在挂载时登记一次，事件处理每次渲染都取最新的
  const handlers = useRef(tooltip.handlers)
  handlers.current = tooltip.handlers

  useEffect(() => {
    const el = ref.current?.parentElement
    if (!el) return
    const h = () => handlers.current
    const listeners: [string, (e: never) => void, AddEventListenerOptions?][] = [
      ['mouseenter', () => h().onMouseEnter()],
      ['mouseleave', () => h().onMouseLeave()],
      ['focus', (e: FocusEvent) => h().onFocus(e)],
      ['blur', () => h().onBlur()],
      ['pointerdown', (e: PointerEvent) => h().onPointerDown(e)],
      ['click', () => h().onClick()],
      ['mousedown', (e: MouseEvent) => h().onMouseDownCapture(e), { capture: true }],
      ['click', (e: MouseEvent) => h().onClickCapture(e), { capture: true }],
      ['touchstart', (e: TouchEvent) => h().onTouchStart(e), { passive: true }],
      ['touchmove', (e: TouchEvent) => h().onTouchMove(e), { passive: true }],
      ['touchend', (e: TouchEvent) => h().onTouchEnd(e)],
      ['touchcancel', () => h().onTouchCancel()],
    ]
    for (const [type, fn, opts] of listeners) el.addEventListener(type, fn as EventListener, opts)
    return () => {
      for (const [type, fn, opts] of listeners) el.removeEventListener(type, fn as EventListener, opts)
    }
  }, [])

  return (
    <>
      <span ref={ref} className="hidden" aria-hidden />
      <ViewportTooltip visible={tooltip.visible && !hide} onDismiss={tooltip.dismiss} className={wrap ? WRAP_CLASS : 'whitespace-nowrap'}>{label}</ViewportTooltip>
    </>
  )
}
