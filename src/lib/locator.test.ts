import { expect, it } from 'vitest'
import { locatorText } from './format'
import { parseLocator } from './locator'
import { embedOf, timeRange } from './media'

it('文档内嵌视频的文字、预览与时间范围使用同一份位置', () => {
  const json = '{"embed":{"kind":"video","n":1,"slide":2},"start_ms":0,"end_ms":3500}'
  const loc = parseLocator(json)
  expect(locatorText(json)).toBe('第 2 张幻灯片中的视频 00:00–00:03')
  expect(embedOf(json)).toBe(loc.embed)
  expect(timeRange(json)).toEqual({ start: 0, end: 3500 })
})

it.each(['损坏', 'null', '[]', '1', '"文本"'])('无效位置 %s 不提供文字、预览或时间', (json) => {
  expect(parseLocator(json)).toEqual({})
  expect(locatorText(json)).toBe('')
  expect(embedOf(json)).toBeNull()
  expect(timeRange(json)).toBeNull()
})
