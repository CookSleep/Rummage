// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest'
import { render } from '../test/tauri'
import { handleBack } from '../lib/back'
import { lockScroll, useModalLayer } from './useModalLayer'

function Modal({ onClose }: { onClose: () => void }) {
  useModalLayer(onClose)
  return null
}

const overflow = () => document.documentElement.style.overflow

describe('useModalLayer', () => {
  it('滚动锁定按层数计数：最后一层解除时才恢复', () => {
    const first = lockScroll()
    const second = lockScroll()
    expect(overflow()).toBe('hidden')
    first()
    expect(overflow()).toBe('hidden')
    // 重复解除同一层不影响其他层
    first()
    expect(overflow()).toBe('hidden')
    second()
    expect(overflow()).toBe('')
  })

  it('嵌套的弹窗先关上面的一层时，背后页面仍保持锁定', () => {
    const { rerender } = render(
      <>
        <Modal onClose={vi.fn()} />
        <Modal onClose={vi.fn()} />
      </>,
    )
    expect(overflow()).toBe('hidden')
    rerender(<Modal onClose={vi.fn()} />)
    expect(overflow()).toBe('hidden')
    rerender(<></>)
    expect(overflow()).toBe('')
  })

  it('返回键只关闭最上面的一层', () => {
    const below = vi.fn()
    const above = vi.fn()
    render(
      <>
        <Modal onClose={below} />
        <Modal onClose={above} />
      </>,
    )
    handleBack()
    expect(above).toHaveBeenCalledTimes(1)
    expect(below).not.toHaveBeenCalled()
  })
})
