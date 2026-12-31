import type { ApiError, ModelTask } from '../types'
import { i18n, t } from '../i18n'

type Args = ApiError['args']

const CODE_KEYS: Record<string, string> = {
  protocol_mismatch: 'core.protocolMismatch',
  unavailable: 'core.unavailable',
  unauthorized: 'core.unauthorized',
  cancelled: 'core.cancelled',
}

function translateReason(reason: string | undefined, args?: Args): string {
  if (!reason) return ''
  const key = `errors.${reason}`
  if (!i18n.exists(key, { count: typeof args?.count === 'number' ? args.count : undefined })) return ''

  // 协议中的模型名称和媒体种类是稳定标识，路径、文件名等外部文本只参与插值。
  const values = { ...args }
  if (args?.media === 'video' || args?.media === 'audio') values.media = t(`errors.reason.${args.media}`)
  if (typeof args?.cause === 'string') values.cause = formatFailureReason(args.cause, { seconds: args.seconds }, '')
  if (reason === 'index.startFailed' && !values.cause) return t('index.unavailable')
  for (const field of ['model', 'models']) {
    const names = args?.[field]
    if (typeof names !== 'string') continue
    values[field] = names.split(',').map((name) => {
      const id = name === 'general' ? 'generic' : name
      return t(`models.${id}`, { defaultValue: name })
    }).join(t('common.separator'))
  }
  const msg = t(key, { replace: values, count: typeof values.count === 'number' ? values.count : undefined })
  if (args?.unblocked) return t('errors.device.unblocked', { message: msg })
  if (reason.startsWith('model.network.') && args?.code !== undefined) {
    return t('errors.model.errorCode', { message: msg.replace(/[。.]$/, ''), code: args.code })
  }
  return msg
}

export function errorMessage(err: unknown, fallback: string) {
  const error = err as ApiError | null
  return translateReason(error?.reason, error?.args)
    || translateReason(CODE_KEYS[error?.code ?? ''])
    || error?.message || fallback
}

export function formatFailureReason(reasonCode: string | undefined, reasonArgs: Args, fallback: string | null) {
  const timed = reasonArgs?.seconds != null && (reasonCode === 'initTimeout' || reasonCode === 'inferTimeout')
  return (reasonCode && translateReason(`reason.${reasonCode}${timed ? 'Seconds' : ''}`, reasonArgs)) || fallback || ''
}

export function formatDeviceReason(reasonCode: string | undefined, fallback: string | null, preferred = false) {
  if (preferred && reasonCode === 'deviceUnavailable') return t('errors.reason.preferredUnavailable')
  return formatFailureReason(reasonCode, undefined, fallback)
}

export function formatIndexError(errorReason: string | undefined, errorArgs: Args, fallback: string | null) {
  return translateReason(errorReason, errorArgs) || fallback || ''
}

export function formatModelTaskMessage(task: Pick<ModelTask, 'reason' | 'args' | 'message'>) {
  if (task.reason === 'model.imported' && !task.args?.models) return t('errors.model.importedFiles')
  return translateReason(task.reason, task.args) || task.message || ''
}
