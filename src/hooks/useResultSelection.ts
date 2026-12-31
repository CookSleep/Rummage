import { useCallback, useMemo, useRef, useState } from 'react'
import type { SearchHit, SearchResults } from '../types'
import type { Masonry } from '../lib/masonry'

/** 按当前显示的结果移动选区。布局变化时保持选中项可见，换一组结果时清除选择。 */
export function useResultSelection(results: SearchResults | null, setOverlayOpen: (open: boolean) => void, remember: () => void) {
  const allHits = useMemo(() => results?.hits ?? [], [results])
  // 匹配度较低的结果由核心排在最后，默认折叠
  const [showLow, setShowLow] = useState(false)
  const lowCount = useMemo(() => allHits.filter((h) => h.lowRelevance).length, [allHits])
  const mainCount = allHits.length - lowCount
  const hits = useMemo(() => (showLow ? allHits : allHits.slice(0, mainCount)), [allHits, showLow, mainCount])
  const [selected, setSelected] = useState<number | null>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const headerRef = useRef<HTMLElement>(null)
  const layoutRef = useRef<Masonry | null>(null)
  const selectedRef = useRef<number | null>(null)
  selectedRef.current = selected
  const hitsRef = useRef(hits)
  hitsRef.current = hits
  // 上一次布局对应的结果列表
  const layoutHitsRef = useRef<SearchHit[] | null>(null)

  // 把卡片滚动到可视区域内（留出顶部搜索栏）
  const scrollIntoView = useCallback((idx: number) => {
    const box = layoutRef.current?.boxes[idx]
    const grid = gridRef.current
    if (!box || !grid) return
    const top = grid.getBoundingClientRect().top + box.y
    const header = (headerRef.current?.offsetHeight ?? 0) + 8
    const bottom = window.innerHeight - 8
    if (top < header) mainRef.current?.scrollBy({ top: top - header })
    else if (top + box.height > bottom) mainRef.current?.scrollBy({ top: top + box.height - bottom })
  }, [])

  // 同一组结果的布局变化（详情栏收起或展开、窗口缩放）后，选中的卡片可能移出视野，滚回来；新结果的布局不滚动
  const onLayout = useCallback((layout: Masonry) => {
    layoutRef.current = layout
    const same = layoutHitsRef.current === hitsRef.current
    layoutHitsRef.current = hitsRef.current
    if (same && selectedRef.current !== null) scrollIntoView(selectedRef.current)
  }, [scrollIntoView])

  // 单击选中并在详情栏显示，不改变布局，双击就是指针下那张卡片的原生双击；窄窗口时打开盖在网格上的详情栏
  const onSelect = useCallback((idx: number) => {
    setSelected(idx)
    setOverlayOpen(true)
    gridRef.current?.focus({ preventScroll: true })
    remember()
  }, [remember, setOverlayOpen])

  // 新结果到达时清除选择并关闭窄窗口的详情栏，旧下标对应的已是别的文件；
  // 在渲染中立即处理，不让旧下标配上新结果渲染一次（会为错的文件请求详情）。
  // 结果的文件与顺序都没变（如后台服务重连后重搜）时保留选择
  const [lastResults, setLastResults] = useState(results)
  if (results !== lastResults) {
    setLastResults(results)
    const a = results?.hits ?? []
    const b = lastResults?.hits ?? []
    const same = a.length === b.length && a.every((h, idx) => h.fileId === b[idx].fileId && h.lowRelevance === b[idx].lowRelevance)
    if (!same) {
      setSelected(null)
      setOverlayOpen(false)
      setShowLow(false)
    }
  }

  // 收起时选中的若是折叠区中的结果，取消选择
  const toggleLow = () => {
    if (showLow && selected !== null && selected >= mainCount) {
      setSelected(null)
      setOverlayOpen(false)
    }
    setShowLow(!showLow)
  }

  return {
    allHits, hits, selected, setSelected, onSelect, showLow, lowCount, mainCount, toggleLow,
    gridRef, mainRef, headerRef, layoutRef, onLayout, scrollIntoView,
  }
}
