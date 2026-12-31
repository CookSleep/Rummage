// @vitest-environment jsdom

import { act } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { button, click, render } from '../test/tauri'
import Select from './Select'

const OPTIONS = [
  { label: '不限时间', value: 'any' },
  { label: '最近一周', value: 'week' },
  { label: '自定义', value: 'custom', display: '2024-01-01 至 2024-12-31' },
]

beforeEach(() => {
  // jsdom 没有 scrollIntoView，键盘移到的选项保持可见时用到
  Element.prototype.scrollIntoView = () => {}
})

describe('Select', () => {
  it('触发器的文字只有选中项，其余选项只用于撑宽', () => {
    render(<Select label="修改时间" value="week" onChange={vi.fn()} options={OPTIONS} />)
    const trigger = button('修改时间')
    expect(trigger.textContent).toBe('最近一周')
    // 每个选项都留有撑宽的占位，文字在 data-sizer 中由伪元素给出
    expect([...trigger.querySelectorAll('[data-sizer]')].map((el) => el.getAttribute('data-sizer'))).toEqual(['不限时间', '最近一周', '2024-01-01 至 2024-12-31'])
  })

  it('选中项有单独的显示文字时显示它', () => {
    render(<Select label="修改时间" value="custom" onChange={vi.fn()} options={OPTIONS} />)
    expect(button('修改时间').textContent).toBe('2024-01-01 至 2024-12-31')
  })

  it('点选选项后收起并传出', async () => {
    const onChange = vi.fn()
    render(<Select label="修改时间" value="any" onChange={onChange} options={OPTIONS} />)
    const trigger = button('修改时间')
    await click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) => el.textContent === '最近一周')!
    await click(option)
    expect(onChange).toHaveBeenCalledWith('week')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  })

  it('展开时 Esc 只收起菜单，不传给外层的弹窗', async () => {
    const outer = vi.fn()
    window.addEventListener('keydown', outer)
    render(<Select label="修改时间" value="any" onChange={vi.fn()} options={OPTIONS} />)
    const trigger = button('修改时间')
    expect(trigger.tagName).toBe('BUTTON')
    await click(trigger)
    await act(async () => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(outer).not.toHaveBeenCalled()
    window.removeEventListener('keydown', outer)
  })
})
