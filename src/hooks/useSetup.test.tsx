// @vitest-environment jsdom

import { act } from 'react'
import { expect, it } from 'vitest'
import type { ModelTask, ParamValues, SetupStatus } from '../types'
import { emitEvent, flush, mockCore, render, selftest, setupStatus, text } from '../test/tauri'
import { useParamValues } from './useParamValues'
import { refreshSetup, useSetup, useSetupStore } from './useSetup'

const task: ModelTask = {
  kind: 'download', state: 'running', phase: 'downloading', file: 'model.gguf',
  index: 1, count: 1, done: 5, total: 10, speed: null, message: null,
}

it('首次快照保留先到的模型与设备事件，下载进度不刷新引导入口', async () => {
  let reply!: (s: SetupStatus) => void
  mockCore({ setup_status: () => new Promise((resolve) => { reply = resolve }) })
  let renders = 0
  function Entry() {
    useSetup(true)
    const onboarded = useSetupStore((s) => s.status?.onboarded)
    renders++
    return <span>{onboarded && '搜索'}</span>
  }
  render(<Entry />)
  await emitEvent('core-event', { type: 'ModelTask', ...task })
  await emitEvent('core-event', { type: 'Selftest', ...selftest({ running: true }) })
  await act(async () => reply(setupStatus()))
  expect(text()).toBe('搜索')
  expect(useSetupStore.getState().status?.selftest.running).toBe(true)
  expect(useSetupStore.getState().task).toEqual(task)
  const initial = renders
  await emitEvent('core-event', { type: 'ModelTask', ...task, done: 8 })
  expect(useSetupStore.getState().task?.done).toBe(8)
  expect(renders).toBe(initial)
})

it('重新读取引导状态后，较早发出的请求不能覆盖最新回复', async () => {
  let reply!: (s: SetupStatus) => void
  const handlers = { setup_status: (): Promise<SetupStatus> => new Promise((resolve) => { reply = resolve }) }
  mockCore(handlers)
  function Entry() {
    useSetup(true)
    return null
  }
  render(<Entry />)
  await flush()
  handlers.setup_status = async () => setupStatus({ step: 3 })
  refreshSetup()
  await flush()
  await act(async () => reply(setupStatus({ step: 1 })))
  expect(useSetupStore.getState().status?.step).toBe(3)
})

it('多个参数消费者共用快照，迟到的回复不能覆盖参数事件', async () => {
  let reply!: (v: ParamValues) => void
  const calls = mockCore({ get_params: () => new Promise((resolve) => { reply = resolve }) })
  function Value() {
    const values = useParamValues(true)
    return <span>{values?.image_tokens}</span>
  }
  render(<><Value /><Value /></>)
  await emitEvent('core-event', { type: 'ParamsChanged', values: { image_tokens: 560 } })
  await act(async () => reply({ image_tokens: 140 }))
  expect(text()).toBe('560560')
  expect(calls.filter((c) => c.cmd === 'get_params')).toHaveLength(1)
})
