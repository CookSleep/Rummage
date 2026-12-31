import { useEffect, useRef } from 'react'
import { listen } from '@tauri-apps/api/event'
import type { CoreEvent } from '../types'
import { isTauri } from '../lib/platform'

type Handler = (ev: CoreEvent) => void

const subscribers = new Set<Handler>()
let stop: (() => void) | undefined

/** 同一窗口只注册一个 Tauri 监听。最后一个订阅者离开时立即停止分发，注册完成后再注销。 */
export function subscribeCoreEvent(handler: Handler) {
  subscribers.add(handler)
  if (subscribers.size === 1 && isTauri) {
    let active = true
    const listening = listen<CoreEvent>('core-event', (e) => {
      if (!active) return
      for (const fn of subscribers) fn(e.payload)
    }).catch((err) => console.warn('Could not subscribe to service events', err))
    stop = () => {
      active = false
      void listening.then((unlisten) => unlisten?.()).catch((err) => console.warn('Could not unsubscribe from service events', err))
    }
  }
  return () => {
    subscribers.delete(handler)
    if (subscribers.size) return
    stop?.()
    stop = undefined
  }
}

/** 回调随渲染更新，订阅持续到组件卸载。 */
export function useCoreEvent(onEvent: Handler) {
  const ref = useRef(onEvent)
  ref.current = onEvent
  useEffect(() => subscribeCoreEvent((ev) => ref.current(ev)), [])
}

/** 共用同一份快照与事件订阅，最后一个使用者离开时释放。 */
export function shareCoreSync(start: () => () => void) {
  let users = 0
  let release: () => void
  return (connected: boolean) => {
    if (!isTauri || !connected) return
    if (++users === 1) release = start()
    return () => {
      if (--users === 0) release()
    }
  }
}
