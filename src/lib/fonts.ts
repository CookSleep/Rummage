import { t } from '../i18n'
import type { Appearance, FontMode } from '../types'

export type FontSlot = 'ui' | 'mono'

// 内置字体随应用分发，始终从本地字体文件加载
const FONT_SLOTS = {
  ui: {
    family: 'HarmonyOS Sans SC',
    fallback: "'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif",
    cssVar: '--font-ui-sans',
    loadLocal: () => import('../../fonts/harmonyos-sans-sc.css'),
  },
  mono: {
    family: 'Maple Mono NF CN',
    fallback: "'Cascadia Code', 'SF Mono', Menlo, Consolas, monospace",
    cssVar: '--font-mono',
    loadLocal: () => import('../../fonts/maple-mono-nf-cn.css'),
  },
}

function quoteFontFamily(name: string) {
  return `"${name.replace(/["\\]/g, '\\$&')}"`
}

/** 内置字体用内置族名，自定义字体用用户填写的名称，未填写或选择系统字体时只用系统字体回退列表 */
export function buildFontStack(slot: FontSlot, mode: FontMode, name = '') {
  const cfg = FONT_SLOTS[slot]
  const family = mode === 'builtin' ? cfg.family : mode === 'custom' ? name.trim() : ''
  return family ? `${quoteFontFamily(family)}, ${cfg.fallback}` : cfg.fallback
}

/** 只有内置字体才加载字体文件；本地样式表加载后无法移除，但切到其他字体后 CSS 变量已不再引用内置字体 */
function applyFont(slot: FontSlot, mode: FontMode, name = '') {
  const cfg = FONT_SLOTS[slot]
  if (mode === 'builtin') cfg.loadLocal().catch((err) => console.error('Could not load local font', err))
  document.documentElement.style.setProperty(cfg.cssVar, buildFontStack(slot, mode, name))
}

export function applyAppearance(a: Appearance) {
  applyFont('ui', a.uiFont, a.uiFontName)
  applyFont('mono', a.monoFont, a.monoFontName)
}

export function getFontLabel(mode: FontMode, name = '') {
  if (mode === 'custom') return name || t('common.custom')
  return mode === 'builtin' ? t('appearance.builtin') : t('appearance.system')
}
