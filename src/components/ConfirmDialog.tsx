import type { ReactNode } from 'react'
import { getLanguage, t, useLanguage } from '../i18n'
import { useModalLayer } from '../hooks/useModalLayer'
import ModalFrame from './ModalFrame'

/**
 * 引号中的内容（如路径、设置项）连同引号加粗，`**…**` 中的内容去掉星号加粗，`` `…` `` 中的内容显示为等宽的行内代码。
 * 提示框等处也用它；`strong` 为加粗部分的类名，默认加深颜色
 */
export function renderMessage(message: string, strong = 'font-semibold text-fg-body') {
  const language = getLanguage()
  return message.split(/(`[^`]+`|"[^"]+"|「[^」]+」|“[^”]+”|«[^»]+»|\*\*[^*]+\*\*)/g).map((part, idx) => {
    if (idx % 2 === 0) return part
    if (part.startsWith('`')) {
      return <code key={idx} className="rounded bg-fill px-1 py-0.5 font-mono text-[0.85em]">{part.slice(1, -1)}</code>
    }
    if (part.startsWith('"')) {
      const value = part.slice(1, -1)
      const quoted = language === 'zh-CN' ? `「${value}」` : language === 'ru' ? `«${value}»` : `“${value}”`
      return <strong key={idx} className={strong}>{quoted}</strong>
    }
    return <strong key={idx} className={strong}>{part.startsWith('**') ? part.slice(2, -2) : part}</strong>
  })
}

interface Props {
  title: string
  /** 空行分段，格式见 `renderMessage`；后台服务的消息中用直引号括起的路径按当前语言显示引号 */
  message: string
  /** 消息下方的补充内容，如路径框 */
  children?: ReactNode
  confirmText: string
  /** 危险操作的确认按钮为红色 */
  danger?: boolean
  /** 只有确认按钮（用作提示框） */
  hideCancel?: boolean
  /** 取消与确认之间的另一个选择 */
  extra?: { label: string; onClick: () => void }
  /** 执行中的状态文字：按钮禁用，Esc 与点遮罩不再取消 */
  busy?: string
  onConfirm: () => void
  onCancel: () => void
}

/** 确认对话框；Esc、返回键或点遮罩取消 */
export default function ConfirmDialog({ title, message, children, confirmText, danger, hideCancel, extra, busy, onConfirm, onCancel }: Props) {
  useLanguage()
  const cancel = () => {
    if (!busy) onCancel()
  }
  useModalLayer(cancel)

  return (
    <ModalFrame className={`max-h-full ${children ? 'max-w-md' : 'max-w-sm'} animate-confirm-in p-6`} onBackdrop={cancel}>
      <h3 className="mb-2 shrink-0 text-base font-bold text-fg">{title}</h3>
      {/* 空行分段；text-pretty 避免末行只剩一两个字。消息过长时在这里滚动，标题和按钮始终可见 */}
      <div data-selectable-text className={`${children ? 'mb-3' : 'mb-6'} -mx-2 min-h-0 overflow-y-auto overscroll-contain px-2 space-y-2 whitespace-pre-line text-pretty text-sm leading-relaxed text-fg-muted`}>
        {message.split(/\n{2,}/).map((para, idx) => <p key={idx}>{renderMessage(para)}</p>)}
      </div>
      {/* 内容过长时只滚动这一区域，标题和按钮始终可见 */}
      {children && <div className="-mx-2 mb-6 max-h-[min(60vh,32rem)] min-h-0 overflow-y-auto overscroll-contain px-2">{children}</div>}
      <div className="flex shrink-0 flex-wrap gap-2">
        {!hideCancel && (
          <button type="button" disabled={Boolean(busy)} onClick={onCancel} className="btn-secondary flex-1">
            {t('common.cancel')}
          </button>
        )}
        {extra && (
          <button type="button" disabled={Boolean(busy)} onClick={extra.onClick} className="btn-secondary flex-1">
            {extra.label}
          </button>
        )}
        <button type="button" autoFocus disabled={Boolean(busy)} onClick={onConfirm} className={`${danger ? 'btn-danger' : 'btn-primary'} flex-1`}>
          {busy || confirmText}
        </button>
      </div>
    </ModalFrame>
  )
}
