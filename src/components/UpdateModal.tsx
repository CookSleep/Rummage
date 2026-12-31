import { useEffect, useRef, useState } from 'react'
import { getLanguage, t, useLanguage } from '../i18n'
import { closeConfirm, refreshClientUpdate, requestClientUpdateInstall, startClientUpdateDownload, useClientUpdate } from '../hooks/useClientUpdate'
import { useModalLayer } from '../hooks/useModalLayer'
import { PULL_THRESHOLD, usePullUpToLoad } from '../hooks/usePullUpToLoad'
import { checkForUpdates, ignoreReleaseVersion, loadOlderReleases, setUpdateModalOpen, useReleaseUpdates } from '../hooks/useReleaseUpdates'
import { formatUpdateProgress } from '../lib/clientUpdate'
import { trimPeriod } from '../lib/format'
import { errorMessage } from '../lib/errors'
import { isTauri, openExternal } from '../lib/platform'
import { compareVersions, MANUAL_CHECK_MIN_INTERVAL_MS, parseReleaseBody, RELEASES_PAGE_URL, shouldShowUpdate, extractReleaseNotes } from '../lib/releaseUpdates'
import ConfirmDialog from './ConfirmDialog'
import { CloseIcon, DownloadIcon, GithubIcon, RefreshIcon } from './icons'
import ModalFrame from './ModalFrame'
import { showToast } from './Toast'
import TooltipButton from './TooltipButton'
import TruncatedText from './TruncatedText'

function formatReleaseDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString(getLanguage(), { year: 'numeric', month: '2-digit', day: '2-digit' })
}

