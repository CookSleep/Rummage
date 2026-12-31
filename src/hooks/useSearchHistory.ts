import { useCallback, useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { isTauri } from '../lib/platform'

export function useSearchHistory(text: string, setText: (text: string) => void, tagged: boolean) {
  // 搜索历史：点击空的输入框或在其中按向下键时显示；用户确认了一次文字搜索（回车、选中或打开结果、点选历史）才记录
  const [history, setHistory] = useState<string[]>([])
  const [historyOpen, setHistoryOpen] = useState(false)
  // 文字查询：以图搜图与找相似时为空
  const textQuery = tagged ? '' : text.trim()
  const textQueryRef = useRef('')
  textQueryRef.current = textQuery
  const rememberedRef = useRef('')
  // 换了查询或清空后，再次搜索同一查询也要更新为最近
  useEffect(() => {
    rememberedRef.current = ''
  }, [text, tagged])

  const remember = useCallback((q = textQueryRef.current) => {
    if (!q || q === rememberedRef.current) return
    rememberedRef.current = q
    invoke('add_history', { query: q }).catch((err) => console.warn('Could not save search history', err))
  }, [])

  // 每次显示前重新读取，刚记下的搜索和设置中的清空都能反映出来
  const historyShown = historyOpen && !text && !tagged
  useEffect(() => {
    if (!isTauri || !historyShown) return
    let active = true
    invoke<string[]>('get_history')
      .then((list) => {
        if (active) setHistory(list)
      })
      .catch((err) => console.warn('Could not load search history', err))
    return () => {
      active = false
    }
  }, [historyShown])

  const pickHistory = (q: string) => {
    setText(q)
    setHistoryOpen(false)
    remember(q)
  }

  const removeHistory = (q: string) => {
    invoke('remove_history', { query: q })
      .then(() => setHistory((h) => h.filter((x) => x !== q)))
      .catch((err) => console.warn('Could not delete search history', err))
  }

  return { textQuery, history: historyShown ? history : [], setHistoryOpen, pickHistory, removeHistory, remember }
}
