// @vitest-environment jsdom

import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'

/** 登记过的返回键层数 */
const pushes = vi.hoisted(() => ({ count: 0 }))
vi.mock('../lib/back', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../lib/back')>()
  return {
    ...mod,
    pushBackLayer: (close: () => void) => {
      pushes.count++
      return mod.pushBackLayer(close)
    },
  }
})

import { render } from '../test/tauri'
import { handleBack } from '../lib/back'
import DateRangePopover from './DateRangePopover'

describe('DateRangePopover', () => {
  it('点外面收起与 Esc 共用一层返回键：按一次只收起一次', () => {
    const onClose = vi.fn()
    render(<DateRangePopover from="" to="" onApply={vi.fn()} onClose={onClose} />)
    expect(pushes.count).toBe(1)
    act(() => {
      handleBack()
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
