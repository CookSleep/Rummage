import { useCallback, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage } from '../../i18n'
import type { Estimate, SelftestStatus } from '../../types'
import { errorMessage } from '../../lib/errors'
import { speedStale, switchedDevice, switchedText } from '../../lib/device'
import type { Kinds } from '../../lib/kinds'
import { diskShort, estimateDevice, estimateIndex, formatSizeRange, formatTimeRange, pickSpeeds } from '../../lib/estimate'
import { formatSize } from '../../lib/format'
import { isAndroid } from '../../lib/platform'
import { ROW_LONG_TEXT } from '../../lib/uiClasses'
import { useCoreEvent } from '../../hooks/useCoreEvent'
import { useParamValues } from '../../hooks/useParamValues'
import ChangeDataDirButton from '../ChangeDataDirButton'
import { renderMessage } from '../ConfirmDialog'
import { WarningIcon } from '../icons'
import LoadError from '../LoadError'
import TruncatedText from '../TruncatedText'
import PathText from '../PathText'

interface Props {
  kinds: Kinds
  preset?: number
  selftest: SelftestStatus
  /** 参数 `min_free_disk_gb`：剩余空间低于它时自动暂停建立索引 */
  minFreeGb: number
}

/**
 * 第 5 步：按各文件夹中各类文件的数量与大小，结合设备检测测得的速度预估索引时间与占用空间。
 * 文件夹还在扫描时数量会继续增加，扫描结束后自动刷新。
 * 预估占用的上限可能用尽数据目录所在磁盘的剩余空间时提示，并可更改数据目录；不阻止继续，空间不足时由自动暂停处理。
 * 测速之后改过用到的参数时提示预估用的是修改前的速度
 */
export default function EstimateStep({ kinds, preset, selftest, minFreeGb }: Props) {
  useLanguage()
  const [est, setEst] = useState<Estimate | null>(null)
  const [error, setError] = useState<unknown>(null)
  const values = useParamValues(true)

  const load = useCallback(() => {
    invoke<Estimate>('index_estimate')
      .then((e) => {
        setEst(e)
        setError(null)
      })
      .catch((err) => {
        console.warn('Could not estimate indexing time', err)
        setError(err ?? new Error(''))
      })
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useCoreEvent((ev) => {
    if (ev.type === 'ScanProgress' && ev.done) load()
  })

  const st = selftest
  const switched = switchedDevice(st)
  const r = est && estimateIndex(est, kinds, pickSpeeds(st), preset)
  const measured = estimateDevice(st)
  const stale = measured !== undefined && speedStale(measured, values)

  return (
    <div>
      <h2 className="text-base font-bold text-fg">{t('onboarding.ready')}</h2>
      <p className="mt-1 text-sm text-fg-muted">{t('onboarding.intro')}</p>

      {est && (
        <ul className="mt-4 space-y-2">
          {est.roots.map((root) => {
            const n = (k: string) => root.kinds[k]?.files ?? 0
            const parts = [
              kinds.documents && t('onboarding.documents', { number: n('document') }),
              kinds.images && t('onboarding.images', { number: n('image') }),
              kinds.audio && t('onboarding.audio', { number: n('audio') }),
              kinds.video && t('onboarding.video', { number: n('video') }),
              t('onboarding.count', { count: root.files }),
            ].filter(Boolean)
            return (
              <li key={root.id} className="rounded-xl bg-fill-subtle px-3 py-2.5">
                <TruncatedText as="p" text={root.path} selectable className={`text-sm text-fg-body ${ROW_LONG_TEXT}`}>
                  <PathText path={root.path} />
                </TruncatedText>
                <p className="text-xs text-fg-faint">{root.scanning ? t('onboarding.counting') : parts.join(' · ')}</p>
              </li>
            )
          })}
        </ul>
      )}

      {r && (
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <dt className="text-fg-muted">{t('onboarding.time')}</dt>
          <dd className="text-fg-body">{formatTimeRange(r.time)}</dd>
          <dt className="text-fg-muted">{t('onboarding.space')}</dt>
          <dd className="text-fg-body">{formatSizeRange(r.disk)}</dd>
        </dl>
      )}
      {r && switched && <p className="mt-2 text-xs text-tone-amber">{switchedText(switched)}</p>}
      {r && stale && <p className="mt-2 text-xs text-tone-amber">{t('onboarding.stale')}</p>}
      {r && est.freeGb != null && diskShort(r.disk.high, est.freeGb, minFreeGb) && (
        <div className="notice-box mt-3">
          <WarningIcon className="mt-px h-4 w-4 flex-shrink-0" />
          <div className="flex-1 space-y-1.5">
            <p>{t('onboarding.warning')}</p>
            <p>{t('onboarding.spaceWarning', { free: formatSize(est.freeGb * 2 ** 30), size: formatSize(r.disk.high), minimum: minFreeGb })}</p>
            {/* Android 上数据目录是应用私有目录，不能更改 */}
            {!isAndroid && <ChangeDataDirButton label={t('data.changeFolder')} className="btn-raised mt-1" />}
          </div>
        </div>
      )}
      {est?.scanning && <p className="mt-3 text-xs text-fg-faint">{t('onboarding.stillCounting')}</p>}
      <p className="mt-3 text-xs text-fg-faint">
        {r && r.nameOnly > 0 ? t('onboarding.nameOnly', { count: r.nameOnly }) : ''}{t('onboarding.estimate', { media: r && r.audioFiles + r.videoFiles > 0 ? t('onboarding.media') : '' })}
      </p>
      <p className="mt-1.5 text-xs text-fg-faint">
        {renderMessage(t('onboarding.resources', { conditions: isAndroid ? t('onboarding.android') : t('onboarding.desktop') }), 'font-semibold')}
      </p>
      {error !== null && <LoadError message={errorMessage(error, t('onboarding.countError'))} onRetry={load} className="mt-2" />}
    </div>
  )
}
