import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage } from '../i18n'
import type { FileInfo, SearchHit } from '../types'
import { copyWithToast } from '../lib/clipboard'
import { errorMessage } from '../lib/errors'
import { canFindSimilar, formatSize, formatTime, indexStateText, kindLabel, matchPercent, matchText, openAtText } from '../lib/format'
import { hitPosition } from '../lib/media'
import { isAndroid, isTauri } from '../lib/platform'
import { useCoreEvent } from '../hooks/useCoreEvent'
import { renderMessage } from './ConfirmDialog'
import { CloseIcon, FolderIcon, KindIcon, OpenIcon, PanelCollapseIcon, ShareIcon, SimilarIcon } from './icons'
import Preview from './Preview'
import { HoverTip } from './Tip'
import PathText from './PathText'
import TooltipButton from './TooltipButton'

/** 详情栏宽度（px）；窗口不窄于 `PANEL_OVERLAY_BELOW` 时详情栏常驻右侧、网格让出这么宽，否则选中结果后覆盖整个窗口 */
export const PANEL_WIDTH = 400
export const PANEL_OVERLAY_BELOW = 900
/** 建索引期间刷新详情的最短间隔（ms） */
const REFRESH_MS = 2000

/** 在 el 中拖选了文字：这时点击不复制、不打开，留给用户复制选中的部分 */
function selectedIn(el: HTMLElement) {
  const sel = window.getSelection()
  return !!sel && !sel.isCollapsed && sel.containsNode(el, true)
}

/** 点击文件名、路径时复制 */
function copyField(el: HTMLElement, text: string, what: string) {
  if (!selectedIn(el)) void copyWithToast(text, what)
}

const COPY_TEXT = 'cursor-pointer text-left transition duration-200 hover:text-tone-blue'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="min-w-14 whitespace-nowrap text-fg-faint">{label}</dt>
      <dd className="min-w-0 text-fg-body [overflow-wrap:anywhere]">{children}</dd>
    </>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 text-xs font-medium text-fg-muted">{title}</h3>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 py-1 text-xs">{children}</dl>
    </section>
  )
}

interface DetailsProps {
  hit: SearchHit
  query: string
  onOpen: () => void
  onReveal: () => void
  onSimilar: () => void
  /** 为空时不显示“分享”（Windows） */
  onShare?: () => void
}

