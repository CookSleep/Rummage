import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type SVGProps } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage } from '../../i18n'
import type { Appearance, CoreStatus, Notice, ParamGroup, ProxySetting } from '../../types'
import { errorMessage } from '../../lib/errors'
import { setAutoCheck, useReleaseUpdates } from '../../hooks/useReleaseUpdates'
import { isAndroid, isTauri } from '../../lib/platform'
import { SECTION_TITLE } from '../../lib/uiClasses'
import { useParamDefs } from '../../hooks/useParamDefs'
import { refreshParams, setParam, useParamStore, useParamValues } from '../../hooks/useParamValues'
import { refreshSetup, updateSetup, useSetupStore } from '../../hooks/useSetup'
import { useModalLayer } from '../../hooks/useModalLayer'
import { renderMessage } from '../ConfirmDialog'
import CoreStatusNotice from '../CoreStatusNotice'
import { CloseIcon, CubeIcon, DatabaseIcon, FolderIcon, GaugeIcon, GlobeIcon, GpuIcon, InfoIcon, PaletteIcon, SearchIcon, SettingsIcon, SlidersIcon, SparklesIcon, StorageIcon, WarningIcon } from '../icons'
import LoadError from '../LoadError'
import ModalFrame from '../ModalFrame'
import ProxyForm from '../setup/ProxyForm'
import AboutTab from './AboutTab'
import AgentTab from './AgentTab'
import AppearanceTab from './AppearanceTab'
import DataTab from './DataTab'
import DeviceTab from './DeviceTab'
import FoldersTab from './FoldersTab'
import ModelsTab from './ModelsTab'
import ParamsTab from './ParamsTab'
import SettingRow from '../setup/SettingRow'
import Toggle from '../setup/Toggle'

export type TabId = 'folders' | 'search' | 'index' | 'resource' | 'device' | 'models' | 'network' | 'appearance' | 'data' | 'advanced' | 'agent' | 'about'

const ALL_TABS: { id: TabId; label: string; icon: ComponentType<SVGProps<SVGSVGElement>>; group?: ParamGroup }[] = [
  { id: 'folders', label: 'common.folders', icon: FolderIcon },
  { id: 'search', label: 'navigation.search', icon: SearchIcon, group: 'Search' },
  { id: 'index', label: 'results.index', icon: DatabaseIcon, group: 'Index' },
  { id: 'resource', label: 'navigation.resources', icon: GaugeIcon, group: 'Resource' },
  { id: 'device', label: 'navigation.devices', icon: GpuIcon },
  { id: 'models', label: 'data.models', icon: CubeIcon },
  { id: 'network', label: 'navigation.network', icon: GlobeIcon },
  { id: 'appearance', label: 'navigation.appearance', icon: PaletteIcon },
  { id: 'data', label: 'navigation.data', icon: StorageIcon },
  { id: 'advanced', label: 'devices.advanced', icon: SlidersIcon, group: 'Advanced' },
  { id: 'agent', label: 'navigation.agent', icon: SparklesIcon },
  { id: 'about', label: 'navigation.about', icon: InfoIcon },
]

// 命令行与 MCP 只在 Windows 上提供，Android 没有“Agent”页
const TABS = ALL_TABS.filter((t) => !isAndroid || t.id !== 'agent')

const NOTICE_TEXT: Record<Notice, string> = {
  db_restored: 'navigation.restored',
}

interface Props {
  onClose: () => void
  coreStatus: CoreStatus
  appearance: Appearance
  onAppearance: (next: Appearance) => Promise<void>
  /** 打开时显示的页，默认“文件夹” */
  initialTab?: TabId
  /** 打开时滚动到的参数，须在 `initialTab` 页中；切换页后不再滚动 */
  initialParam?: string
}

/**
 * 设置弹窗：左侧分页，窄窗口时分页移到顶部横向滚动；
 * 各页分别记住滚动位置。参数值来自 `get_params`，之后跟随 `ParamsChanged` 事件；参数页由参数表生成（`param_defs`）。
 * 顶部显示核心记下的通知（数据库已从备份恢复），用户点“知道了”后清除。后台服务重新连上后重新读取。Esc 或点遮罩关闭
 */
