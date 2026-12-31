import { useState, type ReactNode } from 'react'
import { t, useLanguage } from '../../i18n'
import type { ModelFileStatus, ModelSource, ModelTask, ProxySetting, SetupStatus } from '../../types'
import { useSetupStore } from '../../hooks/useSetup'
import { formatSize } from '../../lib/format'
import { type ModelRole } from '../../lib/models'
import { isAndroid, openExternal } from '../../lib/platform'
import { CARD_ROW, CARD_ROW_HOVER, ROW_ACTIONS, ROW_ICON_TILE, ROW_LONG_TEXT, SEGMENTS, segmentClass } from '../../lib/uiClasses'
import TooltipButton from '../TooltipButton'
import TruncatedText from '../TruncatedText'
import { ChevronRightIcon, CpuIcon, DocumentIcon, FileIcon, ImageIcon, NpuIcon, PauseIcon, PlayIcon } from '../icons'
import ProxyForm, { PROXY_LABEL } from './ProxyForm'

// 引导的“下载模型”与设置的“模型”页共用的部分：模型行、导入行、下载源选择、代理状态、任务进度

/** 一行模型的用途、名称与说明；`mmproj`、`npu` 与核心命令的参数一致 */
export interface ModelInfo extends ModelRole {
  model: string
  desc: string
  icon: ReactNode
}

/**
 * 这一平台的模型行。Android 上为本机芯片的 NPU 模型（芯片有 NPU 版时）与通用模型（GPU 与 CPU 用，NPU 用不了时的退路）；
 * 一个 LiteRT 模型包含全部模态，没有单独的图片与音视频模型
 */
export function modelInfos(status: Pick<SetupStatus, 'npu' | 'npuChip'>): ModelInfo[] {
  if (!isAndroid) return [
    { mmproj: false, npu: false, label: t('models.text'), model: 'EmbeddingGemma 2', desc: t('models.required'), icon: <DocumentIcon className="h-4 w-4" /> },
    { mmproj: true, npu: false, label: t('models.media'), model: t('models.component'), desc: t('models.mediaDescription'), icon: <ImageIcon className="h-4 w-4" /> },
  ]
  const generic: ModelInfo = {
    mmproj: false,
    npu: false,
    label: t('models.generic'),
    model: 'EmbeddingGemma 2',
    desc: status.npu ? t('models.fallback') : t('models.generalDescription'),
    icon: <CpuIcon className="h-4 w-4" />,
  }
  if (!status.npu) return [generic]
  const npu: ModelInfo = {
    mmproj: false,
    npu: true,
    label: t('models.npu'),
    model: t('models.npuVersion'),
    desc: t('models.npuDescription', { chip: status.npuChip ? t('common.parentheses', { value: status.npuChip }) : '' }),
    icon: <NpuIcon className="h-4 w-4" />,
  }
  return [npu, generic]
}

/**
 * 一个模型的行：用途、说明、模型名称（链接到该文件的下载页）与文件名、大小与状态，右侧是操作。
 * `running` 时 `partialBytes` 是开始前的值，不显示
 */
