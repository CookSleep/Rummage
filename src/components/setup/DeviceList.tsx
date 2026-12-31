import { useState, type ReactNode } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage } from '../../i18n'
import type { DeviceResult, DeviceStatus, ParamValues, SelftestStatus, WarningMessage } from '../../types'
import { deviceName, speedStale } from '../../lib/device'
import { errorMessage, formatDeviceReason } from '../../lib/errors'
import { NPU_DEVICE } from '../../lib/models'
import { isAndroid } from '../../lib/platform'
import { ROW_DESC, ROW_LABEL } from '../../lib/uiClasses'
import ConfirmDialog from '../ConfirmDialog'
import Select from '../Select'
import Tip from '../Tip'
import { showToast } from '../Toast'
import TruncatedText from '../TruncatedText'
import { AudioIcon, BanIcon, CheckCircleIcon, ClockIcon, CpuIcon, DocumentIcon, GpuIcon, ImageIcon, MinusCircleIcon, NpuIcon, SpinnerIcon, VideoIcon, XCircleIcon } from '../icons'

function ms(v: number) {
  return v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`
}

const STATUS: Record<DeviceStatus, { label: string; icon: ReactNode }> = {
  pending: { label: 'devices.waiting', icon: <ClockIcon className="h-4 w-4 text-fg-faint" /> },
  testing: { label: 'devices.testing', icon: <SpinnerIcon className="h-4 w-4 animate-spin text-blue-500" /> },
  passed: { label: 'devices.passed', icon: <CheckCircleIcon className="h-4 w-4 text-tone-green" /> },
  failed: { label: 'devices.failed', icon: <XCircleIcon className="h-4 w-4 text-tone-red" /> },
  blacklisted: { label: 'devices.blocked', icon: <BanIcon className="h-4 w-4 text-tone-red" /> },
  skipped: { label: 'devices.skipped', icon: <MinusCircleIcon className="h-4 w-4 text-fg-faint" /> },
}

/**
 * 一种输入的单个文件（单段）耗时：有测速结果时用它（`speed`，`what` 如“每张图片”），否则用黄金样本的耗时（`sample`）；
 * 没有结果时留空，仍占住这一列。`stale` 时测速用的参数已改过
 */
function Timing({ what, icon, speed, sample, stale }: { what: string; icon: ReactNode; speed: number | null | undefined; sample: number | null; stale: boolean }) {
  const value = speed ?? sample
  if (value === null) return <span />
  const label = speed == null ? t('devices.sample', { what }) : t('devices.timing', { settings: stale ? t('devices.previous') : t('devices.present'), what, duration: ms(speed) })
  return (
    <Tip label={label} className="gap-1 whitespace-nowrap text-xs text-fg-muted tabular-nums">
      {icon}
      {ms(value)}
    </Tip>
  )
}

/** 设备的图标：CPU、显卡或 NPU（Android 的 `gpu:NPU|`） */
export function DeviceIcon({ id, gpu, className = 'h-4 w-4' }: { id?: string; gpu: boolean; className?: string }) {
  if (!gpu) return <CpuIcon className={className} />
  return id === NPU_DEVICE ? <NpuIcon className={className} /> : <GpuIcon className={className} />
}

/**
 * 每个设备的检测结果；引导与设置页共用。各行是卡片网格的子网格（subgrid），耗时列按所有行中最宽的内容取宽度，
 * 列间靠得近，上下行仍对齐。首尾两列用 auto：子网格的左右内边距会加在边上的列里，固定列宽装不下，图标会压到相邻的列上。
 * 耗时为按测速时的参数处理单个文件（单段）的用时，`values`（当前参数）与测速时不同时在上方提示。
 * 已屏蔽的设备也在这里，不在本次结果中的补在最后，显示为已屏蔽。按钮按状态：
 * - 未通过：有未通过记录，之后的检测不再测它；“重新检测”删除它的未通过记录并只重测它。
 * - 已屏蔽：出现过严重错误；“解除屏蔽”确认后删除它的全部屏蔽记录，后台服务随即只重测它。
 */
export function DeviceList({ st, values }: { st: SelftestStatus; values: ParamValues | null }) {
  useLanguage()
  // 请求还没返回，之后由 `st.running` 隐藏按钮
  const [busy, setBusy] = useState(false)
  // 等待确认解除屏蔽的设备
  const [unblocking, setUnblocking] = useState<DeviceResult | null>(null)
  const blocked = (id: string) => st.blocked.find((b) => b.id === id)
  const rows: DeviceResult[] = [
    ...st.devices.map((d) => {
      // 驱动或运行库更新后的手动检测会重测已屏蔽的显卡，等待与检测中照常显示
      const b = blocked(d.id)
      return b && d.status !== 'pending' && d.status !== 'testing' ? { ...d, status: 'blacklisted' as const, reason: b.reason ?? d.reason, reasonCode: b.reasonCode ?? d.reasonCode } : d
    }),
    ...st.blocked
      .filter((b) => !st.devices.some((d) => d.id === b.id))
      .map((b) => ({ id: b.id, gpu: true, pciId: b.pciId, name: b.name, status: 'blacklisted' as const, reason: b.reason, reasonCode: b.reasonCode, textMs: null, imageMs: null, audioMs: null, videoMs: null, speed: null, state: null })),
  ]
  const stale = (d: DeviceResult) => speedStale(d, values)
  const clear = (d: DeviceResult) => {
    const failed = d.status === 'failed'
    setBusy(true)
    invoke<WarningMessage | null>('unblock_gpu', { device: d.id, failed })
      // 没能当场重测时说明原因
      .then((n) => n && showToast(errorMessage(n, '')))
      .catch((err) => {
        console.warn('unblock_gpu failed', err)
        showToast(errorMessage(err, failed ? t('devices.testFailed') : t('devices.unblockFailed')), 'error')
      })
      .finally(() => {
        setBusy(false)
        setUnblocking(null)
      })
  }
  return (
    <div>
      {rows.some(stale) && <p className="mb-2 text-xs text-tone-amber">{t('devices.outdated')}</p>}
      <div className="card grid grid-cols-[auto_minmax(0,1fr)_auto_auto_auto_auto_auto] gap-x-3 max-sm:grid-cols-[auto_minmax(0,1fr)_auto]">
        {rows.map((d) => (
          <div key={d.id} className="col-span-full grid grid-cols-subgrid items-center px-4 py-2.5">
            <span className="icon-tile">
              <DeviceIcon id={d.id} gpu={d.gpu} />
            </span>
            <TruncatedText text={deviceName(d, rows)} className="truncate text-sm text-fg max-sm:whitespace-normal" />
            {/* 手机宽度下耗时放到名称下面一行 */}
            <span className="contents max-sm:col-[2/-1] max-sm:row-start-2 max-sm:mt-1 max-sm:flex max-sm:flex-wrap max-sm:gap-x-3">
              <Timing what={t('devices.text')} icon={<DocumentIcon className="h-3.5 w-3.5" />} speed={d.speed?.textMs} sample={d.textMs} stale={stale(d)} />
              <Timing what={t('devices.image')} icon={<ImageIcon className="h-3.5 w-3.5" />} speed={d.speed?.imageMs} sample={d.imageMs} stale={stale(d)} />
              <Timing what={t('devices.audio')} icon={<AudioIcon className="h-3.5 w-3.5" />} speed={d.speed?.audioMs} sample={d.audioMs} stale={stale(d)} />
              <Timing what={t('devices.video')} icon={<VideoIcon className="h-3.5 w-3.5" />} speed={d.speed?.videoMs} sample={d.videoMs} stale={stale(d)} />
            </span>
            <Tip label={t(STATUS[d.status].label)} className="w-full justify-end max-sm:col-start-3 max-sm:row-start-1">{STATUS[d.status].icon}</Tip>
            {(d.reason || d.reasonCode || d.status === 'blacklisted') && (
              <p data-selectable-text className="col-[2/-1] mt-1 whitespace-pre-line text-xs text-fg-muted">
                {formatDeviceReason(d.reasonCode, d.reason) || (isAndroid ? t('devices.serious') : t('devices.driver'))}
              </p>
            )}
            {d.gpu && (d.status === 'failed' || d.status === 'blacklisted') && !st.running && (
              <span className="col-[2/-1] mt-1.5 flex justify-end">
                <button type="button" className="btn-raised" disabled={busy} onClick={() => (d.status === 'failed' ? clear(d) : setUnblocking(d))}>
                  {d.status === 'failed' ? t('devices.retest') : t('devices.unblock')}
                </button>
              </span>
            )}
          </div>
        ))}
      </div>
      {unblocking && (
        <ConfirmDialog
          title={t('devices.unblock')}
          message={t('devices.unblockMessage', { device: deviceName(unblocking, rows), target: isAndroid ? t('devices.it') : t('devices.card') })}
          confirmText={t('devices.unblock')}
          busy={busy ? t('devices.unblocking') : undefined}
          onConfirm={() => clear(unblocking)}
          onCancel={() => setUnblocking(null)}
        />
      )}
    </div>
  )
}

/**
 * 选择使用的设备；引导与设置页共用。选项为自动、最近一次检测通过的每块显卡、CPU，目前不能用的显卡由后台拒绝并说明原因。
 * 选了的显卡不能用时核心实际按自动选择，菜单也显示“自动”。`cpu` 为假时（Android 上只有 NPU 模型，CPU 要用通用模型）不列出 CPU
 */
export function DevicePicker({ st, cpu }: { st: SelftestStatus; cpu: boolean }) {
  useLanguage()
  const options = [
    { label: t('devices.auto'), value: 'auto' },
    ...st.devices.filter((d) => d.gpu && d.status === 'passed' && !st.blocked.some((b) => b.id === d.id)).map((d) => ({ label: deviceName(d, st.devices), value: d.id })),
    ...(cpu ? [{ label: 'CPU', value: 'cpu' }] : []),
  ]
  const current = !st.preferredError && !st.preferredErrorCode && options.some((o) => o.value === st.preferred) ? st.preferred : 'auto'

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-3">
        <span className={ROW_LABEL}>{t('devices.select')}</span>
        <div className="min-w-0 max-w-[60%]">
          <Select
            label={t('devices.select')}
            value={current}
            disabled={st.running}
            options={options}
            onChange={(device) => {
              // 所选显卡不能用时显示为“自动”，再选“自动”也要发出，把偏好改回自动
              if (device === current && device === st.preferred) return
              invoke('set_preferred_device', { device }).catch((err) => {
                console.warn('set_preferred_device failed', err)
                showToast(errorMessage(err, t('onboarding.failed')), 'error')
              })
            }}
          />
        </div>
      </div>
      <div className={ROW_DESC}>{t('devices.autoHint', { device: isAndroid ? t('devices.accelerator') : t('devices.gpu') })}</div>
    </div>
  )
}
