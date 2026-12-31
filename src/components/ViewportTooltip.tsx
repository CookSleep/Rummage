import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { TITLEBAR_HEIGHT } from '../lib/platform'
import { onDismissTooltips } from '../lib/tooltipDismiss'

interface Props {
  visible: boolean
  children: ReactNode
  className?: string
  /** 点到别处或打开弹窗而收起时调用，让触发方重置显示状态 */
  onDismiss?: () => void
}

/**
 * 说明气泡：挂在父元素上，放在父元素上方；上方放不下时放下方，两边都放不下时放在空间较大的一边，
 * 不超出视口、不压到标题栏。父元素被弹窗挡住时不显示，点到别处或打开弹窗（`dismissAllTooltips`）时收起，直到下一次显示；
 * 没有内容时不显示
 */
export default function ViewportTooltip({ visible, children, className = '', onDismiss }: Props) {
  const anchorRef = useRef<HTMLSpanElement>(null)
  const tooltipRef = useRef<HTMLDivElement>(null)
  const dismissRef = useRef(onDismiss)
  dismissRef.current = onDismiss
  const [position, setPosition] = useState<{ left: number; top: number; arrowLeft: number; placement: 'top' | 'bottom' } | null>(null)
  const [suppressed, setSuppressed] = useState(false)
  const hasContent = children !== null && children !== undefined && typeof children !== 'boolean' && (typeof children !== 'string' || children.trim() !== '')

  useEffect(() => {
    if (!visible || !hasContent) {
      setSuppressed(false)
      return
    }
    return onDismissTooltips(() => {
      setSuppressed(true)
      dismissRef.current?.()
    })
  }, [visible, hasContent])

  const shown = visible && hasContent && !suppressed

  useEffect(() => {
    if (!shown) return
    const hideIfOutside = (e: PointerEvent | TouchEvent) => {
      const target = e.target
      if (!(target instanceof Node)) return
      if (anchorRef.current?.parentElement?.contains(target) || tooltipRef.current?.contains(target)) return
      setSuppressed(true)
      dismissRef.current?.()
    }
    document.addEventListener('pointerdown', hideIfOutside, true)
    document.addEventListener('touchstart', hideIfOutside, true)
    return () => {
      document.removeEventListener('pointerdown', hideIfOutside, true)
      document.removeEventListener('touchstart', hideIfOutside, true)
    }
  }, [shown])

  useEffect(() => {
    if (!shown) {
      setPosition(null)
      return
    }
    const update = () => {
      const anchor = anchorRef.current?.parentElement
      const el = tooltipRef.current
      if (!anchor || !el) return
      const margin = 8
      const gap = 8
      const rect = anchor.getBoundingClientRect()
      // 父元素不可见，或中心点被弹窗等挡住
      const x = rect.left + rect.width / 2
      const y = rect.top + rect.height / 2
      const hit = document.elementFromPoint(x, y)
      if (!anchor.getClientRects().length || !hit || !anchor.contains(hit)) {
        setPosition(null)
        return
      }
      const tip = el.getBoundingClientRect()
      const maxLeft = Math.max(margin, window.innerWidth - tip.width - margin)
      const left = Math.min(Math.max(x - tip.width / 2, margin), maxLeft)
      const minTop = margin + TITLEBAR_HEIGHT
      const above = rect.top - gap - minTop
      const below = window.innerHeight - margin - rect.bottom - gap
      const placement = tip.height <= above || (tip.height > below && above >= below) ? 'top' : 'bottom'
      const raw = placement === 'top' ? rect.top - gap - tip.height : rect.bottom + gap
      const top = Math.min(Math.max(raw, minTop), Math.max(minTop, window.innerHeight - margin - tip.height))
      setPosition({ left, top, arrowLeft: x - left, placement })
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [shown, children])

  return (
    <>
      <span ref={anchorRef} className="hidden" aria-hidden />
      {shown && createPortal(
        <div
          ref={tooltipRef}
          className={`pointer-events-none fixed rounded-lg bg-gray-800 px-3 py-2 text-xs font-normal text-white shadow-lg ${className}`}
          style={{ left: position?.left ?? 0, top: position?.top ?? 0, visibility: position ? 'visible' : 'hidden', zIndex: 120 }}
        >
          {children}
          <div
            className={`absolute left-0 border-4 border-transparent ${position?.placement === 'bottom' ? 'bottom-full border-b-gray-800' : 'top-full border-t-gray-800'}`}
            style={{ left: position?.arrowLeft ?? 0, transform: 'translateX(-50%)' }}
          />
        </div>,
        document.body,
      )}
    </>
  )
}
