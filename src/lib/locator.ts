/** 文档的内嵌媒体，对应 Rust `rummage_extract::media::Embedded::locator` */
export interface Embed {
  kind: 'image' | 'audio' | 'video'
  /** 在文档中的序号，从 1 起 */
  n: number
  /** PDF 的页码 */
  page?: number
  /** 演示文稿的幻灯片号 */
  slide?: number
  /** 表格的工作表名 */
  sheet?: string
  /** 图片的像素宽高 */
  width?: number
  height?: number
}

interface Locator {
  heading?: string | null
  line_start?: number
  line_end?: number
  page_start?: number
  page_end?: number
  slide_start?: number
  slide_end?: number
  start_ms?: number
  end_ms?: number
  region?: { x: number; y: number; width: number; height: number }
  embed?: Embed
}

// 卡片会连续读取同一片段的预览、位置与打开参数，只缓存最近一次解析。
let last: { json: string; value: Locator } | undefined

export function parseLocator(locatorJson: string): Locator {
  if (last?.json === locatorJson) return last.value
  try {
    const v = JSON.parse(locatorJson)
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
    last = { json: locatorJson, value: v }
    return v
  } catch {
    return {}
  }
}
