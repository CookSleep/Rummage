import { useCallback, useEffect, useRef } from 'react'

/** 触屏长按多久触发（毫秒） */
const LONG_PRESS_MS = 500
/** 手指移动超过这个距离（像素）就当作滑动，不再触发 */
const MOVE_THRESHOLD = 10
/** 长按松手后浏览器可能补发 mousedown / click，这段时间内拦下 */
const COMPAT_CLICK_SUPPRESS_MS = 450

/** React 合成事件与原生事件都满足的最小结构，`HoverTip` 直接挂原生监听时也能复用 */
interface PressEvent {
  target: EventTarget | null
  cancelable: boolean
  preventDefault(): void
}

interface TouchLike extends PressEvent {
  touches: ArrayLike<{ clientX: number; clientY: number }>
}

interface ClickLike extends PressEvent {
  stopPropagation(): void
}

interface BindOptions {
  /** 返回真时这次按下不计时，如按钮不需要气泡 */
  shouldIgnore?: (target: EventTarget | null) => boolean
  /** 移动或触摸中断时调用，通常收起气泡 */
  onCancel?: () => void
}

/**
 * 触屏长按：计时触发，移动或中断时取消；触发后拦下松手时补发的 mousedown / click，
 * 长按查看说明不会同时点下元素本身
 */
export function useLongPress() {
  const timer = useRef<number | undefined>(undefined)
  const start = useRef<{ x: number; y: number } | null>(null)
  const triggered = useRef(false)
  const suppressUntil = useRef(0)

  const clearTimer = useCallback(() => {
    start.current = null
    window.clearTimeout(timer.current)
    timer.current = undefined
  }, [])

  const cancel = useCallback(() => {
    clearTimer()
    triggered.current = false
    suppressUntil.current = 0
  }, [clearTimer])

  useEffect(() => clearTimer, [clearTimer])

  const bind = useCallback((onTrigger: () => void, opts: BindOptions = {}) => {
    const suppress = (e: ClickLike) => {
      if (Date.now() >= suppressUntil.current) return false
      e.preventDefault()
      e.stopPropagation()
      return true
    }
    return {
      onMouseDownCapture: (e: ClickLike) => {
        suppress(e)
      },
      onClickCapture: (e: ClickLike) => {
        if (suppress(e)) suppressUntil.current = 0
      },
      onTouchStart: (e: TouchLike) => {
        clearTimer()
        triggered.current = false
        suppressUntil.current = 0
        if (opts.shouldIgnore?.(e.target)) return
        const touch = e.touches[0]
        start.current = touch ? { x: touch.clientX, y: touch.clientY } : null
        timer.current = window.setTimeout(() => {
          timer.current = undefined
          triggered.current = true
          onTrigger()
        }, LONG_PRESS_MS)
      },
      onTouchMove: (e: TouchLike) => {
        if (timer.current === undefined) return
        const touch = e.touches[0]
        const from = start.current
        if (touch && from && Math.hypot(touch.clientX - from.x, touch.clientY - from.y) <= MOVE_THRESHOLD) return
        clearTimer()
        opts.onCancel?.()
      },
      onTouchEnd: (e: PressEvent) => {
        clearTimer()
        if (triggered.current) {
          if (e.cancelable) e.preventDefault()
          suppressUntil.current = Date.now() + COMPAT_CLICK_SUPPRESS_MS
        }
        triggered.current = false
      },
      onTouchCancel: () => {
        cancel()
        opts.onCancel?.()
      },
    }
  }, [cancel, clearTimer])

  return { bind, clearTimer, cancel }
}
