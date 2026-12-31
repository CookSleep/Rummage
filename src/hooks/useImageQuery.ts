import { useCallback, useEffect, useState, type RefObject } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { t } from '../i18n'
import type { ImageQuery, SearchHit, SimilarQuery } from '../types'
import { errorMessage } from '../lib/errors'
import { trimPeriod } from '../lib/format'
import { hitPreviewUrl, hitRegion } from '../lib/media'
import { isTauri } from '../lib/platform'
import { showToast } from '../components/Toast'

/** 以图搜图可用的格式，同 src-tauri/src/image_query.rs 的 `IMAGE_EXTS` */
const IMAGE_NAME = /\.(jpe?g|png|webp|bmp|tiff?|gif|heic|heif|avif)$/i
const IMAGE_TYPE = /^image\/(jpeg|png|webp|bmp|tiff|gif|heic|heif|avif)$/

export function useImageQuery(inputRef: RefObject<HTMLInputElement | null>, setOverlayOpen: (open: boolean) => void) {
  const [image, setImage] = useState<ImageQuery | null>(null)
  // 找相似的：显示为搜索框中的标记，清除后回到原来的文字搜索
  const [similar, setSimilar] = useState<SimilarQuery | null>(null)
  // 以图搜图与图片找相似的时附加的文字描述，换图片或清除时清空
  const [note, setNote] = useState('')
  const [dragging, setDragging] = useState(false)

  const clearImage = () => {
    setImage(null)
    setSimilar(null)
    setNote('')
  }

  // 用结果最匹配的片段（视频、长图为命中的那一段，文档为命中的片段）找相似的；普通图片（不是长图切片）可以加文字描述，
  // 加描述要重新读图，占位文件和离线设备上的图片读不到，不提供
  const searchSimilar = useCallback((hit: SearchHit) => {
    const seg = hit.segments[0]
    const describable = hit.kind === 'image' && !hit.cloud && !hit.offline && !hitRegion(hit)
    const preview = hitPreviewUrl(hit)
    setSimilar({ fileId: hit.fileId, segmentId: seg?.segmentId ?? null, name: hit.name, kind: hit.kind, describable, preview })
    setImage(null)
    setNote('')
    setOverlayOpen(false)
  }, [setOverlayOpen])

  const pickImage = () => {
    invoke<ImageQuery | null>('pick_image')
      .then((img) => {
        if (!img) return
        setSimilar(null)
        setImage(img)
        setNote('')
      })
      .catch((err) => console.warn('Could not open image picker', err))
  }

  // 把图片拖进窗口或粘贴图片即以图搜图（src-tauri/src/image_query.rs）。
  // 拖动状态只用于显示提示层；松开后由 Rust 侧把图片换成令牌，以 `image-drop` 推来，没有图片时为 null。
  // 粘贴的图片没有路径，内容以 Base64 交给 Rust 侧存成文件后换回令牌
  useEffect(() => {
    if (!isTauri) return
    // 有弹窗（设置、失败文件等）打开时拖入、粘贴不搜索，也不显示提示层
    const modalOpen = () => !!document.querySelector('[aria-modal="true"]')
    const applyImage = (img: ImageQuery) => {
      setOverlayOpen(false)
      setSimilar(null)
      setImage(img)
      setNote('')
    }
    // 焦点在结果、筛选条的复选框上时也能粘贴；在其他输入框（如自定义日期）中照常粘贴。
    // 剪贴板中有文字时照常粘贴：从表格、文档中复制的文字常附带一张渲染图；只有空白的不算。
    // 系统不认识的格式（如 HEIC）类型为空，与 Rust 侧一样按扩展名或类型判断，不是可用图片的不读取内容
    const onPaste = (e: ClipboardEvent) => {
      const el = e.target
      const editable = el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.type !== 'checkbox') || (el instanceof HTMLElement && el.isContentEditable)
      if (!e.clipboardData || modalOpen() || (editable && el !== inputRef.current)) return
      if (e.clipboardData.getData('text/plain').trim()) return
      const files = Array.from(e.clipboardData.items).filter((i) => i.kind === 'file')
      if (!files.length) return
      e.preventDefault()
      const file = files.map((i) => i.getAsFile()).find((f) => f && (IMAGE_NAME.test(f.name) || IMAGE_TYPE.test(f.type)))
      if (!file) {
        showToast(t('errors.paste'))
        return
      }
      new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result as string)
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(file)
      })
        .then((url) => invoke<ImageQuery>('paste_image', { data: url.slice(url.indexOf(',') + 1), name: file.name, mime: file.type }))
        .then(applyImage)
        .catch((err) => {
          console.warn('Could not read pasted image', err)
          // 读不出文件内容（如复制后文件被移走）时浏览器给出的是英文说明
          showToast(trimPeriod(err instanceof DOMException ? t('errors.pasteFailed') : errorMessage(err, t('errors.pasteFailed'))), 'error')
        })
    }
    window.addEventListener('paste', onPaste)
    const unDrag = getCurrentWebview().onDragDropEvent((e) => {
      setDragging(!modalOpen() && (e.payload.type === 'enter' || e.payload.type === 'over'))
    })
    const unDrop = listen<ImageQuery | null>('image-drop', (e) => {
      if (modalOpen()) return
      if (!e.payload) {
        showToast(t('errors.drop'))
        return
      }
      applyImage(e.payload)
    })
    return () => {
      window.removeEventListener('paste', onPaste)
      void unDrag.then((fn) => fn())
      void unDrop.then((fn) => fn())
    }
  }, [inputRef, setOverlayOpen])

  return { image, similar, note, setNote, dragging, pickImage, clearImage, searchSimilar }
}