/** 选中结果的预览、文件信息与索引情况 */
function Details({ hit, query, onOpen, onReveal, onSimilar, onShare }: DetailsProps) {
  const [info, setInfo] = useState<FileInfo | null>(null)
  // 默认程序能跳到命中位置时按钮写“打开到 03:12”，打开时由 SearchPage 带上同一个位置
  const at = hitPosition(hit)
  const [canJump, setCanJump] = useState(false)
  const [error, setError] = useState<unknown>(null)
  // 建索引期间按进度事件递增，触发重新读取详情
  const [tick, setTick] = useState(0)
  const lastFetch = useRef(0)

  useEffect(() => {
    if (!isTauri) return
    let active = true
    lastFetch.current = Date.now()
    invoke<FileInfo>('file_details', { fileId: hit.fileId })
      .then((i) => {
        if (!active) return
        setInfo(i)
        setError(null)
      })
      .catch((err) => {
        console.warn('Could not read file details', err)
        if (active) setError(err ?? new Error(''))
      })
    return () => {
      active = false
    }
    // 换文件时整个组件按 key 重新挂载
  }, [tick])

  useEffect(() => {
    if (!isTauri || !at) return
    let active = true
    invoke<boolean>('can_open_at', { fileId: hit.fileId })
      .then((ok) => {
        if (active) setCanJump(ok)
      })
      .catch((err) => console.warn('Could not find default application', err))
    return () => {
      active = false
    }
    // 只看有没有位置；同一个文件的默认程序不随命中位置变化
  }, [hit.fileId, Boolean(at)])

  // 索引进度变化时刷新当前文件的状态，最多每 REFRESH_MS 一次，间隔内到达的事件合并到间隔末尾
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useCoreEvent((ev) => {
    if (ev.type !== 'IndexProgress' || timer.current) return
    const wait = Math.max(0, lastFetch.current + REFRESH_MS - Date.now())
    timer.current = setTimeout(() => {
      timer.current = null
      setTick((t) => t + 1)
    }, wait)
  })
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  const match = matchText(hit)
  const width = info?.width ?? hit.width
  const height = info?.height ?? hit.height

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-5 pb-5 [scrollbar-gutter:stable_both-edges]">
        <Preview hit={hit} query={query} onOpen={onOpen} />

        <Section title={t('common.file')}>
          <Row label={t('common.path')}>
            <button type="button" data-selectable-text onClick={(e) => copyField(e.currentTarget, hit.path, t('common.path'))} className={COPY_TEXT}>
              <PathText path={hit.path} />
              <HoverTip label={t('common.copyPath')} />
            </button>
          </Row>
          <Row label={t('common.type')}>{kindLabel(hit.kind)}{info?.ext ? t('results.extension', { ext: info.ext }) : ''}</Row>
          <Row label={t('common.size')}>{formatSize(info?.size ?? hit.size)}</Row>
          <Row label={t('common.modified')}>{formatTime(info?.mtime ?? hit.mtime)}</Row>
          {(hit.kind === 'image' || hit.kind === 'video') && width && height ? <Row label={t('results.dimensions')}>{width} × {height}</Row> : null}
          {hit.offline && <Row label={t('results.location')}>{hit.missing ? t('results.missing') : t('common.offline')}</Row>}
          {hit.cloud && <Row label={t('results.location')}>{t('common.cloud')}</Row>}
        </Section>

        <Section title={t('results.index')}>
          {match && <Row label={t('results.matched')}>{match}</Row>}
          {matchPercent(hit) && <Row label={t('results.match')}>{matchPercent(hit)}</Row>}
          {error !== null ? (
            <Row label={t('common.status')}>{renderMessage(errorMessage(error, t('results.readFailed')), 'font-semibold')}</Row>
          ) : !info ? (
            <Row label={t('common.status')}>{t('results.reading')}</Row>
          ) : (
            <>
              <Row label={t('common.status')}>{renderMessage(indexStateText(info), 'font-semibold')}</Row>
              {info.indexedAt !== null && <Row label={t('results.indexedAt')}>{formatTime(info.indexedAt)}</Row>}
              {info.segments > 0 && <Row label={t('results.segments')}>{t('results.segmentCount', { count: info.segments })}</Row>}
            </>
          )}
        </Section>
      </div>

      <div className="flex items-center gap-1 border-t border-line px-5 pb-[calc(0.75rem+var(--safe-bottom))] pt-3">
        {canFindSimilar(hit) && (
          <TooltipButton onClick={onSimilar} tooltip={t('results.similar')} className={ICON_BUTTON}>
            <SimilarIcon kind={hit.kind} className="h-4 w-4" />
          </TooltipButton>
        )}
        {onShare && (
          <TooltipButton onClick={onShare} tooltip={t('common.share')} className={ICON_BUTTON}>
            <ShareIcon className="h-4 w-4" />
          </TooltipButton>
        )}
        <TooltipButton onClick={onReveal} tooltip={isAndroid ? t('results.reveal') : t('results.explorer')} className={ICON_BUTTON}>
          <FolderIcon className="h-4 w-4" />
        </TooltipButton>
        <button type="button" onClick={onOpen} className="ml-auto inline-flex flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-blue-500 px-4 py-2 text-sm font-medium text-white transition duration-200 hover:bg-blue-600">
          <OpenIcon className="h-4 w-4" />
          {at && canJump ? openAtText(at) : t('common.open')}
        </button>
      </div>
    </>
  )
}

