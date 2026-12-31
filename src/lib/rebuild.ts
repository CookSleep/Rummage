import type { RebuildStatus } from '../types'
import { getLanguage, t } from '../i18n'
import { CONTENT_KINDS } from './kinds'

export function rebuildCounts(byKind: Record<string, number>) {
  return CONTENT_KINDS
    .filter((k) => byKind[k] > 0)
    .map((k) => t(`index.kinds.${k}`, { count: byKind[k], number: byKind[k].toLocaleString(getLanguage()) }))
    .join(t('common.separator'))
}

export function rebuildNotice(r: RebuildStatus) {
  return t('index.rebuild', { counts: rebuildCounts(r.byKind) })
}
