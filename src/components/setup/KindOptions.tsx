import type { ReactNode } from 'react'
import { t, useLanguage } from '../../i18n'
import { formatSize } from '../../lib/format'
import { type Kinds, VIDEO_PRESETS } from '../../lib/kinds'
import { isAndroid } from '../../lib/platform'
import { renderMessage } from '../ConfirmDialog'
import { AudioIcon, CheckIcon, DocumentIcon, ImageIcon, VideoIcon } from '../icons'

interface CardProps {
  icon: ReactNode
  title: string
  desc: string
  checked: boolean
  onToggle: () => void
}

/** 选项卡片：未选中时与设置里的卡片同底色，选中时用蓝色底与蓝色图标方块，右侧是复选框 */
function KindCard({ icon, title, desc, checked, onToggle }: CardProps) {
  return (
    <button
      type="button"
      aria-pressed={checked}
      onClick={onToggle}
      className={`flex items-center gap-3 rounded-2xl border border-transparent px-4 py-3 text-left outline-none transition-colors duration-200 ${checked ? 'bg-tint-blue hover:bg-blue-500/[0.12] focus-visible:bg-blue-500/[0.12] dark:hover:bg-blue-500/[0.16]' : 'bg-fill hover:bg-fill-hover focus-visible:bg-fill-hover'}`}
    >
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${checked ? 'bg-blue-500 text-white' : 'raised text-fg-secondary'}`}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className={`block text-sm ${checked ? 'font-medium text-tone-blue' : 'text-fg'}`}>{title}</span>
        <span className="mt-0.5 block text-xs text-fg-muted">{desc}</span>
      </span>
      <span className={`flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-[4px] border transition-all duration-200 ${checked ? 'border-transparent bg-blue-500 text-white' : 'border-gray-300 bg-white dark:border-white/15 dark:bg-white/5'}`}>
        {checked && <CheckIcon className="h-2.5 w-2.5" />}
      </span>
    </button>
  )
}

/** 视频识别方式的单选卡片，样式同 `KindCard` 的选中态，右侧是圆形单选框 */
function PresetCard({ title, desc, checked, onSelect }: { title: string; desc: string; checked: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className={`flex items-start gap-2 rounded-2xl border border-transparent px-3 py-2.5 text-left outline-none transition-colors duration-200 ${checked ? 'bg-tint-blue hover:bg-blue-500/[0.12] focus-visible:bg-blue-500/[0.12] dark:hover:bg-blue-500/[0.16]' : 'bg-fill hover:bg-fill-hover focus-visible:bg-fill-hover'}`}
    >
      <span className="min-w-0 flex-1">
        <span className={`block text-sm ${checked ? 'font-medium text-tone-blue' : 'text-fg'}`}>{title}</span>
        <span className="mt-0.5 block text-xs text-fg-muted">{desc}</span>
      </span>
      <span className={`mt-0.5 flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border transition-all duration-200 ${checked ? 'border-blue-500 bg-white dark:bg-white/5' : 'border-gray-300 bg-white dark:border-white/15 dark:bg-white/5'}`}>
        {checked && <span className="h-2 w-2 rounded-full bg-blue-500" />}
      </span>
    </button>
  )
}

interface Props {
  kinds: Kinds
  mmprojBytes: number
  mmprojReady: boolean
  /** 设置页中用分区标题，引导中用步骤标题 */
  section?: boolean
  onChange: (key: keyof Kinds, on: boolean) => void
  /** 当前的视频预设（参数 `video_preset`）；给出 `onPreset` 时显示识别方式 */
  preset?: number
  onPreset?: (value: number) => void
}

/**
 * 第 2 步：希望查找哪些类型的文件。选了图片、音频或视频才需要多模态模型。
 * 引导中选了视频时接着选识别方式（视频预设）；设置中的识别方式在“索引”页
 */
export default function KindOptions({ kinds, mmprojBytes, mmprojReady, section, onChange, preset, onPreset }: Props) {
  useLanguage()
  const icon = 'h-4 w-4'
  const desc = t('folders.kindsHint')
  // Android 上一个模型包含全部模态，不另外下载
  const extra = mmprojReady || isAndroid ? '' : t('folders.extra', { size: formatSize(mmprojBytes) })
  const cards: { key: keyof Kinds; icon: ReactNode; title: string; desc: string }[] = [
    { key: 'documents', icon: <DocumentIcon className={icon} />, title: t('folders.document'), desc: t('folders.documentHint') },
    { key: 'images', icon: <ImageIcon className={icon} />, title: t('folders.image'), desc: t('folders.imageHint', { extra }) },
    { key: 'audio', icon: <AudioIcon className={icon} />, title: t('folders.audio'), desc: t('folders.audioHint', { extra }) },
    { key: 'video', icon: <VideoIcon className={icon} />, title: t('folders.video'), desc: t('folders.videoHint', { extra }) },
  ]
  return (
    <div>
      {section ? (
        <>
          <h4 className="text-sm font-bold text-fg">{t('onboarding.types')}</h4>
          <p className="mt-1 text-xs text-fg-muted">{desc}</p>
        </>
      ) : (
        <>
          <h2 className="text-base font-bold text-fg">{t('folders.kinds')}</h2>
          <p className="mt-1 text-sm text-fg-muted">{desc}</p>
        </>
      )}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {cards.map((c) => (
          <KindCard key={c.key} icon={c.icon} title={c.title} desc={c.desc} checked={kinds[c.key]} onToggle={() => onChange(c.key, !kinds[c.key])} />
        ))}
      </div>
      {kinds.video && onPreset && (
        <div className="mt-5">
          <p className="text-sm text-fg-body">{t('folders.videoGoal')}</p>
          <p className="mt-1 text-xs text-fg-muted">{renderMessage(t('folders.later'))}</p>
          <div role="radiogroup" aria-label={t('folders.preset')} className="mt-3 grid gap-2 sm:grid-cols-3">
            {VIDEO_PRESETS.map((p) => (
              <PresetCard key={p.value} title={p.title} desc={p.desc} checked={preset === p.value} onSelect={() => onPreset(p.value)} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
