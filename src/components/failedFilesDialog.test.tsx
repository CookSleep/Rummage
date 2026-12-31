// @vitest-environment jsdom

import { act } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { dialog, flush, mockCore, render } from '../test/tauri'
import FailedFilesDialog from './FailedFilesDialog'

afterEach(() => vi.unstubAllGlobals())

it('长列表滚动时只挂载附近的行，宽度变化时丢弃屏外行高并重测可见行', async () => {
  const resize = new Map<Element, () => void>()
  vi.stubGlobal('ResizeObserver', class {
    constructor(private callback: ResizeObserverCallback) {}
    observe(el: Element) {
      resize.set(el, () => this.callback([{ target: el } as ResizeObserverEntry], this))
    }
    unobserve(el: Element) {
      resize.delete(el)
    }
    disconnect() {
      resize.clear()
    }
  })
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(76)
  const files = Array.from({ length: 150 }, (_, i) => ({
    fileId: i + 1, name: `${i}.txt`, path: `D:\\资料\\${i}.txt`, kind: 'document',
    reason: null, failedAt: i, retryable: true,
  }))
  mockCore({ failed_files: () => ({ files, total: files.length, retryable: files.length }) })
  render(<FailedFilesDialog onClose={vi.fn()} />)
  await flush()

  const rows = () => [...dialog().querySelectorAll<HTMLElement>('[data-id]')]
  const first = rows()[0]
  const list = first.parentElement!.parentElement!
  Object.defineProperty(first, 'offsetHeight', { value: 160 })
  act(() => resize.get(first)!())
  expect(rows()[1].style.top).toBe('160px')

  act(() => {
    list.scrollTop = 5000
    list.dispatchEvent(new Event('scroll'))
  })
  expect(rows().length).toBeLessThan(20)
  expect(first.isConnected).toBe(false)
  const visible = rows().find((row) => row.dataset.id === '65')!
  expect(visible.style.top).toBe(`${160 + 63 * 76}px`)

  Object.defineProperty(list, 'clientWidth', { value: 400 })
  Object.defineProperty(visible, 'offsetHeight', { value: 120 })
  act(() => resize.get(list)!())
  expect(visible.style.top).toBe(`${64 * 76}px`)
  expect(rows().find((row) => row.dataset.id === '66')?.style.top).toBe(`${64 * 76 + 120}px`)
})
