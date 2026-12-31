import { useEffect } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { t } from '../i18n'
import type { ModelTask, SetupStatus } from '../types'
import { errorMessage, formatModelTaskMessage } from '../lib/errors'
import { isTauri } from '../lib/platform'
import { subscribeCoreEvent } from './useCoreEvent'

interface SetupState {
  status: Omit<SetupStatus, 'task'> | null
  task: ModelTask | null
  error: (() => string) | null
}

export const useSetupStore = create<SetupState>(() => ({ status: null, task: null, error: null }))

// 模型页只关心任务的起止与结果，字节数和速度由进度条独立订阅。
export function useModelTask() {
  return useSetupStore(useShallow(({ task }) => task && { kind: task.kind, state: task.state, message: formatModelTaskMessage(task) }))
}

let pending: Partial<SetupStatus> | null = null

/** 快照到达前也可能收到任务进度或保存代理，只合并在途期间变化的字段。 */
export function updateSetup(change: Partial<Pick<SetupStatus, 'onboarded' | 'proxy' | 'selftest'>>) {
  if (pending) Object.assign(pending, change)
  const status = useSetupStore.getState().status
  if (status) useSetupStore.setState({ status: { ...status, ...change } })
}

export function refreshSetup() {
  const changes: Partial<SetupStatus> = {}
  pending = changes
  invoke<SetupStatus>('setup_status')
    .then((snapshot) => {
      if (pending !== changes) return
      pending = null
      const { task, ...status } = { ...snapshot, ...changes }
      useSetupStore.setState({ status, task, error: null })
    })
    .catch((err) => {
      if (pending !== changes) return
      pending = null
      console.warn('Could not read setup status', err)
      useSetupStore.setState({ error: () => errorMessage(err, t('errors.setup')) })
    })
}

/** 断开时保留当前页面，重连后再读取设备与模型。 */
export function useSetup(connected: boolean) {
  useEffect(() => {
    if (!isTauri || !connected) return
    const unsubscribe = subscribeCoreEvent((ev) => {
      if (ev.type === 'ModelTask') {
        const { type, ...task } = ev
        if (pending) pending.task = task
        useSetupStore.setState({ task })
        if (task.state !== 'running') refreshSetup()
      }
      if (ev.type === 'Selftest') {
        const { type, ...selftest } = ev
        updateSetup({ selftest })
      }
    })
    refreshSetup()
    return () => {
      pending = null
      unsubscribe()
    }
  }, [connected])

  useEffect(() => () => useSetupStore.setState(useSetupStore.getInitialState()), [])
}
