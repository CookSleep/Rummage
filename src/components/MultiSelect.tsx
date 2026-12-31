import { t } from '../i18n'
import { useSelectMenu } from '../hooks/useSelectMenu'
import { DROPDOWN_OPTION_CLASS, DROPDOWN_PANEL_CLASS, DROPDOWN_SCROLL_CLASS } from '../lib/dropdown'
import { CheckIcon, ChevronDownIcon } from './icons'
import { SELECT_CLASS } from './Select'
import { HoverTip } from './Tip'

interface Option<T> {
  label: string
  value: T
  /** 悬停时的气泡，如文件夹的完整路径 */
  tip?: string
}

interface Props<T> {
  /** 已勾选的值，至少一项 */
  values: T[]
  onChange: (values: T[]) => void
  options: Option<T>[]
  /** 触发器的无障碍名称 */
  label: string
  /** 全部勾选时的摘要，如“全部类型” */
  allText: string
  /** 勾选多项时的量词，如“种类型”显示为“4 种类型” */
  unit: string
  /** 触发器的说明气泡，悬停或触屏长按时显示 */
  tip?: string
  /** 不可展开；说明放在 `tip` 中，悬停或触屏点按时显示 */
  disabled?: boolean
}

/**
 * 摘要：全部勾选时为 `allText`；勾选一两项时列出名称；只少一项时为“不含某某”；其余为“N 种类型”。
 * 选项少于 4 个时“只少一项”就是勾选一两项，按列出名称处理
 */
export function summary(labels: string[], checked: string[], allText: string, unit: string) {
  if (checked.length === labels.length) return allText
  if (checked.length <= 2) return checked.join(t('common.separator'))
  if (checked.length === labels.length - 1) return t('filter.except', { label: labels.find((l) => !checked.includes(l)) })
  return `${checked.length} ${unit}`
}

/**
 * 可多选的下拉菜单，外观同 `Select`：点选一项时切换勾选、菜单不收起，最后一个勾选的不能取消。
 * 开关与键盘操作见 `useSelectMenu`，展开后 Enter 或空格切换勾选
 */
export default function MultiSelect<T extends string | number>({ values, onChange, options, label, allText, unit, tip, disabled }: Props<T>) {
  const checkedLabels = options.filter((o) => values.includes(o.value)).map((o) => o.label)
  const text = summary(options.map((o) => o.label), checkedLabels, allText, unit)

  // 按选项顺序给出结果，与勾选的先后无关
  const toggle = (value: T) => {
    const on = values.includes(value)
    if (on && values.length === 1) return
    onChange(options.map((o) => o.value).filter((v) => (v === value ? !on : values.includes(v))))
  }

  const menu = useSelectMenu({
    count: options.length,
    disabled,
    startIndex: (byKey) => (byKey ? 0 : -1),
    onEnter: (idx) => {
      if (options[idx]) toggle(options[idx].value)
      return false
    },
  })

  return (
    <div ref={menu.containerRef} className="relative w-full">
      <button
        {...menu.triggerProps}
        aria-label={label}
        className={`flex w-full select-none items-center justify-between gap-1 text-left ${SELECT_CLASS} ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
      >
        <span className="truncate">{text}</span>
        <ChevronDownIcon className={`h-3.5 w-3.5 flex-shrink-0 text-fg-faint transition-transform duration-200 ${menu.open ? 'rotate-180' : ''}`} />
        {tip && <HoverTip label={tip} hide={menu.open} longPress />}
      </button>

      {menu.open && (
        <div
          className={`absolute z-50 w-full ${DROPDOWN_PANEL_CLASS} ${menu.placement === 'top' ? 'bottom-full mb-1.5 animate-dropdown-up' : 'top-full mt-1.5 animate-dropdown-down'}`}
          style={{ maxHeight: menu.maxHeight }}
        >
          <div role="listbox" aria-multiselectable className={DROPDOWN_SCROLL_CLASS}>
            {options.map((o, i) => {
              const checked = values.includes(o.value)
              const locked = checked && values.length === 1
              return (
                <div
                  key={o.value}
                  role="option"
                  aria-selected={checked}
                  aria-disabled={locked || undefined}
                  // 不抢走触发器的焦点，点选后键盘仍可继续操作
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.preventDefault()
                    toggle(o.value)
                  }}
                  {...menu.optionProps(i)}
                  className={`${DROPDOWN_OPTION_CLASS} ${locked ? 'cursor-not-allowed' : 'cursor-pointer'} ${checked ? 'font-medium text-tone-blue' : 'text-fg-body'} ${i === menu.active ? 'bg-fill' : ''}`}
                >
                  <span className="min-w-0 truncate">{o.label}</span>
                  {checked && <CheckIcon className="h-3.5 w-3.5 flex-shrink-0" />}
                  {o.tip && <HoverTip label={o.tip} wrap />}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
