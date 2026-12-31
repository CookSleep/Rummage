import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage } from '../../i18n'
import type { ParamValues } from '../../types'
import { useSetupStore } from '../../hooks/useSetup'
import { CPU_FALLBACK_TEXT, cpuFallbackReason, effectiveDevice, selftestText, switchedDevice, switchedText } from '../../lib/device'
import { errorMessage, formatDeviceReason } from '../../lib/errors'
import { anyModelReady } from '../../lib/models'
import { isAndroid } from '../../lib/platform'
import { CARD_ROW, ERROR_TEXT, HEADER_BUTTON, ROW_DESC, SECTION_TITLE } from '../../lib/uiClasses'
import { renderMessage } from '../ConfirmDialog'
import { showToast } from '../Toast'
import TruncatedText from '../TruncatedText'
import { ResetIcon, WarningIcon } from '../icons'
import { DeviceIcon, DeviceList, DevicePicker } from '../setup/DeviceList'

/**
 * “设备”页：顶部选择使用的设备（自动、检测通过的显卡或 CPU），当前使用的设备与原因、每个候选的检测结果、重新检测。
 * 选了的显卡之后不能用时核心按自动选择，下拉菜单显示“自动”并说明原因。
 * 结果过期时后台服务自动重新检测（显示与手动检测相同）；检测未通过而用 CPU、或原本要用的设备出了问题而改用别的设备时提示，可手动重新检测；
 * 检测通过但 CPU 更快时只在当前设备下说明，不提示。
 * 检测结果中也列出被屏蔽的显卡，可以解除屏蔽；未通过的可以单独重新检测（`DeviceList`）；标题行的“重新检测”不清除屏蔽与未通过记录。
 * Android 上的设备为 CPU、GPU 与 NPU（LiteRT），规则相同
 */
export default function DeviceTab({ values }: { values: ParamValues | null }) {
  useLanguage()
  const st = useSetupStore((s) => s.status!.selftest)
  const cpu = useSetupStore((s) => !isAndroid || s.status!.model.ready)
  const description = useSetupStore((s) => selftestText(s.status!))
  const cur = effectiveDevice(st)
  // 黄色提示只说检测未通过、显卡已屏蔽与设备出了问题；正在检测、尚未检测看下方当前设备，结果过期多是自动检测出错或被中止，不提示
  const fallback = cpuFallbackReason(st)
  const switched = switchedDevice(st)
  // 下载、导入或删除会替换或删掉检测要用的模型文件（校验只读，不影响）
  const modelBusy = useSetupStore((s) => s.task?.state === 'running' && s.task.kind !== 'verify')
  const modelReady = useSetupStore((s) => isAndroid ? anyModelReady(s.status!) : s.status!.model.ready)

  const call = (cmd: string, args?: Record<string, unknown>) => {
    invoke(cmd, args).catch((err) => {
      console.warn(`${cmd} failed`, err)
      showToast(errorMessage(err, t('onboarding.failed')), 'error')
    })
  }

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h4 className={SECTION_TITLE}>{t('devices.current')}</h4>
        <DevicePicker st={st} cpu={cpu} />
        {(fallback === 'failed' || fallback === 'blocked' || fallback === 'gpusOff') && (
          <div className="notice-box">
            <WarningIcon className="mt-px h-4 w-4 flex-shrink-0" />
            <span>{CPU_FALLBACK_TEXT[fallback]}{t('devices.fallback')}</span>
          </div>
        )}
        {switched && (
          <div className="notice-box">
            <WarningIcon className="mt-px h-4 w-4 flex-shrink-0" />
            <span>{switchedText(switched)}</span>
          </div>
        )}
        {(st.preferredError || st.preferredErrorCode) && !st.running && (
          <div className="notice-box">
            <WarningIcon className="mt-px h-4 w-4 flex-shrink-0" />
            <span data-selectable-text>{formatDeviceReason(st.preferredErrorCode, st.preferredError, true)}</span>
          </div>
        )}
        <div className="card">
          <div className={CARD_ROW}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500 text-white">
              <DeviceIcon id={cur.id} gpu={cur.gpu} />
            </span>
            <span className="min-w-0 flex-1">
              <TruncatedText text={st.running ? t('devices.testing') : cur.name} className="block truncate text-sm text-fg" />
              {!st.running && <span data-selectable-text className="mt-0.5 block text-xs text-fg-muted">{cur.reason}</span>}
            </span>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h4 className={SECTION_TITLE}>{t('devices.results')}</h4>
          <button type="button" className={HEADER_BUTTON} disabled={st.running || !modelReady || modelBusy} onClick={() => call('run_selftest', { onboarding: false })}>
            <ResetIcon className="h-3.5 w-3.5" />
            {st.running ? t('devices.testing') : st.devices.length ? t('devices.retest') : t('devices.start')}
          </button>
        </div>
        <p className={ROW_DESC}>{t('devices.testDescription', { description, skipped: isAndroid ? t('devices.skippedMobile') : t('devices.skippedDesktop') })}</p>
        {st.devices.length || st.blocked.length ? <DeviceList st={st} values={values} /> : <p className="text-sm text-fg-muted">{t('devices.empty')}</p>}
        {(st.error || st.reasonCode) && <p data-selectable-text className={ERROR_TEXT}>{renderMessage(formatDeviceReason(st.reasonCode, st.error), 'font-semibold')}</p>}
        {!modelReady && <p className={ROW_DESC}>{t('devices.download')}</p>}
        {modelReady && modelBusy && <p className={ROW_DESC}>{t('devices.wait')}</p>}
      </section>

    </div>
  )
}