export default function SettingsModal({ onClose, coreStatus, appearance, onAppearance, initialTab = 'folders', initialParam }: Props) {
  const language = useLanguage()
  const [tab, setTab] = useState<TabId>(initialTab)
  const [focus, setFocus] = useState(initialParam)
  const running = coreStatus === 'running'
  const values = useParamValues(running)
  const paramsError = useParamStore((s) => s.error?.() ?? '')
  const setupReady = useSetupStore((s) => !!s.status)
  const proxy = useSetupStore((s) => tab === 'network' ? s.status?.proxy : undefined)
  const setupError = useSetupStore((s) => s.error?.() ?? '')
  const { defs, loadError, load } = useParamDefs(isTauri && running)
  const [notices, setNotices] = useState<Notice[]>([])
  const [noticeError, setNoticeError] = useState('')
  // 切换页签后仍显示“模型”页任务的结果（ModelsTab 的 `acted`）
  const [modelsActed, setModelsActed] = useState(false)
  const autoCheck = useReleaseUpdates((s) => s.autoCheck)
  const onModelsAct = useCallback(() => setModelsActed(true), [])
  const scrollRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLElement>(null)
  const scrollTops = useRef<Partial<Record<TabId, number>>>({})

  useEffect(() => {
    if (!isTauri || !running) return
    invoke<Notice[]>('get_notices')
      .then(setNotices)
      .catch((err) => console.warn('Could not read notices', err))
  }, [running])

  const offline = isTauri && !running

  // Esc 在冒泡阶段处理：确认框等在捕获阶段先处理，设置里的输入框、候选列表、下拉菜单自己处理 Esc 时阻止传播，不关闭设置。
  // Android 返回键：设置里打开的确认框、下拉菜单等后登记，先关闭它们
  useModalLayer(onClose, { bubble: true })

  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollTops.current[tab] ?? 0
  }, [tab])

  // 窄窗口下分页横向滚动，打开时把当前页的按钮滚到中间；靠近两端居中不了时由浏览器限制在滚动范围内，停在最近的位置。
  // 用 offsetLeft（nav 为定位元素）而不用 getBoundingClientRect：打开动画带缩放
  useLayoutEffect(() => {
    const nav = navRef.current
    const el = nav?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!nav || !el) return
    nav.scrollLeft = el.offsetLeft + el.offsetWidth / 2 - nav.clientWidth / 2
  }, [language, tab])

  const dismiss = (n: Notice) => {
    setNoticeError('')
    invoke('dismiss_notice', { notice: n })
      .then(() => setNotices((list) => list.filter((x) => x !== n)))
      .catch((err) => {
        console.warn('Could not dismiss notice', err)
        setNoticeError(errorMessage(err, t('navigation.dismissFailed')))
      })
  }

  const group = TABS.find((t) => t.id === tab)?.group
  const onProxy = (proxy: ProxySetting) => updateSetup({ proxy })

  const body = () => {
    // 外观、数据、网络页只有部分依赖后台服务，不可用时只在那一分区显示它的状态；其余各页整页显示
    if (tab === 'about') return <AboutTab />
    if (tab === 'agent') return <AgentTab />
    if (tab === 'appearance') return <AppearanceTab appearance={appearance} onChange={onAppearance} offline={offline} coreStatus={coreStatus} />
    if (tab === 'data') return <DataTab defs={defs ?? []} offline={offline} coreStatus={coreStatus} />
    if (tab === 'network') {
      return (
        <div className="space-y-8">
          <section className="space-y-4">
            <h4 className={SECTION_TITLE}>{t('navigation.network')}</h4>
            {offline ? (
              <CoreStatusNotice status={coreStatus} className="py-6" />
            ) : proxy ? (
              <ProxyForm saved={proxy} onSaved={onProxy} label={t('navigation.proxy')} />
            ) : (
              setupError && <LoadError message={setupError} onRetry={refreshSetup} />
            )}
          </section>
          {/* 开关存在本地，不依赖后台服务 */}
          <section className="space-y-4">
            <h4 className={SECTION_TITLE}>{t('agent.update')}</h4>
            <SettingRow label={t('navigation.automatic')} description={renderMessage(t('navigation.automaticHint'))}>
              <Toggle checked={autoCheck} onChange={setAutoCheck} label={t('navigation.automatic')} />
            </SettingRow>
          </section>
        </div>
      )
    }
    if (offline) return <CoreStatusNotice status={coreStatus} className="h-full" />
    if ((tab === 'device' || tab === 'models') && !setupReady) return setupError ? <LoadError message={setupError} onRetry={refreshSetup} /> : null
    if (tab === 'device') return <DeviceTab values={values} />
    if (tab === 'models') return <ModelsTab acted={modelsActed} onAct={onModelsAct} />
    if (loadError) return <LoadError message={loadError} onRetry={load} />
    if (paramsError) return <LoadError message={paramsError} onRetry={refreshParams} />
    if (!values || !defs) return null
    if (group) return <ParamsTab group={group} defs={defs} values={values} setParam={setParam} onDevice={() => setTab('device')} focus={focus} />
    return <FoldersTab values={values} setParam={setParam} onModels={() => setTab('models')} />
  }

  return (
    <ModalFrame label={t('common.settings')} layer="z-[70]" className="h-[85vh] max-h-full max-w-3xl animate-modal-in overflow-hidden sm:h-[600px]" onBackdrop={onClose}>
      <div className="flex shrink-0 items-center justify-between border-b border-line p-5">
        <h3 className="flex items-center gap-2 text-lg font-bold text-fg">
          <SettingsIcon className="h-5 w-5 text-blue-500" />
          {t('common.settings')}
        </h3>
        <div className="flex items-center gap-3">
          <span className="select-none font-mono text-sm text-fg-faint">v{__APP_VERSION__}</span>
          <button
            type="button"
            onClick={onClose}
            className="modal-close"
            aria-label={t('common.close')}
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>
      </div>

      {notices.map((n) => (
        <div key={n} className="notice-box mx-5 mt-4 shrink-0">
          <WarningIcon className="mt-px h-4 w-4 flex-shrink-0" />
          <span className="flex-1">
            {t(NOTICE_TEXT[n])}
            {noticeError && <span data-selectable-text className="mt-1 block text-tone-red">{noticeError}</span>}
          </span>
          <button type="button" className="flex-shrink-0 font-medium hover:underline" onClick={() => dismiss(n)}>
            {t('common.gotIt')}
          </button>
        </div>
      ))}

      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <div className="flex w-full shrink-0 flex-col border-b border-line bg-gray-50/50 dark:bg-white/[0.02] sm:w-max sm:min-w-36 sm:max-w-[35%] sm:border-b-0 sm:border-r">
          <nav ref={navRef} className="relative flex flex-1 space-x-1 overflow-x-auto p-3 sm:flex-col sm:space-x-0 sm:space-y-0.5 sm:overflow-y-auto">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={tab === item.id ? 'page' : undefined}
                onClick={() => {
                  setTab(item.id)
                  setFocus(undefined)
                }}
                className={`flex flex-shrink-0 items-center gap-2.5 whitespace-nowrap rounded-xl px-3 py-2.5 text-sm transition-colors ${tab === item.id ? 'raised font-medium text-tone-blue' : 'text-fg-secondary hover:bg-fill-subtle'}`}
              >
                <item.icon className="h-4 w-4" />
                {t(item.label)}
              </button>
            ))}
          </nav>
        </div>

        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <div
            ref={scrollRef}
            onScroll={(e) => {
              scrollTops.current[tab] = e.currentTarget.scrollTop
            }}
            className="flex-1 overflow-y-auto overscroll-contain p-5 [scrollbar-gutter:stable_both-edges] sm:p-6"
          >
            {body()}
          </div>
        </div>
      </div>
    </ModalFrame>
  )
}
