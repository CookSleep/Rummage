import { useEffect, useRef } from 'react'
import { dismissAllTooltips } from '../lib/tooltipDismiss'
import { useBackLayer } from './useBackLayer'
import { useEscape } from './useEscape'

/** 正在锁定页面滚动的层数：最后一层解除时才恢复 */
let locks = 0

/**
 * 锁定文档滚动（页面在文档上滚动，锁 html 而不是 body），返回解除的函数。
 * 按层数计数：弹窗、窄窗口的详情页可能叠在一起，先关的不会把还开着的那层解锁
 */
export function lockScroll() {
  if (locks++ === 0) document.documentElement.style.overflow = 'hidden'
  let released = false
  return () => {
    if (released) return
    released = true
    if (--locks === 0) document.documentElement.style.overflow = ''
  }
}

interface Options {
  /** 为否时不处理 Esc 与返回键（如上面又打开了确认框，由它处理） */
  enabled?: boolean
  /**
   * 在冒泡阶段处理 Esc：弹窗内的输入框、候选列表等自己处理 Esc 并阻止传播时不关闭弹窗（设置）。
   * 默认在捕获阶段处理，只关闭最上层（`useEscape`）
   */
  bubble?: boolean
}

/**
 * 弹窗共用的行为：Esc 与 Android 返回键关闭，打开时收起所有说明气泡，并锁定背后页面的滚动
 */
export function useModalLayer(onClose: () => void, { enabled = true, bubble = false }: Options = {}) {
  const ref = useRef(onClose)
  ref.current = onClose
  useEscape(() => ref.current(), enabled && !bubble)
  useBackLayer(() => ref.current(), enabled && bubble)

  useEffect(() => {
    if (!enabled || !bubble) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      ref.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled, bubble])

  useEffect(() => {
    dismissAllTooltips()
    return lockScroll()
  }, [])
}
