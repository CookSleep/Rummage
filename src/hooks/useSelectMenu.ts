import { useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { useClickOutside } from './useClickOutside'
import { useEscape } from './useEscape'
import { useMenuPlacement } from './useMenuPlacement'

interface Options {
  /** 选项数 */
  count: number
  disabled?: boolean
  /** 展开时键盘先停在哪一项（-1 为不停在任何一项）；`byKey` 为用 Enter 或空格展开 */
  startIndex: (byKey: boolean) => number
  /** 展开时按 Enter 或空格：处理键盘移到的那一项（可能为 -1），返回真时收起 */
  onEnter: (idx: number) => boolean
}

/**
 * 下拉菜单（Select、MultiSelect）共用的开关与键盘操作，触发器为原生按钮：点触发器切换，点外面收起；
 * 下方空间不够时向上展开（`useMenuPlacement`）。
 * 键盘：Tab 聚焦，Enter 或空格展开；展开后上下键移动，Enter 或空格交给 `onEnter`，Tab 收起。
 * 展开时登记为最上层（`useEscape`），Esc 与 Android 返回键只收起菜单，不连带关闭所在弹窗
 */
export function useSelectMenu({ count, disabled, startIndex, onEnter }: Options) {
  const [open, setOpen] = useState(false)
  // 键盘移动到的选项
  const [active, setActive] = useState(-1)
  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const { maxHeight, placement } = useMenuPlacement(open, triggerRef)

  useClickOutside(containerRef, open, () => setOpen(false))
  useEscape(() => setOpen(false), open)

  const triggerProps = {
    ref: triggerRef,
    type: 'button' as const,
    // 不用原生 disabled：禁用时仍要响应悬停与长按，显示不可用的原因（`tip`）
    tabIndex: disabled ? -1 : undefined,
    'aria-disabled': disabled || undefined,
    'aria-haspopup': 'listbox' as const,
    'aria-expanded': open,
    onClick: (e: MouseEvent) => {
      if (disabled) return
      e.preventDefault()
      e.stopPropagation()
      if (!open) setActive(startIndex(false))
      setOpen(!open)
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (disabled) return
      // 处理过的按键不再交给外层（搜索页的全局快捷键、设置弹窗的 Esc）
      const handled = () => {
        e.preventDefault()
        e.stopPropagation()
      }
      if (e.key === 'Enter' || e.key === ' ') {
        handled()
        if (!open) {
          setActive(startIndex(true))
          setOpen(true)
          return
        }
        if (onEnter(active)) setOpen(false)
        return
      }
      if (!open) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        handled()
        const step = e.key === 'ArrowDown' ? 1 : -1
        // 还没有停在任何一项时，下键从第一项、上键从最后一项开始
        setActive((a) => (a < 0 ? (step > 0 ? 0 : count - 1) : (a + step + count) % count))
      } else if (e.key === 'Tab') {
        setOpen(false)
      }
    },
  }

  /** 选项上的事件：鼠标移过时同步键盘位置；选项多到出现滚动条时，键盘移到的选项保持可见 */
  const optionProps = (idx: number) => ({
    onMouseMove: () => setActive(idx),
    ref: idx === active ? (el: HTMLDivElement | null) => el?.scrollIntoView({ block: 'nearest' }) : undefined,
  })

  return { open, setOpen, active, containerRef, triggerProps, optionProps, maxHeight, placement }
}
