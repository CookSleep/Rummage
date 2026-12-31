import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage } from '../../i18n'
import type { ParamDef, ParamValue, ParamValues } from '../../types'
import { errorMessage } from '../../lib/errors'
import { saveParam } from '../../lib/params'
import { ROW_DESC, SECTION_TITLE } from '../../lib/uiClasses'
import { showToast } from '../Toast'
import ParamField from '../setup/ParamField'
import SettingRow from '../setup/SettingRow'

/** 搜索历史的参数：参数表中小标题为空，不在参数页的列表中，只在本区显示 */
const HISTORY_KEYS = ['save_history', 'history_limit']

interface Props {
  defs: ParamDef[]
  values: ParamValues
  setParam: (key: string, value: ParamValue) => Promise<string | null>
}

/** “搜索”页底部的搜索历史：保存开关、条数上限与清空 */
export default function HistorySection({ defs, values, setParam }: Props) {
  useLanguage()

  const clear = () => {
    invoke('clear_history')
      .then(() => showToast(t('settings.cleared'), 'success'))
      .catch((err) => {
        console.warn('Could not clear search history', err)
        showToast(errorMessage(err, t('settings.clearFailed')), 'error')
      })
  }

  return (
    <section className="space-y-4">
      <div>
        <h4 className={SECTION_TITLE}>{t('settings.history')}</h4>
        <p className={`mt-1 ${ROW_DESC}`}>{t('settings.historyDescription')}</p>
      </div>
      {HISTORY_KEYS.map((key) => {
        const def = defs.find((d) => d.key === key)
        if (!def) return null
        return <ParamField key={key} def={def} value={values[key] ?? def.default} onChange={(v) => void saveParam(setParam, key, v)} />
      })}
      <SettingRow label={t('settings.clearHistory')}>
        <button type="button" className="btn-raised" onClick={clear}>
          {t('data.clear')}
        </button>
      </SettingRow>
    </section>
  )
}
