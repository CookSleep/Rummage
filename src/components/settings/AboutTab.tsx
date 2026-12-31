import { useEffect, useState, type ReactNode } from 'react'
import { t, useLanguage } from '../../i18n'
import { checkForUpdates, setUpdateModalOpen, useReleaseUpdates } from '../../hooks/useReleaseUpdates'
import { errorMessage } from '../../lib/errors'
import { openExternal } from '../../lib/platform'
import { compareVersions, ISSUES_URL, LICENSE_URL, MANUAL_CHECK_MIN_INTERVAL_MS, REPO_URL } from '../../lib/releaseUpdates'
import { CARD_ROW, CARD_ROW_HOVER } from '../../lib/uiClasses'
import { ChatIcon, ChevronRightIcon, ClockIcon, DocumentIcon, ExternalLinkIcon, GithubIcon, HeartIcon, ResetIcon, ScaleIcon } from '../icons'
import { showToast } from '../Toast'
import FontLicensesModal from './FontLicensesModal'
import TooltipButton from '../TooltipButton'

interface AboutRowProps {
  icon: ReactNode
  title: string
  subtitle?: string
  right?: ReactNode
  onClick: () => void
  highlight?: boolean
}

/** 列表中的一行；外链也是按钮，点击时交给系统浏览器 */
function AboutRow({ icon, title, subtitle, right, onClick, highlight }: AboutRowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${CARD_ROW} ${highlight ? 'text-left outline-none transition-[background-color] bg-tint-blue hover:bg-blue-500/[0.12] focus-visible:bg-blue-500/[0.12] dark:hover:bg-blue-500/[0.16] dark:focus-visible:bg-blue-500/[0.16]' : CARD_ROW_HOVER}`}
    >
      <span className={highlight ? 'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500 text-white' : 'icon-tile'}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className={`block text-sm ${highlight ? 'font-medium text-tone-blue' : 'text-fg'}`}>{title}</span>
        {subtitle && <span className="mt-0.5 block text-xs text-fg-muted">{subtitle}</span>}
      </span>
      {right}
    </button>
  )
}

/** 设置页样式的卡片：标题行下是以细线分隔的若干行 */
function AboutCard({ icon, title, children }: { icon?: ReactNode; title?: string; children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-transparent bg-fill">
      {title && (
        <div className="flex items-center gap-2 px-4 pb-1 pt-4 text-fg-body">
          {icon}
          <h4 className="text-sm font-bold text-fg">{title}</h4>
        </div>
      )}
      <div className="divide-y divide-line">{children}</div>
    </div>
  )
}

const CHEVRON = <ChevronRightIcon className="h-4 w-4 shrink-0 text-fg-faint" />
const EXTERNAL = <ExternalLinkIcon className="h-4 w-4 shrink-0 text-fg-faint" />
const HEADER_LINK = 'rounded outline-none underline-offset-2 hover:underline focus-visible:underline focus-visible:ring-2 focus-visible:ring-blue-500/40'

/**
 * “关于”页（版本号在“检查更新”一行）：应用与作者、版本与更新（检查更新、更新日志）、支持与反馈、
 * 开源协议与字体许可。仓库地址集中在 `src/lib/releaseUpdates.ts`；外部链接一律交给系统浏览器
 */
export default function AboutTab() {
  useLanguage()
  const latest = useReleaseUpdates((s) => s.releases[0])
  const checkError = useReleaseUpdates((s) => s.checkError?.() ?? '')
  const [checking, setChecking] = useState(false)
  const [licenses, setLicenses] = useState(false)

  // 打开时取一次版本信息，一小时内复用缓存；失败的原因显示在“检查更新”一行
  useEffect(() => {
    checkForUpdates().catch((err) => console.warn('Update check failed', err))
  }, [])

  const handleCheck = async () => {
    if (checking) return
    setChecking(true)
    try {
      // 手动检查只复用一分钟内的缓存；有新版本时直接打开更新日志
      const next = await checkForUpdates(MANUAL_CHECK_MIN_INTERVAL_MS)
      if (!next) showToast(t('updates.none'))
      else if (compareVersions(next.version, __APP_VERSION__) > 0) setUpdateModalOpen(true)
      else showToast(t('updates.upToDate'), 'success')
    } catch (err) {
      showToast(t('updates.checkError', { error: errorMessage(err, t('common.tryLater')) }), 'error')
    } finally {
      setChecking(false)
    }
  }

  const hasUpdate = Boolean(latest && compareVersions(latest.version, __APP_VERSION__) > 0)
  const checkStatus = checking ? (
    <span className="shrink-0 text-xs text-fg-muted">{t('settings.checking')}</span>
  ) : checkError ? (
    <span className="shrink-0 text-xs text-tone-red">{t('updates.failed')}</span>
  ) : latest ? (
    <span className="shrink-0 text-xs text-fg-muted">{t('updates.upToDate')}</span>
  ) : null

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4 rounded-2xl border border-transparent bg-fill p-4">
        <div className="min-w-0 flex-1">
          <h4 className="text-base font-bold text-fg">
            <button type="button" onClick={() => openExternal(REPO_URL)} className={HEADER_LINK}>
              Rummage
            </button>
          </h4>
          <p className="mt-0.5 text-[13px] text-fg-muted">
            <button
              type="button"
              onClick={() => openExternal('https://github.com/CookSleep')}
              className={`${HEADER_LINK} transition-colors hover:text-fg-body focus-visible:text-fg-body`}
            >
              @CookSleep
            </button>
          </p>
          <p data-selectable-text className="mt-3 text-xs leading-relaxed text-fg-muted">
            {t('settings.thanks')}
          </p>
        </div>
        <TooltipButton
          onClick={() => openExternal(REPO_URL)}
          tooltip={t('settings.github')}
          className="shrink-0 rounded-lg p-1 text-fg-faint outline-none transition-colors hover:text-fg-body focus-visible:text-fg-body focus-visible:ring-2 focus-visible:ring-blue-500/40"
        >
          <GithubIcon className="h-6 w-6" />
        </TooltipButton>
      </div>

      <AboutCard icon={<ResetIcon className="h-4 w-4" />} title={t('settings.versions')}>
        {hasUpdate && !checking ? (
          <AboutRow
            highlight
            icon={<ResetIcon className="h-4 w-4" />}
            title={t('settings.found')}
            subtitle={t('settings.version', { version: __APP_VERSION__ })}
            onClick={() => setUpdateModalOpen(true)}
            right={(
              <span className="flex shrink-0 items-center gap-1">
                <span className="rounded-full bg-blue-500 px-2 py-0.5 text-xs font-medium text-white">{latest?.tag}</span>
                <ChevronRightIcon className="h-4 w-4 text-tone-blue" />
              </span>
            )}
          />
        ) : (
          <AboutRow
            icon={<ResetIcon className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />}
            title={t('updates.check')}
            subtitle={checkError && !checking ? checkError : t('settings.version', { version: __APP_VERSION__ })}
            onClick={() => void handleCheck()}
            right={checkStatus}
          />
        )}
        <AboutRow icon={<ClockIcon className="h-4 w-4" />} title={t('settings.changelog')} onClick={() => setUpdateModalOpen(true)} right={CHEVRON} />
      </AboutCard>

      <AboutCard icon={<HeartIcon className="h-4 w-4" />} title={t('settings.support')}>
        <AboutRow icon={<ChatIcon className="h-4 w-4" />} title={t('settings.report')} onClick={() => openExternal(ISSUES_URL)} right={EXTERNAL} />
        <AboutRow icon={<HeartIcon className="h-4 w-4" />} title={t('settings.sponsor')} onClick={() => openExternal('https://www.ifdian.net/a/cooksleep')} right={EXTERNAL} />
      </AboutCard>

      <AboutCard>
        <AboutRow icon={<ScaleIcon className="h-4 w-4" />} title={t('settings.license')} subtitle={t('settings.mit')} onClick={() => openExternal(LICENSE_URL)} right={EXTERNAL} />
        <AboutRow
          icon={<DocumentIcon className="h-4 w-4" />}
          title={t('settings.thirdParty')}
          subtitle={t('settings.libraries')}
          onClick={() => setLicenses(true)}
          right={CHEVRON}
        />
      </AboutCard>

      {licenses && <FontLicensesModal onClose={() => setLicenses(false)} />}
    </div>
  )
}