/** 底部只有图标的次要按钮，说明在气泡里 */
const ICON_BUTTON = 'rounded-xl p-2.5 text-fg-secondary transition duration-200 hover:bg-fill-hover'

interface Props {
  /** 选中的结果；为空时显示占位文字 */
  hit: SearchHit | undefined
  /** 文字查询，文档预览中高亮其中的词；以图搜图与“找相似的”为空 */
  query: string
  /** 窄窗口时为覆盖整个窗口的详情页，按钮为关闭；否则为右侧常驻、按钮为收起 */
  overlay: boolean
  /** 窗口高度，长图预览据此定高 */
  viewportHeight: number
  /** 后台服务是否已连接；变化时详情与预览（片段正文、图片、音视频）重新挂载、重新读取 */
  connected: boolean
  onHide: () => void
  onOpen: () => void
  onReveal: () => void
  onSimilar: () => void
  /** 为空时不显示“分享”（Windows） */
  onShare?: () => void
}

/**
 * 右侧详情栏：不是弹窗，不抢焦点。宽窗口时有结果就常驻（可收起），单击只更新内容、不改变布局，
 * 双击就是指针下那张卡片的原生双击；窄窗口时选中结果后覆盖整个窗口，内部滚动
 */
export default function DetailPanel({ hit, query, overlay, viewportHeight, connected, onHide, onOpen, onReveal, onSimilar, onShare }: Props) {
  useLanguage()
  // 长图预览的高度（px，Preview 的 `--long-image-max`）：除去详情栏的标题行与底部按钮（约 140），再留出下面“文件”一节的标题和第一行，
  // 不把文件信息完全挤出可见范围。详情栏可以滚动，窗口很矮时仍保留 320
  const longImageMax = Math.max(320, viewportHeight - 220)
  return (
    <aside
      aria-label={t('results.details')}
      style={{ ...(overlay ? {} : { width: PANEL_WIDTH }), '--long-image-max': `${longImageMax}px` } as CSSProperties & { '--long-image-max': string }}
      className={`fixed bottom-0 right-0 top-0 z-30 flex max-w-full flex-col ${
        overlay ? 'left-0 bg-chrome' : 'border-l border-white/50 bg-surface backdrop-blur-xl ring-1 ring-edge dark:border-white/[0.08]'
      }`}
    >
      {/* 收起按钮与收起后的“展开详情栏”按钮同位置、同大小 */}
      <div className="flex items-start gap-3 pb-3 pl-5 pr-3 pt-[calc(1.25rem+var(--safe-top))]">
        {hit && (
          <>
            <KindIcon kind={hit.kind} className="mt-2 h-5 w-5 flex-shrink-0 text-gray-400" />
            <button type="button" onClick={(e) => copyField(e.currentTarget, hit.name, t('results.filename'))} className={`mt-2 min-w-0 flex-1 break-all text-sm font-semibold text-fg ${COPY_TEXT}`}>
              {hit.name}
              <HoverTip label={t('results.copyName')} />
            </button>
          </>
        )}
        <button
          type="button"
          onClick={onHide}
          aria-label={overlay ? t('results.closeDetails') : t('results.collapse')}
          className="btn-icon ml-auto flex-shrink-0 rounded-full border border-transparent p-2"
        >
          {overlay ? <CloseIcon className="h-4 w-4" /> : <PanelCollapseIcon className="h-4 w-4" />}
          <HoverTip label={overlay ? t('results.closeEsc') : t('results.collapseSpace')} />
        </button>
      </div>
      {hit ? (
        <Details key={`${hit.fileId}-${connected}`} hit={hit} query={query} onOpen={onOpen} onReveal={onReveal} onSimilar={onSimilar} onShare={onShare} />
      ) : (
        <p className="flex flex-1 items-center justify-center px-5 pb-16 text-sm text-fg-faint">{t('results.select')}</p>
      )}
    </aside>
  )
}
