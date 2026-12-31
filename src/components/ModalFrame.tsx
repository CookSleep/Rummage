import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

interface Props {
  children: ReactNode
  /** 面板的尺寸、内边距与入场动画，如 `max-h-full max-w-sm p-6 animate-confirm-in` */
  className?: string
  /** 外框的层级 */
  layer?: string
  role?: 'dialog' | 'alertdialog'
  label?: string
  /** 点遮罩时调用；不传时点遮罩不关闭 */
  onBackdrop?: () => void
}

/**
 * 弹窗外壳：玻璃质感的遮罩与面板，居中并让出安全区。挂到 body 上：放在设置弹窗里时，
 * 弹窗的 transform 动画会让 fixed 定位以弹窗为准，遮罩盖不满窗口。Esc、返回键与滚动锁定见 `useModalLayer`
 */
export default function ModalFrame({ children, className = '', layer = 'z-[110]', role = 'dialog', label, onBackdrop }: Props) {
  return createPortal(
    <div className={`modal-shell ${layer}`} onClick={onBackdrop}>
      <div className="modal-backdrop" />
      <div role={role} aria-modal="true" aria-label={label} className={`modal-panel flex w-full flex-col ${className}`} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>,
    document.body,
  )
}
