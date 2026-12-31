import { t } from '../i18n'
import type { ModelFileStatus, SelftestStatus, SetupStatus } from '../types'
import { isAndroid } from './platform'

export interface ModelRole {
  mmproj: boolean
  npu: boolean
  label: string
}

type Files = Pick<SetupStatus, 'model' | 'mmproj' | 'npu'>

/** Android 上 NPU 的设备标识（与核心的 `CandidateReport::device_id` 相同） */
export const NPU_DEVICE = 'gpu:NPU|'

/** Android：NPU 最近一次检测未通过或已屏蔽 */
export function npuFailed(st: SelftestStatus) {
  return st.devices.some((d) => d.id === NPU_DEVICE && (d.status === 'failed' || d.status === 'blacklisted')) || st.blocked.some((b) => b.id === NPU_DEVICE)
}

/** 模型行对应的文件状态 */
export function rowFile(status: Files, info: ModelRole): ModelFileStatus {
  if (info.npu && status.npu) return status.npu
  return info.mmproj ? status.mmproj : status.model
}

/**
 * Android 引导要求的模型：已装好通用模型时用它；否则芯片有 NPU 版、NPU 也没有检测未通过时用 NPU 模型，再否则用通用模型。
 * NPU 检测未通过时，引导回到下载模型一步改为下载通用模型
 */
export function requiredModel(status: Files & Pick<SetupStatus, 'selftest'>): ModelRole {
  if (!isAndroid) return { mmproj: false, npu: false, label: t('models.text') }
  const npu = !!status.npu && !status.model.ready && !npuFailed(status.selftest)
  return { mmproj: false, npu, label: npu ? t('models.npu') : t('models.generic') }
}

/** Android：至少有一个模型可用（能检测设备、建立索引） */
export function anyModelReady(status: Files) {
  return status.model.ready || Boolean(status.npu?.ready)
}

/** 任务进度中把文件名换成模型的用途名称（`TaskProgress` 的 `label`） */
export function modelLabel(status: Files) {
  return (file: string) => {
    if (!isAndroid) return file === status.mmproj.name ? t('models.media') : t('models.text')
    if (file === status.npu?.name) return ` ${t('models.npu')}`
    if (file === status.model.name) return t('models.generic')
    if (file.startsWith('libQnn')) return t('models.runtimeName')
    return file === 'tokenizer.json' ? t('models.tokenizer') : ` ${file}`
  }
}
