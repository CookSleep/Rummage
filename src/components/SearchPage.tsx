import { useCallback, useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage } from '../i18n'
import type { Appearance, CoreStatus, SearchHit } from '../types'
import { useBackLayer } from '../hooks/useBackLayer'
import { useImageQuery } from '../hooks/useImageQuery'
import { syncIndexStatus } from '../hooks/useIndexStatus'
import { lockScroll } from '../hooks/useModalLayer'
import { useParamStore, useSyncParams } from '../hooks/useParamValues'
import { setUpdateModalOpen, useReleaseUpdates } from '../hooks/useReleaseUpdates'
import { useResultSelection } from '../hooks/useResultSelection'
import { useSearch } from '../hooks/useSearch'
import { useSearchHistory } from '../hooks/useSearchHistory'
import { useSearchKeyboard } from '../hooks/useSearchKeyboard'
import { errorMessage } from '../lib/errors'
import { DEFAULT_FILTERS } from '../lib/filter'
import { lowRelevanceText, trimPeriod, unavailableText } from '../lib/format'
import { hitPosition } from '../lib/media'
import { isAndroid, isTauri } from '../lib/platform'
import { shouldShowUpdate } from '../lib/releaseUpdates'
import { revealFile } from '../lib/reveal'
import { readLocal, writeLocal } from '../lib/storage'
import { renderMessage } from './ConfirmDialog'
import CoreStatusNotice from './CoreStatusNotice'
import FailedFilesDialog from './FailedFilesDialog'
import FilterBar from './FilterBar'
import DetailPanel, { PANEL_OVERLAY_BELOW, PANEL_WIDTH } from './DetailPanel'
import ResultGrid from './ResultGrid'
import SearchBox from './SearchBox'
import SearchStatus from './SearchStatus'
import SettingsModal, { type TabId } from './settings/SettingsModal'
import { ChevronRightIcon, PanelExpandIcon, SettingsIcon } from './icons'
import { HoverTip } from './Tip'
import { showToast } from './Toast'
import Wordmark from './Wordmark'
import TooltipButton from './TooltipButton'

/** 详情栏收起状态的本地存储键，只是每个用户自己的显示偏好 */
const COLLAPSED_KEY = 'rummage.detailCollapsed'

interface Props {
  coreStatus: CoreStatus
  appearance: Appearance
  onAppearance: (next: Appearance) => Promise<void>
}

