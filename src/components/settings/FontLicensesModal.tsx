import { useEffect, useState } from 'react'
import { t, useLanguage } from '../../i18n'
import { useModalLayer } from '../../hooks/useModalLayer'
import { CloseIcon } from '../icons'
import ModalFrame from '../ModalFrame'

/** 第三方许可清单（npm run notices 生成）。Esc 或点遮罩关闭 */
export default function FontLicensesModal({ onClose }: { onClose: () => void }) {
  useLanguage()
  useModalLayer(onClose)
  const [text, setText] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  // 清单较大，打开弹窗时才加载，不进主包
  useEffect(() => {
    import('../../assets/third-party-notices.txt?raw')
      .then((mod) => setText(mod.default))
      .catch((err) => {
        console.error('Could not load third-party licenses', err)
        setFailed(true)
      })
  }, [])

  return (
    <ModalFrame className="max-h-[85vh] max-w-2xl animate-confirm-in sm:max-h-[90vh]" onBackdrop={onClose}>
      <div className="flex shrink-0 items-center justify-between gap-4 p-6 pb-2">
        <h3 className="text-base font-bold text-fg">{t('settings.thirdParty')}</h3>
        <button type="button" onClick={onClose} className="modal-close" aria-label={t('common.close')}>
          <CloseIcon className="h-5 w-5" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-2">
        {text === null ? (
          <div className="py-8 text-center text-sm text-fg-muted">{failed ? t('appearance.licenseFailed') : t('common.loadingNow')}</div>
        ) : (
          <pre data-selectable-text className="whitespace-pre-wrap break-words rounded-xl bg-fill p-3 font-mono text-[11px] leading-relaxed text-fg-secondary">
            {text}
          </pre>
        )}
      </div>
    </ModalFrame>
  )
}
