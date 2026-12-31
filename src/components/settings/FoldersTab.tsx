import { useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage } from '../../i18n'
import type { ParamValue, ParamValues, RootInfo } from '../../types'
import { useSetupStore } from '../../hooks/useSetup'
import { errorMessage } from '../../lib/errors'
import { KIND_PARAMS, type Kinds, kindsOf, needsMmproj } from '../../lib/kinds'
import { saveParam } from '../../lib/params'
import { isAndroid } from '../../lib/platform'
import { ERROR_TEXT } from '../../lib/uiClasses'
import { InfoIcon, WarningIcon } from '../icons'
import Checkbox from '../Checkbox'
import Tip from '../Tip'
import FolderList from '../setup/FolderList'
import KindOptions from '../setup/KindOptions'

/** 一个文件夹的排除规则编辑区，展开在文件夹行下方；保存后核心重新扫描这个文件夹 */
function Excludes({ root, onClose, onSaved }: { root: RootInfo; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState(root.excludes.join('\n'))
  const [skipNomedia, setSkipNomedia] = useState(root.skipNomedia)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const save = () => {
    setSaving(true)
    setError('')
    invoke('set_root_excludes', { id: root.id, excludes: text.split('\n'), skipNomedia: isAndroid ? skipNomedia : null })
      .then(() => {
        onClose()
        onSaved()
      })
      .catch((err) => {
        console.warn('Could not save exclusion rules', err)
        setError(errorMessage(err, t('folders.saveFailed')))
      })
      .finally(() => setSaving(false))
  }

  return (
    <div className="space-y-2">
      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setError('')
        }}
        onKeyDown={(e) => {
          // 第一次 Esc 只退出编辑，不关闭设置
          if (e.key !== 'Escape') return
          e.stopPropagation()
          e.currentTarget.blur()
        }}
        // 手机宽度下占位提示的第一行会折成两行
        rows={isAndroid ? 5 : 4}
        spellCheck={false}
        placeholder={t('folders.placeholder')}
        aria-label={t('folders.excludes')}
        className="raised w-full resize-y rounded-xl border border-transparent px-3 py-2 font-mono text-xs text-fg-body outline-none transition placeholder:text-fg-faint focus:border-focus-line"
      />
      {/* `.nomedia` 是 Android 的约定 */}
      {isAndroid && (
        <div className="flex items-center gap-1.5">
          {/* 说明图标放在勾选框的 label 外，点它不切换 */}
          <Checkbox checked={skipNomedia} onChange={setSkipNomedia} label={t('folders.skip')} />
          <Tip label={t('folders.skipHint')} className="text-fg-faint">
            <InfoIcon className="h-4 w-4" />
          </Tip>
        </div>
      )}
      {error && <p data-selectable-text className={ERROR_TEXT}>{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="btn-raised">
          {t('common.cancel')}
        </button>
        <button type="button" disabled={saving} onClick={save} className="btn-primary btn-sm shadow-sm">
          {t('common.save')}
        </button>
      </div>
    </div>
  )
}

interface Props {
  values: ParamValues
  setParam: (key: string, value: ParamValue) => Promise<string | null>
  /** 转到“模型”页 */
  onModels: () => void
}

/**
 * “文件夹”页：被索引的文件夹（沿用引导的第 1 步，加上每个文件夹的排除规则）与文件类型开关（引导的第 2 步）。
 * 开着图片、音频或视频但缺少图片与音视频模型时，在开关下方提示，并提供转到“模型”页下载的入口
 */
export default function FoldersTab({ values, setParam, onModels }: Props) {
  useLanguage()
  const mmproj = useSetupStore((s) => s.status?.mmproj)
  const kinds = kindsOf(values)

  const setKind = (key: keyof Kinds, on: boolean) => {
    void saveParam(setParam, KIND_PARAMS[key], on)
  }

  return (
    <div className="space-y-8">
      <FolderList
        section
        editor={{
          label: (r) => (r.excludes.length ? t('folders.count', { count: r.excludes.length }) : t('folders.excludes')),
          panel: (r, close, reload) => <Excludes root={r} onClose={close} onSaved={reload} />,
        }}
      />
      <div>
        <KindOptions section kinds={kinds} mmprojBytes={mmproj?.bytes ?? 0} mmprojReady={mmproj?.ready ?? false} onChange={setKind} />
        {/* Android 上一个模型包含全部模态，没有单独的图片与音视频模型 */}
        {!isAndroid && needsMmproj(kinds) && mmproj && !mmproj.ready && (
          <div className="notice-box mt-4">
            <WarningIcon className="mt-px h-4 w-4 flex-shrink-0" />
            <span className="flex-1">{t('folders.missingModel')}</span>
            <button type="button" className="flex-shrink-0 font-medium hover:underline" onClick={onModels}>
              {t('folders.download')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
