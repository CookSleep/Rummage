import type { ButtonHTMLAttributes } from 'react'
import { HoverTip } from './Tip'

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> & {
  /** 气泡文字，同时作为按钮的无障碍名称 */
  tooltip: string
  /** 菜单展开等时暂不显示气泡 */
  hideTip?: boolean
}

/** 只有图标的按钮：无障碍名称与说明气泡用同一段文字 */
export default function TooltipButton({ tooltip, hideTip, children, type = 'button', ...rest }: Props) {
  return (
    <button type={type} aria-label={tooltip} {...rest}>
      {children}
      <HoverTip label={tooltip} hide={hideTip} />
    </button>
  )
}