/** 搜索页；右上角进入设置 */
export default function SearchPage({ coreStatus, appearance, onAppearance }: Props) {
  useLanguage()
  const connected = coreStatus === 'running'
  useEffect(() => syncIndexStatus(connected), [connected])
  useSyncParams(connected)
  // 索引提示有查询时在页头、没有时在窗口底部，是两个组件；失败文件弹窗放在这里，切换查询时不丢
  const [failedOpen, setFailedOpen] = useState(false)
  const [text, setText] = useState('')
  const [overlayOpen, setOverlayOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const { image, similar, note, setNote, dragging, pickImage, clearImage, searchSimilar } = useImageQuery(inputRef, setOverlayOpen)
  const { textQuery, history, setHistoryOpen, pickHistory, removeHistory, remember } = useSearchHistory(text, setText, !!(image || similar))
  // 筛选条件在本次运行内保持
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  // 匹配度 50% 处与折叠用同一个门槛
  const minRelevance = useParamStore((s) => s.values?.min_relevance) as number | undefined
  const { results, error, loading } = useSearch(text, note, image, similar, filters, minRelevance, connected)
  const selection = useResultSelection(results, setOverlayOpen, remember)
  const { allHits, hits, selected, onSelect, showLow, lowCount, mainCount, toggleLow, gridRef, mainRef, headerRef, onLayout } = selection
  // 详情栏：宽窗口时有结果就常驻右侧，用户可收起（记住偏好）；窄窗口时选中结果后覆盖整个窗口
  const [collapsed, setCollapsed] = useState(() => readLocal(COLLAPSED_KEY) === '1')
  const [wide, setWide] = useState(() => window.innerWidth >= PANEL_OVERLAY_BELOW)
  const [viewportHeight, setViewportHeight] = useState(() => window.innerHeight)
  // 打开时为显示的页与要滚动到的参数
  const [settings, setSettings] = useState<{ tab: TabId; param?: string } | null>(null)
  const settingsOpen = settings !== null
  const latestRelease = useReleaseUpdates((s) => s.releases[0])
  const hasUpdate = useReleaseUpdates((s) => shouldShowUpdate(s.releases[0], __APP_VERSION__, s.ignoredVersion))
  const query = similar ? similar.name : image ? image.name : text.trim()

  // 宽窄切换时关掉浮层：宽窗口里点过结果后把窗口拖窄，不该直接盖住网格
  useEffect(() => setOverlayOpen(false), [wide])

  const toggleCollapsed = useCallback(() => {
    setCollapsed((c) => {
      writeLocal(COLLAPSED_KEY, c ? '0' : '1')
      return !c
    })
  }, [])

  // 窗口窄时详情栏盖在网格上，宽时常驻、网格让出位置
  useEffect(() => {
    const onResize = () => {
      setWide(window.innerWidth >= PANEL_OVERLAY_BELOW)
      setViewportHeight(window.innerHeight)
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // 找相似的只清除标记，回到原来的文字搜索；输入框随之重新出现并自动聚焦。
  // 返回键清空时不聚焦，免得手机上弹出键盘
  const clear = (focus = true) => {
    setOverlayOpen(false)
    clearImage()
    if (similar) return
    setText('')
    if (focus) inputRef.current?.focus()
  }

  const findSimilar = useCallback((idx: number) => {
    const hit = hits[idx]
    if (!hit) return
    searchSimilar(hit)
    mainRef.current?.scrollTo({ top: 0 })
  }, [hits, searchSimilar, mainRef])

  // 打开时带上命中位置（音视频的起点、PDF 的页码），默认程序支持时打开到那里
  const run = useCallback((cmd: 'open_file' | 'share_file', hit: SearchHit) => {
    remember()
    const args = cmd === 'open_file' ? { fileId: hit.fileId, at: hitPosition(hit) } : { fileId: hit.fileId }
    invoke(cmd, args).catch((err) => {
      const what = cmd === 'share_file' ? t('search.share') : t('search.open')
      console.warn(`Could not ${what}`, err)
      showToast(errorMessage(err, t('search.failed', { action: what })), 'error')
    })
  }, [remember])

  const onOpen = useCallback((idx: number) => run('open_file', hits[idx]), [hits, run])

  // 窄窗口时覆盖整个窗口的详情页打开着；后面的页面不滚动（文档的滚动条也藏起来）
  const overlay = !wide && overlayOpen && selected !== null

  // Android 返回键依次关闭：搜索历史、窄窗口的详情页、搜索（同 Esc）；弹窗与设置在各自的组件中登记
  useBackLayer(() => clear(false), Boolean(text || image || similar))
  useBackLayer(() => setOverlayOpen(false), overlay)
  useBackLayer(() => setHistoryOpen(false), history.length > 0)
  useEffect(() => {
    if (overlay) return lockScroll()
  }, [overlay])

  useSearchKeyboard({
    inputRef, selection, image, similar, note, historyShown: history.length > 0, setHistoryOpen,
    overlay, setOverlayOpen, clear, remember, onOpen, wide, toggleCollapsed,
  })

  const offline = isTauri && !connected
  const selectedHit = selected !== null ? hits[selected] : undefined
  const hasResults = hits.length > 0 && !(error && query)
  const panelShown = wide ? hasResults && !collapsed : overlayOpen && selectedHit !== undefined
  const unavailable = results?.semanticUnavailable ? unavailableText(results.unavailable, similar ? 'similar' : image ? 'image' : 'text') : ''
  const statusActions = {
    onFailed: () => setFailedOpen(true),
    onAdjust: (param: string) => setSettings({ tab: 'resource', param }),
  }

  const renderSettingsControls = (compactBadge = false) => (
    <>
      {/* 桌面端与首页在设置按钮左侧显示完整 NEW 徽章；窄屏搜索态空间紧凑，改为齿轮右上角小红点 */}
      {hasUpdate && latestRelease && (
        compactBadge ? (
          <span
            aria-hidden
            className="pointer-events-none absolute right-1.5 top-1.5 h-2 w-2 animate-overlay-in rounded-full bg-red-500 ring-2 ring-chrome"
          />
        ) : (
          <button
            type="button"
            onClick={() => setUpdateModalOpen(true)}
            className="absolute right-full top-1 mr-0.5 animate-overlay-in rounded-[4px] border border-red-500/30 bg-red-500 px-1 py-0.5 text-[9px] font-black leading-none text-white shadow-sm transition-all hover:bg-red-600 before:absolute before:-inset-[9px] before:content-['']"
          >
            NEW
            <HoverTip label={t('search.newVersion', { version: latestRelease.tag })} />
          </button>
        )
      )}
      <TooltipButton
        onClick={() => setSettings({ tab: 'folders' })}
        tooltip={t('common.settings')}
        className="rounded-full p-2 text-fg-muted transition duration-200 hover:bg-fill-hover hover:text-fg-body"
      >
        <SettingsIcon className="h-5 w-5" />
      </TooltipButton>
    </>
  )

  return (
    // 页面自己滚动，不用窗口的滚动条：常驻的详情栏让出宽度后，滚动条在详情栏左侧
    <main ref={mainRef} className="page-scroll h-dvh overflow-y-auto" style={panelShown && wide ? { marginRight: PANEL_WIDTH } : undefined}>
      {/* 首页像搜索引擎：项目名在上、搜索框居中；开始搜索后搜索框移到顶部 */}
      <header
        ref={headerRef}
        style={{ paddingTop: query ? undefined : 'calc(28vh + var(--safe-top))' }}
        // 手机宽度下左右边距收窄
        className="sticky top-0 z-10 bg-chrome/85 pb-3 pt-[calc(1.25rem+var(--safe-top))] backdrop-blur-xl transition-[padding] duration-300 px-4 sm:px-14"
      >
        {/* 手机宽度下开始搜索后，设置按钮移到搜索框右侧（见下），上方的提示可以占满整行 */}
        <div className={`absolute top-[calc(1.25rem+var(--safe-top))] ${query ? 'max-sm:hidden' : ''} ${wide && hasResults && collapsed ? 'right-14' : 'right-3'}`}>
          {renderSettingsControls()}
        </div>
        {wide && hasResults && collapsed && (
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={t('search.expand')}
            className="absolute right-3 top-[calc(1.25rem+var(--safe-top))] rounded-full border border-gray-200/60 bg-surface p-2 text-fg-muted shadow-sm backdrop-blur-xl transition duration-200 hover:text-fg-body dark:border-white/[0.08]"
          >
            <PanelExpandIcon className="h-4 w-4" />
            <HoverTip label={t('search.expandSpace')} />
          </button>
        )}
        <div className="mx-auto w-full max-w-2xl">
          {!query && (
            <h1 className="mb-9 flex justify-center text-fg">
              <Wordmark className="h-14 w-auto" />
            </h1>
          )}
          {/* 提示放在搜索框上方，下方留给筛选条 */}
          <div className="relative">
            {query && <SearchStatus {...statusActions} unavailable={allHits.length ? unavailable : ''} />}
            <div className="flex items-center gap-1">
              <div className="min-w-0 flex-1">
                <SearchBox
                  inputRef={inputRef}
                  text={text}
                  onText={setText}
                  note={note}
                  onNote={setNote}
                  image={image}
                  similar={similar}
                  onPickImage={pickImage}
                  onClear={() => clear()}
                  loading={loading}
                  history={history}
                  onHistoryOpen={setHistoryOpen}
                  onPickHistory={pickHistory}
                  onRemoveHistory={removeHistory}
                />
              </div>
              {query && <div className="relative -mr-2 flex-shrink-0 sm:hidden">{renderSettingsControls(true)}</div>}
            </div>
          </div>
          <FilterBar filters={filters} onChange={setFilters} refresh={settingsOpen} connected={connected} />
        </div>
      </header>

      {!query && <SearchStatus {...statusActions} home />}

      <section className="mx-auto w-full max-w-[1600px] px-4 pb-[calc(2.5rem+var(--safe-bottom))] pt-2 sm:px-6">
        {/* 后台服务不可用时在结果区居中说明，有结果时放在结果上方；断开前的结果保留，断开时的搜索错误不显示 */}
        {offline && <CoreStatusNotice status={coreStatus} className={allHits.length ? 'pb-6 pt-4' : 'py-20'} />}
        {offline && !allHits.length ? null : error && query ? (
          <p className="py-20 text-center text-sm text-red-500">{renderMessage(error, 'font-semibold')}</p>
        ) : !query || (loading && !allHits.length) ? null : results && !allHits.length ? (
          // 没有结果时，语义检索不可用的原因比“没有找到”更有用，放在中间
          <p className="py-20 text-center text-sm text-fg-faint">
            {unavailable ? renderMessage(trimPeriod(unavailable), 'font-semibold') : t('search.empty')}
          </p>
        ) : (
          <>
            {/* 结果都不够相关时照样说没有找到，折叠的结果在下方可以展开 */}
            {mainCount === 0 && <p className="pb-6 pt-14 text-center text-sm text-fg-faint">{t('search.empty')}</p>}
            <ResultGrid
              hits={hits}
              selected={selected}
              onSelect={onSelect}
              onOpen={onOpen}
              onSimilar={findSimilar}
              gridRef={gridRef}
              onLayout={onLayout}
              connected={connected}
              band={lowCount ? {
                at: mainCount,
                node: (
                  <div className="flex w-full items-center gap-3">
                    <button
                      type="button"
                      onClick={toggleLow}
                      aria-expanded={showLow}
                      className="flex flex-shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 text-sm text-fg-muted transition duration-200 hover:bg-fill-hover hover:text-fg-body"
                    >
                      <ChevronRightIcon className={`h-4 w-4 transition-transform duration-200 ${showLow ? 'rotate-90' : ''}`} />
                      {lowRelevanceText(lowCount)}
                    </button>
                    <div className="h-px flex-1 bg-gray-200 dark:bg-white/[0.08]" />
                  </div>
                ),
              } : undefined}
            />
          </>
        )}
      </section>

      {panelShown && (
        <DetailPanel
          hit={selectedHit}
          query={textQuery}
          overlay={!wide}
          viewportHeight={viewportHeight}
          connected={connected}
          onHide={wide ? toggleCollapsed : () => setOverlayOpen(false)}
          onOpen={() => selectedHit && run('open_file', selectedHit)}
          onReveal={() => {
            if (!selectedHit) return
            remember()
            void revealFile(selectedHit.fileId, selectedHit.path)
          }}
          onSimilar={() => selected !== null && findSimilar(selected)}
          onShare={isAndroid ? () => selectedHit && run('share_file', selectedHit) : undefined}
        />
      )}

      {dragging && (
        <div className="pointer-events-none fixed inset-3 z-40 flex items-center justify-center rounded-3xl border-2 border-dashed border-blue-400 bg-blue-500/5 backdrop-blur-sm">
          <p className="text-sm font-medium text-blue-500">{t('search.drop')}</p>
        </div>
      )}

      {failedOpen && <FailedFilesDialog onClose={() => setFailedOpen(false)} />}

      {settings && (
        <SettingsModal
          initialTab={settings.tab}
          initialParam={settings.param}
          onClose={() => setSettings(null)}
          coreStatus={coreStatus}
          appearance={appearance}
          onAppearance={onAppearance}
        />
      )}
    </main>
  )
}
