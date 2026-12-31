import { t } from '../i18n'
import type { ConfigImport } from '../types'

/** 导入配置后的胶囊通知，按丢弃的情况拼成一句 */
export function importMessage(r: ConfigImport) {
  const parts = [
    r.missing ? t('data.missing', { count: r.missing }) : '',
    r.inaccessible ? t('data.inaccessible', { count: r.inaccessible }) : '',
    r.failed ? t('data.failed', { count: r.failed }) : '',
    r.droppedParams ? t('data.dropped', { count: r.droppedParams }) : '',
  ].filter(Boolean)
  return [t('data.imported'), ...parts].join(t('data.separator'))
}
