// @vitest-environment jsdom

import { act } from 'react'
import { describe, expect, it } from 'vitest'
import { render, text } from '../test/tauri'
import TruncatedText from './TruncatedText'

const PATH = 'D:\\照片\\2024\\旅行'

/** 给元素设定内容与可见区域的宽度，模拟是否被截断 */
function size(el: HTMLElement, scrollWidth: number, clientWidth: number) {
  Object.defineProperty(el, 'scrollWidth', { value: scrollWidth, configurable: true })
  Object.defineProperty(el, 'clientWidth', { value: clientWidth, configurable: true })
  Object.defineProperty(el, 'scrollHeight', { value: 20, configurable: true })
  Object.defineProperty(el, 'clientHeight', { value: 20, configurable: true })
}

function hover(el: HTMLElement) {
  // jsdom 没有 elementFromPoint，气泡定位时用到
  document.elementFromPoint = () => el
  act(() => {
    el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
  })
}

/** 气泡挂在 body 上，文字出现两次（原文与气泡）时说明气泡已显示 */
const shownTimes = () => text().split(PATH).length - 1

describe('TruncatedText', () => {
  it('没有被截断时悬停不显示气泡', () => {
    const { container } = render(<TruncatedText text={PATH} className="truncate" />)
    const el = container.querySelector('span')!
    size(el, 100, 100)
    hover(el)
    expect(shownTimes()).toBe(1)
  })

  it('被截断时悬停显示完整内容，移开后收起', () => {
    const { container } = render(<TruncatedText text={PATH} className="truncate" />)
    const el = container.querySelector('span')!
    size(el, 300, 100)
    hover(el)
    expect(shownTimes()).toBe(2)
    act(() => {
      el.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }))
    })
    expect(shownTimes()).toBe(1)
  })
})
