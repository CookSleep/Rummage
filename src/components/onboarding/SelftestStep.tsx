import { useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage } from '../../i18n'
import type { SelftestStatus } from '../../types'
import { useParamValues } from '../../hooks/useParamValues'
import { deviceName, switchedDevice, switchedText } from '../../lib/device'
import { errorMessage, formatDeviceReason } from '../../lib/errors'
import { isAndroid } from '../../lib/platform'
import { CARD_ROW, ROW_ACTIONS, ROW_ICON_TILE, ROW_LONG_TEXT } from '../../lib/uiClasses'
import { renderMessage } from '../ConfirmDialog'
import { DeviceIcon, DeviceList, DevicePicker } from '../setup/DeviceList'
import { showToast } from '../Toast'
import SpeedParamsDialog from './SpeedParamsDialog'

/**
 * 第 4 步：设备自检。允许跳过、只用 CPU（`cpu` 为假时没有这条出路，见 `DevicePicker`）；
 * 检测在核心进程的推理子进程中进行，进度与每个设备的结果经事件推来，完成后索引立即改用选出的设备。
 * 检测结果列表下方是一行卡片：将使用的设备与说明，右侧是“开始检测 / 重新检测”小按钮；还没检测时再给“只用 CPU”。
 * 检测完成后卡片下方是与设置页相同的设备下拉菜单，可选自动、CPU 或检测通过的显卡，卡片随后台返回的状态更新。结果过期时不拦截，有待建立索引的文件且未暂停时后台服务自动重新检测（期间用 CPU）。页面上的主按钮只有引导底部的“下一步”。
 * 卡片上的“高级”打开只列出影响速度的参数的弹窗（`SpeedParamsDialog`）；改了测速用到的参数时检测结果上方提示耗时是修改前的，不自动重新检测。
 * 未通过的设备可在结果中重新检测，已屏蔽的设备也在结果中，可以解除屏蔽，与设置页相同（`DeviceList`）
 */
export default function SelftestStep({ selftest, model, cpu, text }: { selftest: SelftestStatus; model: boolean; cpu: boolean; text: string }) {
  useLanguage()
  const [advanced, setAdvanced] = useState(false)
  const values = useParamValues(true)
  const st = selftest
  const selected = st.selected !== null ? st.devices[st.selected] : undefined
  const cpuOnly = st.preferred === 'cpu'
  const switched = switchedDevice(st)
  const tested = st.devices.length > 0
  // 有检测结果后用下拉菜单选择设备；还没检测时“只用 CPU”是另一条出路
  const offerCpu = cpu && !st.running && !cpuOnly && !tested

  const call = (cmd: 'run_selftest' | 'set_preferred_device') => {
    // 引导中先选了只用 CPU、又开始检测时，核心改回自动选择
    invoke(cmd, cmd === 'set_preferred_device' ? { device: 'cpu' } : { onboarding: true }).catch((err) => {
      console.warn(`${cmd} failed`, err)
      showToast(errorMessage(err, t('onboarding.failed')), 'error')
    })
  }

  return (
    <div>
      <h2 className="text-base font-bold text-fg">{t('onboarding.devices')}</h2>
      <p className="mt-1 text-sm text-fg-muted">{text}</p>

      {/* 还没检测过时也列出已屏蔽的设备，以便解除屏蔽 */}
      {(tested || st.blocked.length > 0) && (
        <div className="mt-4">
          <DeviceList st={st} values={values} />
        </div>
      )}

      <div className="card mt-2">
        <div className={CARD_ROW}>
          <span className={`${ROW_ICON_TILE} ${tested || cpuOnly ? 'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500 text-white' : 'icon-tile'}`}>
            <DeviceIcon id={selected?.id} gpu={Boolean(selected?.gpu) && !cpuOnly} />
          </span>
          <span className="min-w-0 flex-1">
            <span className={`block text-sm text-fg ${ROW_LONG_TEXT}`}>
              {st.running
                ? t('devices.testing')
                : cpuOnly
                  ? t('devices.cpu')
                  : selected
                    ? t('devices.selected', { device: deviceName(selected, st.devices) })
                    : tested
                      ? cpu ? t('devices.cpu') : t('devices.none')
                      : t('devices.notTested')}
            </span>
            {!st.running && (
              <span data-selectable-text className="mt-0.5 block text-xs text-fg-muted">
                {cpuOnly
                  ? tested
                    ? t('devices.cpuSelected')
                    : renderMessage(t('devices.cpuOnlyHint'))
                  : st.error || st.reasonCode
                    ? <span className="text-tone-red">{renderMessage(formatDeviceReason(st.reasonCode, st.error), 'font-semibold')}</span>
                    : st.stale
                      ? t('devices.retestHint', { hardware: isAndroid ? '' : t('devices.hardware') })
                      : switched
                        ? <span className="text-tone-amber">{switchedText(switched)}</span>
                        : st.preferredError || st.preferredErrorCode
                          ? <span className="text-tone-amber">{formatDeviceReason(st.preferredErrorCode, st.preferredError, true)}</span>
                          : selected?.id === st.preferred
                            ? isAndroid
                              ? t('devices.deviceSelected')
                              : t('devices.gpuSelected')
                            : tested && !selected
                              ? cpu ? t('devices.tryCpu') : t('devices.needModel')
                              : !tested
                                ? cpu ? renderMessage(t('devices.skip')) : t('devices.automatic')
                                : t('devices.fastest')}
              </span>
            )}
          </span>
          {!st.running && (
            <span className={`gap-1.5 ${ROW_ACTIONS}`}>
              {offerCpu && (
                <button type="button" className="btn-raised" onClick={() => call('set_preferred_device')}>
                  {t('devices.cpuOnly')}
                </button>
              )}
              <button type="button" className="btn-raised" disabled={!values} onClick={() => setAdvanced(true)}>
                {t('devices.advanced')}
              </button>
              <button type="button" className="btn-raised" disabled={!model} onClick={() => call('run_selftest')}>
                {tested ? t('devices.retest') : t('devices.start')}
              </button>
            </span>
          )}
        </div>
      </div>
      {advanced && values && <SpeedParamsDialog values={values} onClose={() => setAdvanced(false)} />}
      {!st.running && tested && (
        <div className="mt-4">
          <DevicePicker st={st} cpu={cpu} />
        </div>
      )}
    </div>
  )
}
