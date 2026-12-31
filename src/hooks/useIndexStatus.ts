import { useEffect } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { create } from 'zustand'
import type { IndexStatus } from '../types'
import { shareCoreSync, subscribeCoreEvent } from './useCoreEvent'

export const useIndexStore = create<{ status: IndexStatus | null }>(() => ({ status: null }))

export const syncIndexStatus = shareCoreSync(() => {
  let stale = false
  const unsubscribe = subscribeCoreEvent((ev) => {
    if (ev.type !== 'IndexProgress') return
    stale = true
    useIndexStore.setState({ status: ev })
  })
  invoke<IndexStatus>('index_status')
    .then((status) => {
      if (!stale) useIndexStore.setState({ status })
    })
    .catch((err) => console.warn('Could not read index progress', err))
  return () => {
    stale = true
    unsubscribe()
    useIndexStore.setState({ status: null })
  }
})

export function useIndexStatus(connected: boolean) {
  useEffect(() => syncIndexStatus(connected), [connected])
  return useIndexStore((s) => connected ? s.status : null)
}
