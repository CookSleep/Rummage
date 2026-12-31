import { useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react'
import type { ImageQuery, SimilarQuery } from '../types'
import { moveSelection, type Direction } from '../lib/masonry'
import { isAndroid } from '../lib/platform'
import { revealFile } from '../lib/reveal'
import type { useResultSelection } from './useResultSelection'

const ARROWS: Record<string, Direction> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
}

interface Options {
  inputRef: RefObject<HTMLInputElement | null>
  selection: ReturnType<typeof useResultSelection>
  image: ImageQuery | null
  similar: SimilarQuery | null
  note: string
  historyShown: boolean
  setHistoryOpen: (open: boolean) => void
  overlay: boolean
  setOverlayOpen: Dispatch<SetStateAction<boolean>>
  clear: () => void
  remember: () => void
  onOpen: (idx: number) => void
  wide: boolean
  toggleCollapsed: () => void
}

export function useSearchKeyboard(options: Options) {
  const latest = useRef(options)
  latest.current = options

  // 键盘操作：方向键按卡片位置移动选择，Enter 打开，Ctrl+Enter 在资源管理器中显示，
  // 空格收起或展开详情栏（窄窗口时为关闭或打开），Esc 先关窄窗口盖着的详情栏、再清空搜索；全屏播放时都不处理
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const {
        inputRef, selection, image, similar, note, historyShown, setHistoryOpen,
        overlay, setOverlayOpen, clear, remember, onOpen, wide, toggleCollapsed,
      } = latest.current
      const { gridRef, layoutRef, hits, selected, setSelected, scrollIntoView } = selection
      // 全屏播放时按键都交给播放器，不收起详情栏（视频随之卸载会退出全屏）。全屏时空格由这里切换播放：
      // 焦点不在视频上时原生控件不响应，焦点在控件的按钮（如刚点过的全屏按钮）上时空格会按下那个按钮。
      // Esc 只退出全屏（WebView 已自行退出时调用会失败，忽略），不关详情栏、不清空搜索
      const fs = document.fullscreenElement
      if (fs) {
        if (e.key === ' ' && fs instanceof HTMLVideoElement) {
          e.preventDefault()
          if (fs.paused) void fs.play().catch(() => {})
          else fs.pause()
        }
        if (e.key === 'Escape') document.exitFullscreen().catch(() => {})
        return
      }
      // 焦点在播放器上时空格与方向键交给它
      if (e.target instanceof HTMLMediaElement && e.key !== 'Escape') return
      // 有弹窗（设置、失败文件、更新日志、确认框等）打开时按键交给它
      if (document.querySelector('[aria-modal="true"]')) return
      const el = document.activeElement
      const inInput = el === inputRef.current && inputRef.current !== null
      // 焦点在搜索框以外的输入框（如“自定义日期”）中时按键交给它
      if (!inInput && (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.type !== 'checkbox'))) return
      // 焦点在按钮、筛选条的复选框和下拉框上时 Enter 和空格交给它们自己
      const onButton = el instanceof HTMLButtonElement || (el instanceof HTMLInputElement && !inInput) || el?.getAttribute('role') === 'button'
      // 退格清除以图搜图、找相似的标记：能加描述的在描述为空时、在描述框中按，按住退格删完描述时不连带清除；
      // 不能加描述的没有输入框，焦点在哪里都可以
      const describable = image !== null || similar?.describable === true
      if (e.key === 'Backspace' && (image || similar) && (!describable || (inInput && !note))) {
        if (e.repeat) return
        e.preventDefault()
        clear()
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        if (historyShown) setHistoryOpen(false)
        else if (overlay) setOverlayOpen(false)
        else clear()
        return
      }
      // 搜索框里按 Enter 只记下这次搜索，不打开选中的结果；手机上同时收起键盘，露出结果
      if (e.key === 'Enter' && inInput) {
        remember()
        if (isAndroid) inputRef.current?.blur()
        return
      }
      if (!hits.length) return
      if (e.key === 'Enter' && selected !== null && !onButton) {
        e.preventDefault()
        if (!e.ctrlKey) {
          onOpen(selected)
          return
        }
        remember()
        void revealFile(hits[selected].fileId, hits[selected].path)
        return
      }
      const dir = ARROWS[e.key]
      if (dir) {
        // 输入框中左右键移动光标，上键不处理
        if (inInput && dir !== 'down') return
        e.preventDefault()
        const boxes = layoutRef.current?.boxes ?? []
        const next = selected === null ? 0 : moveSelection(boxes, selected, dir)
        // 在一列的最上面再按上键回到输入框；窄窗口的详情页盖住了输入框，不回去
        if (dir === 'up' && next === selected) {
          if (!overlay) inputRef.current?.focus()
          return
        }
        setSelected(next)
        scrollIntoView(next)
        if (inInput) gridRef.current?.focus({ preventScroll: true })
        return
      }
      if (inInput || e.ctrlKey || e.altKey || e.metaKey) return
      if (e.key === ' ' && onButton) return
      if (e.key === ' ') {
        e.preventDefault()
        if (wide) toggleCollapsed()
        else if (selected !== null) setOverlayOpen((o) => !o)
        return
      }
      // 在结果中直接打字时回到输入框继续输入；窄窗口的详情页盖住了输入框，不跳过去
      if (e.key.length === 1 && !overlay) inputRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
