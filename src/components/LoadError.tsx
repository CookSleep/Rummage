import { t, useLanguage } from '../i18n'
import { ERROR_TEXT } from '../lib/uiClasses'

interface Props {
  message: string
  /** 重新读取 */
  onRetry: () => void
  className?: string
}

/** 读取失败的错误条：原因与“重试”。后台服务不可用时不用它，改用 `CoreStatusNotice` */
export default function LoadError({ message, onRetry, className = '' }: Props) {
  useLanguage()
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <p data-selectable-text className={`flex-1 ${ERROR_TEXT}`}>{message}</p>
      <button type="button" className="btn-secondary" onClick={onRetry}>
        {t('common.retry')}
      </button>
    </div>
  )
}