function InlineCodeText({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`)/g)
  if (parts.length === 1) return text
  return parts.map((part, idx) => (
    part.startsWith('`') && part.endsWith('`') && part.length > 2
      ? <code key={idx} className="rounded-[0.35rem] bg-gray-500/[0.12] px-[0.32rem] py-[0.1rem] font-mono text-[0.92em] dark:bg-white/10">{part.slice(1, -1)}</code>
      : part
  ))
}

/** 按 RELEASE.md 的格式显示更新说明：分类标题、条目、缩进子条目与行内代码 */
function ReleaseBody({ body }: { body: string }) {
  const lines = parseReleaseBody(body)
  if (!lines.length) return <p>{t('updates.empty')}</p>
  return (
    <div className="space-y-1.5">
      {lines.map((line, idx) => {
        if (line.type === 'heading') {
          return <h5 key={idx} className="pt-3 pb-0.5 text-[15px] font-bold leading-snug text-fg first:pt-0">{line.text}</h5>
        }
        if (line.type === 'text') return <p key={idx}><InlineCodeText text={line.text} /></p>
        return (
          <div key={idx} className={`flex gap-2.5 ${line.nested ? 'pl-7' : 'pl-2'}`}>
            <span className="shrink-0 select-none text-fg-body">•</span>
            <span className="min-w-0"><InlineCodeText text={line.text} /></span>
          </div>
        )
      })}
    </div>
  )
}

const CLIENT_UPDATE_LABELS = {
  idle: 'common.download',
  downloading: 'updates.downloading',
  ready: 'common.install',
  installing: 'updates.installing',
}

// 下载进度更新频繁，按钮单独订阅 store，避免整个弹窗随之重渲染
function ClientUpdateButton({ version }: { version: string }) {
  const status = useClientUpdate((s) => s.status)
  const progress = useClientUpdate((s) => s.progress)

  // 最新版本变化时重新检查本地安装包
  useEffect(() => {
    void refreshClientUpdate()
  }, [version])

  const handleClick = () => {
    if (status !== 'ready') return void startClientUpdateDownload(version)
    void requestClientUpdateInstall(version)
  }

  const label = status === 'downloading' && progress ? t('updates.progress', { progress: formatUpdateProgress(progress) }) : t(CLIENT_UPDATE_LABELS[status])
  return (
    <button
      type="button"
      disabled={status === 'downloading' || status === 'installing'}
      onClick={handleClick}
      className="btn-primary whitespace-nowrap px-3 tabular-nums sm:px-4 disabled:cursor-default disabled:opacity-70"
    >
      {label}
    </button>
  )
}

function UpdateModalContent() {
  const releases = useReleaseUpdates((s) => s.releases)
  const hasMore = useReleaseUpdates((s) => s.hasMore)
  const ignoredVersion = useReleaseUpdates((s) => s.ignoredVersion)
  const checkError = useReleaseUpdates((s) => s.checkError?.() ?? '')
  const confirmOpen = useClientUpdate((s) => s.confirm !== null)
  // checking 为获取最新版本列表，loading 为加载更早的版本，两者不同时进行
  const [checking, setChecking] = useState(false)
  const [loading, setLoading] = useState(false)
  const [failure, setFailure] = useState<unknown>(null)
  const error = failure === null ? '' : errorMessage(failure, t('updates.loadFailed'))
  const scrollRef = useRef<HTMLDivElement>(null)
  // 加载新一页后要滚动到的条目序号，-1 表示不滚动
  const scrollToRef = useRef(-1)

  const latest = releases[0]
  const onClose = () => setUpdateModalOpen(false)

  // 确认框打开时由它处理 Esc
  useModalLayer(onClose, { enabled: !confirmOpen })

  /** 获取最新的版本列表；手动检查只复用一分钟内的缓存，列表已有内容时用胶囊通知告知结果 */
  const check = async (manual: boolean) => {
    scrollToRef.current = -1
    setChecking(true)
    setFailure(null)
    try {
      const next = await checkForUpdates(manual ? MANUAL_CHECK_MIN_INTERVAL_MS : undefined)
      if (!manual || !latest || !next) return
      if (compareVersions(next.version, __APP_VERSION__) <= 0) return showToast(t('updates.upToDate'), 'success')
      if (compareVersions(next.version, latest.version) <= 0) return showToast(t('updates.latestAvailable'))
      scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
      showToast(t('updates.found', { version: next.tag }), 'success')
    } catch (err) {
      // 列表已有内容时失败原因另见标题下的状态行；没有内容时显示在正文
      if (manual && latest) showToast(t('updates.checkError', { error: errorMessage(err, t('common.tryLater')) }), 'error')
      else setFailure(err)
    } finally {
      setChecking(false)
    }
  }

  const loadMore = async () => {
    if (checking || loading || !hasMore) return
    scrollToRef.current = releases.length
    setLoading(true)
    setFailure(null)
    try {
      await loadOlderReleases()
    } catch (err) {
      scrollToRef.current = -1
      setFailure(err)
    } finally {
      setLoading(false)
    }
  }

  const { pull, dragging, armed } = usePullUpToLoad(scrollRef, loadMore)

  useEffect(() => {
    // 还没有数据时（没有检查过，或上次检查失败）补一次请求
    if (!useReleaseUpdates.getState().releases.length) void check(false)
  }, [])

  useEffect(() => {
    // 新一页显示后滚到它的第一条，让用户看到加载结果
    const idx = scrollToRef.current
    if (idx < 0 || idx >= releases.length) return
    scrollToRef.current = -1
    const el = scrollRef.current
    const item = el?.querySelector<HTMLElement>(`[data-release-index="${idx}"]`)
    if (el && item) el.scrollTo({ top: item.offsetTop - 12, behavior: 'smooth' })
  }, [releases.length])

  const hasUpdate = Boolean(latest && compareVersions(latest.version, __APP_VERSION__) > 0)
  // 有新版本时版本变化本身就是状态；没有版本列表时正文已显示加载中或失败详情，这里只给简短状态
  const status = hasUpdate
    ? null
    : !releases.length
      ? !checking && (error || checkError) ? { label: t('updates.failed'), text: 'text-tone-red' } : null
      : checkError
        ? { label: t('updates.checkFailed', { error: checkError }), text: 'text-tone-red' }
        : { label: t('updates.upToDate'), text: 'text-fg-faint' }
  const pullText = loading
    ? t('common.loadingNow')
    : !hasMore
      ? t('updates.end')
      : armed
        ? t('updates.release')
        : t('updates.pull')
  const progress = loading ? 0 : Math.min(pull / PULL_THRESHOLD, 1)

  return (
    <ModalFrame label={t('updates.title')} layer="z-[100]" className="h-[85vh] max-h-[min(720px,100%)] max-w-2xl animate-modal-in overflow-hidden" onBackdrop={onClose}>
      <div className="flex shrink-0 flex-col gap-1 border-b border-line px-5 py-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="flex min-w-0 items-center gap-2 text-base font-bold text-fg">
            <DownloadIcon className="h-5 w-5 shrink-0 text-tone-blue" />
            <span className="truncate">{t('updates.title')}</span>
          </h3>
          <div className="flex shrink-0 items-center gap-1.5">
            {(isTauri || !hasUpdate) && (
              <TooltipButton
                tooltip={t('updates.github')}
                onClick={() => openExternal(latest?.url ?? RELEASES_PAGE_URL)}
                className="flex items-center justify-center rounded-lg bg-fill-subtle p-2 text-fg-secondary transition-colors hover:bg-fill sm:p-1.5"
              >
                <GithubIcon className="h-4 w-4" />
              </TooltipButton>
            )}
            <button
              type="button"
              aria-label={t('updates.check')}
              disabled={checking || loading}
              onClick={() => void check(true)}
              className="flex items-center justify-center gap-1.5 rounded-lg bg-fill-subtle p-2 text-xs font-medium text-fg-secondary transition-colors hover:bg-fill disabled:cursor-default disabled:opacity-70 sm:px-3 sm:py-1.5"
            >
              <RefreshIcon className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{t('updates.check')}</span>
            </button>
            <button type="button" onClick={onClose} className="modal-close shrink-0" aria-label={t('common.close')}>
              <CloseIcon className="h-5 w-5" />
            </button>
          </div>
        </div>
        {/* 检查失败时列表可能来自过期缓存，不能断言已是最新；有新版本时仍以新版本信息优先 */}
        <div className="flex min-w-0 items-center gap-1.5 text-xs leading-5">
          {hasUpdate && (
            <span className="flex h-4 shrink-0 items-center rounded bg-tint-blue-strong px-1.5 text-[10px] font-bold leading-none tracking-wide text-tone-blue">
              NEW
            </span>
          )}
          <span data-selectable-text className="shrink-0 whitespace-nowrap tabular-nums">
            <span className="text-fg-muted">v{__APP_VERSION__}</span>
            {hasUpdate && (
              <>
                <span className="px-0.5 text-fg-faint">{' → '}</span>
                <span className="font-semibold text-tone-blue">{latest?.tag}</span>
              </>
            )}
          </span>
          {status && (
            <>
              <span aria-hidden className="shrink-0 text-fg-faint">·</span>
              <TruncatedText text={trimPeriod(status.label)} className={`min-w-0 truncate ${status.text}`}>
                {trimPeriod(status.label)}
              </TruncatedText>
            </>
          )}
        </div>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div
          ref={scrollRef}
          className={`relative h-full overflow-y-auto overscroll-contain px-5 py-4 [scrollbar-gutter:stable] ${dragging ? '' : 'transition-transform duration-200 ease-out'}`}
          style={{ transform: pull ? `translateY(${-pull}px)` : undefined }}
        >
          {releases.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-sm text-fg-muted">
              {checking ? t('updates.loading') : error ? (
                <>
                  <span data-selectable-text>{t('updates.loadError', { error })}</span>
                  <button type="button" onClick={() => void check(true)} className="text-tone-blue hover:text-blue-600 dark:hover:text-blue-300">{t('common.retry')}</button>
                </>
              ) : t('updates.none')}
            </div>
          ) : (
            <div className="space-y-4">
              {releases.map((release, idx) => {
                const cmp = compareVersions(release.version, __APP_VERSION__)
                return (
                  <section
                    key={release.tag}
                    data-release-index={idx}
                    className={`rounded-2xl p-4 ${cmp > 0 ? 'bg-blue-50/80 ring-1 ring-blue-100 dark:bg-blue-500/[0.08] dark:ring-blue-400/15' : 'bg-fill-subtle'}`}
                  >
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-bold text-fg">{release.tag}</h4>
                      {idx === 0 && cmp > 0 && <span className="text-xs font-medium text-tone-blue">{t('updates.latest')}</span>}
                      {cmp === 0 && <span className="text-xs text-fg-faint">{t('updates.current')}</span>}
                      <span className="ml-auto text-xs text-fg-faint">{formatReleaseDate(release.publishedAt)}</span>
                    </div>
                    <div data-selectable-text className="text-sm leading-relaxed text-fg-body">
                      <ReleaseBody body={extractReleaseNotes(release.body, release.version, getLanguage())} />
                    </div>
                  </section>
                )
              })}
              {/* 随列表一起被拉起，松手后一起落回 */}
              <div className={`flex items-center justify-center gap-2 pb-2 text-xs transition-colors ${armed && hasMore && !loading ? 'text-tone-blue' : 'text-fg-faint'}`}>
                {error && !loading ? (
                  <>
                    <span data-selectable-text>{t('updates.error', { error })}</span>
                    <button type="button" onClick={() => void loadMore()} className="text-tone-blue hover:text-blue-600 dark:hover:text-blue-300">{t('common.retry')}</button>
                  </>
                ) : (
                  <>
                    {(loading || hasMore) && (
                      <span
                        className={`inline-flex ${dragging ? '' : 'transition-transform duration-200 ease-out'}`}
                        style={{ transform: `rotate(${progress * 360}deg)` }}
                      >
                        <svg className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" />
                          <circle
                            cx="12"
                            cy="12"
                            r="9"
                            stroke="currentColor"
                            strokeWidth="3"
                            strokeLinecap="round"
                            pathLength={100}
                            strokeDasharray={`${loading ? 25 : 10 + progress * 65} 100`}
                            transform="rotate(-90 12 12)"
                          />
                        </svg>
                      </span>
                    )}
                    <span>{pullText}</span>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-line px-4 py-3 sm:px-5 sm:py-3.5">
        {latest && shouldShowUpdate(latest, __APP_VERSION__, ignoredVersion) && (
          <button
            type="button"
            onClick={() => {
              ignoreReleaseVersion(latest.version)
              onClose()
            }}
            className="whitespace-nowrap rounded-xl px-2 py-2 text-xs text-fg-muted transition hover:bg-fill-hover hover:text-fg-body sm:px-3 sm:text-sm"
          >
            {t('updates.ignore')}
          </button>
        )}
        <div className="ml-auto flex min-w-0 items-center gap-1.5 sm:gap-2">
          <button type="button" onClick={onClose} className="btn-secondary whitespace-nowrap px-3 sm:px-4">
            {t('common.close')}
          </button>
          {hasUpdate && latest && (isTauri ? <ClientUpdateButton version={latest.version} /> : (
            <button type="button" onClick={() => openExternal(latest.url)} className="btn-primary whitespace-nowrap px-3 sm:px-4">
              {t('updates.download')}
            </button>
          ))}
        </div>
      </div>
    </ModalFrame>
  )
}

/**
 * 更新日志弹窗：列出 GitHub Releases 中的各版本与更新说明，滚到底部后继续上滑加载更早的版本，
 * 可忽略当前最新版本，标题栏可重新检查更新。有新版本时底部按钮下载更新包，下载完成后变为“安装”；关闭弹窗后下载继续。
 * 由“关于”页或搜索页设置按钮旁的 NEW 打开，放在 App 中，叠在设置之上。Esc 或点遮罩关闭
 */
export default function UpdateModal() {
  useLanguage()
  const modalOpen = useReleaseUpdates((s) => s.modalOpen)
  const confirm = useClientUpdate((s) => s.confirm)
  if (!modalOpen) return null
  // 确认框不放在弹窗的元素树中，点击不会经 React 事件冒泡到弹窗遮罩
  return (
    <>
      <UpdateModalContent />
      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          message={confirm.message}
          confirmText={confirm.confirmText}
          danger={confirm.danger}
          extra={confirm.extra}
          onConfirm={confirm.onConfirm}
          onCancel={closeConfirm}
        />
      )}
    </>
  )
}
