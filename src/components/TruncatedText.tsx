import { useEffect, useRef, type ReactNode } from 'react'
import { useTooltip } from '../hooks/useTooltip'
import ViewportTooltip from './ViewportTooltip'

interface Props {
  /** 气泡中的完整内容 */
  text: string
  /** 显示的内容，默认同 `text`，如带换行点的 `PathText` */
  children?: ReactNode
  as?: 'p' | 'span' | 'div'
  /** 截断方式由使用处给出，如 `truncate`、`line-clamp-2` */
  className?: string
  selectable?: boolean
}

/**
 * 可能被截断的文字：只在悬停、聚焦或长按时测量，确实被截断（横向或纵向）才显示完整内容的气泡；
 * 不常驻 ResizeObserver，放在长列表中也没有额外开销
 */
export default function TruncatedText({ text, children, as: Tag = 'span', className = '', selectable }: Props) {
  const ref = useRef<HTMLDivElement & HTMLParagraphElement & HTMLSpanElement>(null)
  const tooltip = useTooltip({
    longPress: true,
    enabled: () => {
      const el = ref.current
      return Boolean(el && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1))
    },
  })

  useEffect(() => {
    tooltip.dismiss()
  }, [text, tooltip.dismiss])

  return (
    <Tag ref={ref} data-selectable-text={selectable ? '' : undefined} className={className} {...tooltip.handlers}>
      {children ?? text}
      <ViewportTooltip {...tooltip.tooltipProps} className="max-w-[min(36rem,calc(100vw-16px))] whitespace-normal break-all">{text}</ViewportTooltip>
    </Tag>
  )
}
