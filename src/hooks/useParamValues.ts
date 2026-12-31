import { useEffect } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { create } from 'zustand'
import { t } from '../i18n'
import type { ParamValue, ParamValues, WarningMessage } from '../types'
import { errorMessage } from '../lib/errors'
import { shareCoreSync, subscribeCoreEvent } from './useCoreEvent'

interface ParamState {
  values: ParamValues | null
  error: (() => string) | null
}

export const useParamStore = create<ParamState>(() => ({ values: null, error: null }))

let revision = 0

/** 重试、导入配置和重新连接时读取快照。事件带来完整参数，收到后丢弃在途的旧快照。 */
export function refreshParams() {
  const id = ++revision
  useParamStore.setState({ error: null })
  invoke<ParamValues>('get_params')
    .then((values) => {
      if (id === revision) useParamStore.setState({ values })
    })
    .catch((err) => {
      if (id !== revision) return
      console.warn('Could not read settings', err)
      useParamStore.setState({ error: () => errorMessage(err, t('devices.readFailed')) })
    })
}

/** 保存成功就显示新值，避免控件在事件到达前闪回。 */
export async function setParam(key: string, value: ParamValue) {
  const id = revision
  const warning = await invoke<WarningMessage | null>('set_param', { key, value })
  const values = useParamStore.getState().values
  if (values && id === revision) useParamStore.setState({ values: { ...values, [key]: value } })
  return warning && errorMessage(warning, '')
}

const syncParams = shareCoreSync(() => {
  const unsubscribe = subscribeCoreEvent((ev) => {
    if (ev.type !== 'ParamsChanged') return
    revision++
    useParamStore.setState({ values: ev.values, error: null })
  })
  refreshParams()
  return () => {
    unsubscribe()
    revision++
    useParamStore.setState(useParamStore.getInitialState())
  }
})

export function useSyncParams(connected: boolean) {
  useEffect(() => syncParams(connected), [connected])
}

export function useParamValues(connected: boolean) {
  useSyncParams(connected)
  return useParamStore((s) => s.values)
}
