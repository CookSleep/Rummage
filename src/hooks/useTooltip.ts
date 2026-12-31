import { useCallback, useEffect, useRef, useState } from 'react'
import { onDismissTooltips } from '../lib/tooltipDismiss'
import { useLongPress } from './useLongPress'

interface Options {
  /** 显示前检查，返回否时不显示，如文字没有被截断 */
  enabled?: () => boolean
  /** 触屏长按也显示，松手后不再触发元素的点击 */
  longPress?: boolean
  /** 点击时显示（不可用的按钮说明原因）；否则点击收起 */
  showOnClick?: boolean
}

/** 鼠标悬停时显示；键盘只在 :focus-visible 时显示，鼠标点击带来的聚焦不显示 */
function focusVisible(target: EventTarget | null) {
  return target instanceof Element && target.matches(':focus-visible')
}

/**
 * 说明气泡的显示状态与触发事件：悬停、键盘聚焦、可选的触屏长按与点击。
 * `handlers` 挂在触发元素上，`tooltipProps` 交给 `ViewportTooltip`，气泡被点到别处或弹窗收起时同步重置
 */
export function useTooltip(opts: Options = {}) {
  const optsRef = useRef(opts)
  optsRef.current = opts
  const [visible, setVisible] = useState(false)
  const longPress = useLongPress()
  // 触屏轻点后浏览器会补发 mouseenter，点击时据此收起
  const touched = useRef(false)

  const show = useCallback(() => {
    if (optsRef.current.enabled?.() === false) return
    setVisible(true)
  }, [])

  const hide = useCallback(() => setVisible(false), [])

  const dismiss = useCallback(() => {
    longPress.cancel()
    setVisible(false)
  }, [longPress.cancel])

  // 打开弹窗时也取消尚未触发的长按
  useEffect(() => onDismissTooltips(dismiss), [dismiss])

  const press = longPress.bind(show, { shouldIgnore: () => optsRef.current.longPress !== true, onCancel: hide })

  const handlers = {
    ...press,
    onMouseEnter: show,
    onMouseLeave: hide,
    onFocus: (e: { currentTarget: EventTarget | null }) => {
      if (focusVisible(e.currentTarget)) show()
    },
    onBlur: hide,
    onPointerDown: (e: { pointerType: string }) => {
      touched.current = e.pointerType === 'touch'
    },
    onClick: () => {
      if (optsRef.current.showOnClick) {
        longPress.clearTimer()
        show()
        return
      }
      // 鼠标点击按钮时气泡留着，直到移开；触屏轻点后收起
      if (touched.current) dismiss()
    },
  }

  return { visible, show, hide, dismiss, handlers, tooltipProps: { visible, onDismiss: dismiss } }
}
