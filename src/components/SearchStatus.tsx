import { useIndexStore } from '../hooks/useIndexStatus'
import { useSetupStore } from '../hooks/useSetup'
import { indexDevice } from '../lib/device'
import { renderMessage } from './ConfirmDialog'
import IndexHint from './IndexHint'
import { WarningIcon } from './icons'

interface Props {
  home?: boolean
  unavailable?: string
  onFailed: () => void
  onAdjust: (param: string) => void
}

export default function SearchStatus({ home, unavailable, onFailed, onAdjust }: Props) {
  const status = useIndexStore((s) => s.status)
  const selftest = useSetupStore((s) => s.status?.selftest)
  const hint = <IndexHint status={status} device={indexDevice(selftest)} onFailed={onFailed} onAdjust={onAdjust} up={home} />

  // 首页的索引进度放在窗口底部，不挤占搜索框下方
  if (home) {
    return (
      <div className="fixed inset-x-0 bottom-0 z-10 px-4 pb-[calc(1.25rem+var(--safe-bottom))] pt-2 sm:px-14">
        <div className="mx-auto w-full max-w-2xl">{hint}</div>
      </div>
    )
  }
  return (
    <div className="mb-2 flex flex-col gap-1.5 empty:hidden">
      {hint}
      {unavailable && (
        <div className="notice-box">
          <WarningIcon className="mt-px h-4 w-4 flex-shrink-0" />
          <span data-selectable-text>{renderMessage(unavailable, 'font-semibold')}</span>
        </div>
      )}
    </div>
  )
}