export function ModelRow({ info, file, running, actions }: { info: ModelInfo; file: ModelFileStatus; running: boolean; actions?: ReactNode }) {
  useLanguage()
  const state = file.ready
    ? t('models.ready', { size: formatSize(file.bytes) })
    : !running && file.partialBytes > 0
      ? t('models.incomplete', { size: formatSize(file.bytes) })
      : t('models.absent', { size: formatSize(file.bytes) })
  return (
    <div className={CARD_ROW}>
      <span className={`${ROW_ICON_TILE} icon-tile`}>{info.icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-fg">{info.label}</span>
        <span className="mt-0.5 block text-xs text-fg-muted">{info.desc}</span>
        <span className="mt-0.5 flex min-w-0 flex-wrap items-baseline gap-1.5 text-xs">
          <ExternalLink href={file.url} className="max-w-full">
            {info.model}
          </ExternalLink>
          <TruncatedText text={file.name} selectable className={`min-w-0 text-fg-faint ${ROW_LONG_TEXT}`} />
        </span>
        <span className="mt-0.5 block text-xs text-fg-muted">
          {state}
          {file.ready && file.verified === true && <span className="text-tone-green"> {t('models.verified')}</span>}
          {file.ready && file.verified === false && <span className="text-tone-red"> {t('models.invalid')}</span>}
          {file.ready && file.verified === null && t('models.unchecked')}
        </span>
      </span>
      {actions && <span className={`gap-1.5 ${ROW_ACTIONS}`}>{actions}</span>}
    </div>
  )
}

/**
 * “导入已下载的文件”的行。`picking`：`import_models` 还没返回（选择文件中，Android 上还可能在复制所选文件），
 * 显示状态并禁用导入
 */
export function ImportRow({ disabled, picking, onImport, tokenizerUrl, npu }: { disabled: boolean; picking: boolean; onImport: () => void; tokenizerUrl: string | null; npu: boolean }) {
  useLanguage()
  // 手机上默认折叠成一行，少占屏幕
  const [open, setOpen] = useState(!isAndroid)
  if (!open) {
    return (
      <button type="button" className={`${CARD_ROW} ${CARD_ROW_HOVER}`} aria-expanded={false} onClick={() => setOpen(true)}>
        <span className="icon-tile">
          <FileIcon className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1 text-sm text-fg">{t('models.importFile')}</span>
        <ChevronRightIcon className="h-4 w-4 flex-shrink-0 text-fg-faint" />
      </button>
    )
  }
  return (
    <div className={CARD_ROW}>
      <span className={`${ROW_ICON_TILE} icon-tile`}>
        <FileIcon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-fg">{t('models.importFile')}</span>
        <span className="mt-0.5 block text-xs text-fg-muted">
          {picking
            ? t('models.reading')
            : tokenizerUrl
              ? (
                  <>
                    {t('models.manualMobile')}
                    <ExternalLink href={tokenizerUrl} className="ml-1">
                      tokenizer.json
                    </ExternalLink>
                    {t('models.importTogether')}
                    {npu && t('models.runtime')}
                  </>
                )
              : t('models.manualDesktop')}
        </span>
      </span>
      <span className={ROW_ACTIONS}>
        <button type="button" className="btn-raised" disabled={disabled || picking} onClick={onImport}>
          {t('models.import')}
        </button>
      </span>
    </div>
  )
}

/** 在系统浏览器中打开的链接 */
function ExternalLink({ href, className = '', children }: { href: string; className?: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => {
        e.preventDefault()
        openExternal(href)
      }}
      className={`text-tone-blue hover:text-blue-600 dark:hover:text-blue-300 ${className}`}
    >
      {children}
    </a>
  )
}

/** 下载源的选择；自定义地址在切换到其他源时保留 */
export interface SourceChoice {
  type: ModelSource['type']
  url: string
}

const SOURCES: { value: ModelSource['type']; label: string }[] = [
  { value: 'official', label: 'Hugging Face' },
  { value: 'modelscope', get label() { return t('models.modelscope') } },
  { value: 'custom', get label() { return t('common.custom') } },
]

export function toSource(c: SourceChoice): ModelSource {
  return c.type === 'custom' ? { type: 'custom', url: c.url } : { type: c.type }
}

export function SourcePicker({ value, onChange, disabled }: { value: SourceChoice; onChange: (c: SourceChoice) => void; disabled?: boolean }) {
  useLanguage()
  return (
    <div>
      <p className="mb-1.5 text-xs text-fg-muted">{t('models.source')}</p>
      <div className={SEGMENTS}>
        {SOURCES.map((s) => (
          <button key={s.value} type="button" disabled={disabled} className={segmentClass(value.type === s.value)} onClick={() => onChange({ ...value, type: s.value })}>
            {s.label}
          </button>
        ))}
      </div>
      {value.type === 'custom' && (
        <input
          value={value.url}
          onChange={(e) => onChange({ ...value, url: e.target.value })}
          spellCheck={false}
          placeholder="https://hf-mirror.com"
          aria-label={t('models.url')}
          className="input-field mt-2"
        />
      )}
    </div>
  )
}

