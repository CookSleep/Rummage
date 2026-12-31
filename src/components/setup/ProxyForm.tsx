import { useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage } from '../../i18n'
import type { ProxyMode, ProxySetting } from '../../types'
import { errorMessage } from '../../lib/errors'
import { ERROR_TEXT, SEGMENTS, segmentClass } from '../../lib/uiClasses'
import { EyeIcon, EyeOffIcon } from '../icons'
import Select from '../Select'

export const PROXY_LABEL: Record<ProxyMode, string> = {
  get system() { return t('settings.system') },
  get none() { return t('settings.direct') },
  get custom() { return t('common.custom') },
}

const MODES = (Object.keys(PROXY_LABEL) as ProxyMode[]).map((value) => ({ value, get label() { return PROXY_LABEL[value] } }))

/**
 * 网络代理的简易设置：
 * - 选择“自定义”后先显示地址输入框，填写有效地址后才保存并生效；
 * - 自定义地址保存失败时，分段控件回到当前生效的模式，地址输入框仍保留以便修改；
 * - 地址中带用户名和密码时默认遮挡，可切换显示；只在保存失败时提示。
 * 引导中用分段控件；设置页传入 `label`，显示为“名称 + 下拉选择”的一行
 */
export default function ProxyForm({ saved, onSaved, label }: { saved: ProxySetting; onSaved: (s: ProxySetting) => void; label?: string }) {
  useLanguage()
  const [mode, setMode] = useState(saved.mode)
  const [url, setUrl] = useState(saved.url)
  const [error, setError] = useState<unknown>(null)
  const [showUrl, setShowUrl] = useState(false)
  // 自定义地址保存失败时分段控件回到生效中的模式，地址输入框仍保留
  const [editing, setEditing] = useState(false)
  const showInput = mode === 'custom' || editing
  const hasAuth = url.includes('@')

  const apply = (next: ProxySetting) => {
    if (next.mode === saved.mode && next.url.trim() === saved.url) return
    invoke<ProxySetting>('set_proxy', { setting: next })
      .then((s) => {
        onSaved(s)
        setUrl(s.url)
        setError(null)
        setEditing(false)
      })
      .catch((err) => {
        console.warn('Could not save proxy settings', err)
        setError(err)
        if (next.mode !== 'custom') return
        setMode(saved.mode)
        setEditing(true)
      })
  }

  const pick = (m: ProxyMode) => {
    setMode(m)
    setError(null)
    setEditing(false)
    if (m === 'custom' && !url.trim()) return
    apply({ mode: m, url })
  }

  return (
    <div className="space-y-2">
      {label ? (
        <div className="flex items-center justify-between gap-3">
          <span className="block text-sm text-fg-secondary">{label}</span>
          <div className="min-w-0 max-w-[60%]">
            <Select value={mode} onChange={pick} options={MODES} />
          </div>
        </div>
      ) : (
        <div className={SEGMENTS}>
          {MODES.map((m) => (
            <button key={m.value} type="button" className={segmentClass(mode === m.value)} onClick={() => pick(m.value)}>
              {m.label}
            </button>
          ))}
        </div>
      )}
      {showInput && (
        <div className="relative">
          <input
            value={url}
            onChange={(e) => {
              setUrl(e.target.value)
              setError(null)
            }}
            onBlur={() => apply({ mode: 'custom', url })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') apply({ mode: 'custom', url })
            }}
            type={hasAuth && !showUrl ? 'password' : 'text'}
            spellCheck={false}
            placeholder="http://127.0.0.1:7890"
            aria-label={t('settings.proxyUrl')}
            className={`input-field ${hasAuth ? 'pr-10' : ''}`}
          />
          {hasAuth && (
            <button
              type="button"
              onClick={() => setShowUrl((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 transition-colors hover:text-gray-600"
              tabIndex={-1}
              aria-label={showUrl ? t('settings.hide') : t('settings.show')}
            >
              {showUrl ? <EyeIcon className="h-4 w-4" /> : <EyeOffIcon className="h-4 w-4" />}
            </button>
          )}
        </div>
      )}
      {error !== null && <p data-selectable-text className={ERROR_TEXT}>{errorMessage(error, t('settings.proxyFailed'))}</p>}
      <p className="text-xs text-fg-muted">
        {showInput
          ? t('settings.http')
          : mode === 'none'
            ? t('settings.noProxy')
            : t('settings.proxyHint')}
      </p>
    </div>
  )
}
