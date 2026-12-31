import type { CSSProperties, ReactNode } from 'react'
import { useSelectMenu } from '../hooks/useSelectMenu'
import { DROPDOWN_OPTION_CLASS, DROPDOWN_PANEL_CLASS, DROPDOWN_SCROLL_CLASS, DROPDOWN_SELECTED_CLASS } from '../lib/dropdown'
import { ChevronDownIcon } from './icons'
import { HoverTip } from './Tip'
import TooltipButton from './TooltipButton'

interface Option<T> {
  label: string
  value: T
  /** 选项文字的样式，如用对应字体渲染字体名 */
  style?: CSSProperties
  /** 选中时触发器上显示的文字，默认同 `label` */
  display?: string
  /** 选项右侧的图标按钮；点击后收起菜单 */
  action?: { label: string; icon: ReactNode; onClick: () => void }
}

interface Props<T> {
  value: T
  onChange: (value: T) => void
  options: Option<T>[]
  disabled?: boolean
  className?: string
  /** 触发器的无障碍名称 */
  label?: string
  /** 触发器的说明气泡，如不可用的原因；悬停或触屏长按时显示 */
  tip?: string
}

export const SELECT_CLASS =
  'w-full rounded-xl border border-transparent bg-fill px-3 py-1.5 text-xs text-fg-body outline-none transition-all duration-200 hover:bg-fill-hover focus-visible:ring-2 focus-visible:ring-blue-500/20'

/**
 * 下拉选择，开关与键盘操作见 `useSelectMenu`。
 * 宽度按最长的选项自适应：每个选项在触发器的同一格中放一个零高度的占位，文字由伪元素给出（`data-sizer`），
 * 不进入 `textContent` 与无障碍名称；外层给了宽度时填满外层
 */
export default function Select<T extends string | number>({ value, onChange, options, disabled, className = SELECT_CLASS, label, tip }: Props<T>) {
  const selectedIdx = options.findIndex((o) => o.value === value)
  const selected = options[selectedIdx]
  const menu = useSelectMenu({
    count: options.length,
    disabled,
    startIndex: () => selectedIdx,
    onEnter: (idx) => {
      if (options[idx]) onChange(options[idx].value)
      return true
    },
  })

  return (
    <div ref={menu.containerRef} className="relative w-full">
      <button
        {...menu.triggerProps}
        aria-label={label}
        className={`flex w-full cursor-pointer select-none items-center justify-between gap-1 text-left ${className} ${disabled ? '!cursor-not-allowed !bg-fill !opacity-50' : ''}`}
      >
        <span className="grid min-w-0">
          <span className="col-start-1 row-start-1 truncate" style={selected?.style}>
            {selected ? (selected.display ?? selected.label) : value}
          </span>
          {options.map((o) => (
            <span
              key={o.value}
              aria-hidden
              data-sizer={o.display ?? o.label}
              className="pointer-events-none invisible col-start-1 row-start-1 h-0 overflow-hidden whitespace-nowrap after:content-[attr(data-sizer)]"
              style={o.style}
            />
          ))}
        </span>
        <ChevronDownIcon className={`h-3.5 w-3.5 flex-shrink-0 text-fg-faint transition-transform duration-200 ${menu.open ? 'rotate-180' : ''}`} />
        {tip && <HoverTip label={tip} hide={menu.open} longPress />}
      </button>

      {menu.open && (
        <div
          className={`absolute z-50 w-full ${DROPDOWN_PANEL_CLASS} ${menu.placement === 'top' ? 'bottom-full mb-1.5 animate-dropdown-up' : 'top-full mt-1.5 animate-dropdown-down'}`}
          style={{ maxHeight: menu.maxHeight }}
        >
          <div role="listbox" className={DROPDOWN_SCROLL_CLASS}>
            {options.map((o, i) => (
              <div
                key={o.value}
                role="option"
                aria-selected={o.value === value}
                onClick={(e) => {
                  e.preventDefault()
                  onChange(o.value)
                  menu.setOpen(false)
                }}
                {...menu.optionProps(i)}
                className={`${DROPDOWN_OPTION_CLASS} cursor-pointer ${o.value === value ? DROPDOWN_SELECTED_CLASS : `text-fg-body hover:bg-fill ${i === menu.active ? 'bg-fill' : ''}`}`}
              >
                <span className="min-w-0 truncate" style={o.style}>{o.label}</span>
                {o.action && (
                  <TooltipButton
                    tooltip={o.action.label}
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      o.action?.onClick()
                      menu.setOpen(false)
                    }}
                    className="btn-icon relative -my-1 -mr-1.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md"
                  >
                    {o.action.icon}
                  </TooltipButton>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