/** 当前代理状态，可展开修改 */
export function ProxyStatus({ proxy, onProxy }: { proxy: ProxySetting; onProxy: (p: ProxySetting) => void }) {
  useLanguage()
  const [open, setOpen] = useState(false)
  return (
    <>
      <div className="text-xs text-fg-muted">
        {t('models.proxy')}{PROXY_LABEL[proxy.mode]}
        {proxy.mode === 'custom' && !proxy.url.includes('@') ? t('common.parentheses', { value: proxy.url }) : ''}
        <button type="button" className="ml-2 text-tone-blue hover:text-blue-600 dark:hover:text-blue-300" onClick={() => setOpen((v) => !v)}>
          {open ? t('models.collapse') : t('models.change')}
        </button>
        <p className="mt-1 text-fg-faint">{t('models.proxyHint')}</p>
      </div>
      {open && <ProxyForm saved={proxy} onSaved={onProxy} />}
    </>
  )
}

/** `label` 把文件名换成给用户看的名称（含前导空格）；不给时显示文件名 */
function taskText(task: ModelTask, label: (file: string) => string) {
  const n = task.count > 1 ? t('models.position', { index: task.index, total: task.count }) : ''
  const name = label(task.file ?? '')
  if (task.kind === 'delete') return task.file ? t('models.deleting', { name }) : t('models.deletingModel')
  if (task.kind === 'verify') return task.file ? t('models.verifying', { name, progress: n }) : t('models.verifyingModel')
  if (task.phase === 'preparing') return t('models.connecting')
  if (task.phase === 'checking') return t('models.checking', { name, progress: n })
  if (task.phase === 'copying') return t('models.importing', { name, progress: n })
  return t('models.downloading', { name, progress: n })
}

/** 进行中的任务：说明、字节数与速度、进度条（删除没有进度，不显示进度条） */
export function TaskProgress({ label = (f) => ` ${f}`, className = '' }: { label?: (file: string) => string; className?: string }) {
  useLanguage()
  const task = useSetupStore((s) => s.task)
  if (!task || task.state !== 'running') return null
  return <ProgressBar text={taskText(task, label)} done={task.done} total={task.total} speed={task.speed} bar={task.kind !== 'delete'} className={className} />
}

/** 暂停或出错中断的下载（`interrupted`）：已下载的部分，进度条停在那里 */
export function PausedProgress({ label, file, interrupted, className = '' }: { label: string; file: ModelFileStatus; interrupted: boolean; className?: string }) {
  useLanguage()
  return <ProgressBar text={t('models.status', { state: interrupted ? t('models.interrupted') : t('models.paused'), label })} done={file.partialBytes} total={file.bytes} bar className={className} paused />
}

function ProgressBar({ text, done, total, speed, bar, paused, className }: { text: string; done: number; total: number; speed?: number | null; bar: boolean; paused?: boolean; className: string }) {
  return (
    <div className={className}>
      <div className="flex items-baseline justify-between gap-x-3 text-xs text-fg-muted max-sm:flex-wrap max-sm:gap-y-0.5">
        <span className="truncate max-sm:whitespace-normal">{text}</span>
        {total > 0 && (
          <span className="flex-shrink-0">
            {formatSize(done)} / {formatSize(total)}
            {speed ? ` · ${formatSize(speed)}/s` : ''}
          </span>
        )}
      </div>
      {bar && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-fill-hover">
          <div className={`h-full rounded-full transition-all duration-200 ${paused ? 'bg-gray-400 dark:bg-gray-500' : 'bg-blue-500'}`} style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
        </div>
      )}
    </div>
  )
}

/** 进度条右侧暂停或继续下载的图标按钮 */
export function PauseResumeButton({ paused, disabled, onClick }: { paused: boolean; disabled?: boolean; onClick: () => void }) {
  useLanguage()
  const label = paused ? t('models.resume') : t('models.pause')
  return (
    <TooltipButton
      tooltip={label}
      disabled={disabled}
      onClick={onClick}
      className="relative flex flex-shrink-0 rounded-lg p-1.5 text-fg-muted transition hover:bg-fill-hover hover:text-fg-body disabled:cursor-not-allowed disabled:opacity-50"
    >
      {paused ? <PlayIcon className="h-5 w-5" /> : <PauseIcon className="h-5 w-5" />}
    </TooltipButton>
  )
}

/** 任务结束后的说明的颜色 */
export function taskMessageClass(t: Pick<ModelTask, 'state'>) {
  if (t.state === 'failed') return 'text-tone-red'
  if (t.state === 'done') return 'text-tone-green'
  return 'text-fg-muted'
}
