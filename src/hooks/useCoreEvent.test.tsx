// @vitest-environment jsdom

import * as events from '@tauri-apps/api/event'
import { clearMocks } from '@tauri-apps/api/mocks'
import { expect, it, vi } from 'vitest'
import type { CoreEvent } from '../types'
import { emitEvent, flush, mockCore, render } from '../test/tauri'
import { useCoreEvent } from './useCoreEvent'

vi.mock('@tauri-apps/api/event', { spy: true })

function Listener({ onEvent }: { onEvent: (ev: CoreEvent) => void }) {
  useCoreEvent(onEvent)
  return null
}

it('共用一次监听，分发给最新回调，全部卸载后可在新的后台连接中订阅', async () => {
  mockCore({})
  const listen = vi.mocked(events.listen).mockClear()
  const first = vi.fn()
  const second = vi.fn()
  const next = vi.fn()
  const a = render(<Listener onEvent={first} />)
  const b = render(<Listener onEvent={second} />)
  const event = { type: 'RootsChanged' }
  await emitEvent('core-event', event)
  expect(first).toHaveBeenCalledWith(event)
  expect(second).toHaveBeenCalledWith(event)
  a.rerender(<Listener onEvent={next} />)
  b.rerender(null)
  await emitEvent('core-event', event)
  expect(listen).toHaveBeenCalledTimes(1)
  expect(first).toHaveBeenCalledTimes(1)
  expect(second).toHaveBeenCalledTimes(1)
  expect(next).toHaveBeenCalledTimes(1)

  a.rerender(null)
  await flush()
  clearMocks()
  mockCore({})
  b.rerender(<Listener onEvent={second} />)
  await emitEvent('core-event', event)
  expect(listen).toHaveBeenCalledTimes(2)
  expect(second).toHaveBeenCalledTimes(2)
  expect(next).toHaveBeenCalledTimes(1)
})

it('注册尚未完成就卸载，旧监听不向新组件分发，注册完成后注销一次', async () => {
  mockCore({})
  const stop = vi.fn()
  let finish!: (fn: events.UnlistenFn) => void
  const listen = vi.mocked(events.listen).mockClear().mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
  const handler = vi.fn()
  const root = render(<Listener onEvent={handler} />)
  root.rerender(null)
  root.rerender(<Listener onEvent={handler} />)
  listen.mock.calls[0][1]({ event: 'core-event', id: 1, payload: { type: 'RootsChanged' } })
  expect(handler).not.toHaveBeenCalled()
  finish(stop)
  await emitEvent('core-event', { type: 'RootsChanged' })
  expect(stop).toHaveBeenCalledTimes(1)
  expect(handler).toHaveBeenCalledTimes(1)
})
