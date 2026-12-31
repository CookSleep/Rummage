import { useEffect, useId, useRef, useState } from 'react'
import { t, useLanguage } from '../../i18n'
import type { FontMode } from '../../types'
import { buildFontStack, getFontLabel, type FontSlot } from '../../lib/fonts'
import { ROW_DESC, ROW_LABEL } from '../../lib/uiClasses'
import { useBackLayer } from '../../hooks/useBackLayer'
import Select from '../Select'
import { SETTING_SELECT_WRAPPER_CLASS } from '../setup/SettingRow'

interface Props {
  slot: FontSlot
  label: string
  description: string
  mode: FontMode
  name: string
  onChange: (mode: FontMode, name: string) => void
}

type LocalFontWindow = Window & { queryLocalFonts?: () => Promise<Array<{ family: string }>> }

const PREVIEW_TEXT = {
  ui: 'appearance.uiSample',
  mono: 'appearance.monoSample',
}

const MODES: FontMode[] = ['builtin', 'system', 'custom']

// 本机字体列表在模块级缓存，两个字段共用，只请求一次，避免反复弹出权限提示
let localFamiliesPromise: Promise<string[]> | null = null

function loadLocalFamilies() {
  localFamiliesPromise ??= (async () => {
    const query = (window as LocalFontWindow).queryLocalFonts
    if (typeof query !== 'function') return []
    try {
      const fonts = await query()
      return Array.from(new Set(fonts.map((font) => font.family))).sort((a, b) => a.localeCompare(b))
    } catch (err) {
      // 不支持、被拒绝或失败时静默退回手动输入
      console.warn('Could not read installed fonts', err)
      return []
    }
  })()
  return localFamiliesPromise
}

/**
 * 一个字体位置（界面或等宽）的设置：内置、系统或自定义字体名，
 * 自定义时可从本机字体中选；下方用所选字体预览
 */
export default function FontSettingField({ slot, label, description, mode, name, onChange }: Props) {
  useLanguage()
  const [nameInput, setNameInput] = useState(name)
  const [localFamilies, setLocalFamilies] = useState<string[]>([])
  const [listOpen, setListOpen] = useState(false)
  const [activeIdx, setActiveIdx] = useState(-1)
  const listRef = useRef<HTMLUListElement>(null)
  const listId = useId()

  useEffect(() => {
    setNameInput(name)
  }, [name])

  useEffect(() => {
    listRef.current?.children[activeIdx]?.scrollIntoView({ block: 'nearest' })
  }, [activeIdx])

  const commitName = (value: string) => {
    const trimmed = value.trim()
    setNameInput(trimmed)
    if (trimmed !== name) onChange(mode, trimmed)
  }

  const keyword = nameInput.trim().toLowerCase()
  const filtered = localFamilies.filter((family) => family.toLowerCase().includes(keyword))
  const showList = listOpen && filtered.length > 0
  useBackLayer(() => {
    setListOpen(false)
    setActiveIdx(-1)
  }, showList)

  const pick = (family: string) => {
    commitName(family)
    setListOpen(false)
    setActiveIdx(-1)
  }

  // 选项与预览用各自的字体渲染；字体未加载时自然回退，不为预览主动加载字体文件
  const previewName = mode === 'custom' ? nameInput : name

  return (
    <div className="block">
      <div className="mb-1 flex items-center justify-between gap-3">
        <span className={`block ${ROW_LABEL}`}>{label}</span>
        <div className={SETTING_SELECT_WRAPPER_CLASS}>
          <Select
            value={mode}
            onChange={(m) => onChange(m, name)}
            options={MODES.map((m) => (m === 'custom' ? { label: t('common.custom'), value: m } : { label: getFontLabel(m), value: m, style: { fontFamily: buildFontStack(slot, m) } }))}
          />
        </div>
      </div>
      {mode === 'custom' && (
        <div className="relative mb-1.5">
          <input
            value={nameInput}
            onChange={(e) => {
              setNameInput(e.target.value)
              setListOpen(true)
              setActiveIdx(-1)
            }}
            onFocus={() => {
              setListOpen(true)
              void loadLocalFamilies().then(setLocalFamilies)
            }}
            onBlur={(e) => {
              commitName(e.target.value)
              setListOpen(false)
              setActiveIdx(-1)
            }}
            onKeyDown={(e) => {
              if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && filtered.length) {
                e.preventDefault()
                setListOpen(true)
                setActiveIdx((i) => (e.key === 'ArrowDown' ? (i + 1) % filtered.length : i <= 0 ? filtered.length - 1 : i - 1))
                return
              }
              if (e.key === 'Enter') {
                if (showList && filtered[activeIdx]) pick(filtered[activeIdx])
                else commitName(e.currentTarget.value)
                setListOpen(false)
                setActiveIdx(-1)
                return
              }
              // 只关闭候选列表，不关闭设置弹窗
              if (e.key === 'Escape' && showList) {
                e.stopPropagation()
                setListOpen(false)
                setActiveIdx(-1)
              }
            }}
            placeholder={t('appearance.installed')}
            aria-label={t('appearance.name', { label })}
            role="combobox"
            aria-expanded={showList}
            aria-autocomplete="list"
            aria-controls={listId}
            aria-activedescendant={showList && activeIdx >= 0 ? `${listId}-${activeIdx}` : undefined}
            className="w-full rounded-xl border border-transparent bg-fill px-3 py-1.5 text-xs text-fg-body outline-none transition focus:border-focus-line"
          />
          {showList && (
            <div className="popover-panel absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl">
              <ul
                ref={listRef}
                id={listId}
                role="listbox"
                className="max-h-56 overflow-y-auto rounded-xl p-1"
              >
                {filtered.map((family, idx) => (
                  <li
                    key={family}
                    id={`${listId}-${idx}`}
                    role="option"
                    aria-selected={idx === activeIdx}
                    onMouseDown={(e) => {
                      // 阻止输入框失焦，保证点击能选中
                      e.preventDefault()
                      pick(family)
                    }}
                    onMouseEnter={() => setActiveIdx(idx)}
                    className={`cursor-pointer truncate rounded-lg px-3 py-1.5 text-sm text-fg-body ${idx === activeIdx ? 'bg-fill-hover' : ''}`}
                    style={{ fontFamily: buildFontStack(slot, 'custom', family) }}
                  >
                    {family}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      <div
        className="mb-1.5 rounded-xl bg-fill-subtle px-3 py-2 [overflow-wrap:anywhere] text-sm text-fg-body"
        style={{ fontFamily: buildFontStack(slot, mode, previewName) }}
      >
        {t(PREVIEW_TEXT[slot])}
      </div>
      <div data-selectable-text className={ROW_DESC}>
        {description}
      </div>
    </div>
  )
}
