import type { LanguageMode } from '../types'
import { t, useLanguage } from '../i18n'
import Select from './Select'

export default function LanguageSelect({ value, onChange }: { value: LanguageMode; onChange: (mode: LanguageMode) => void }) {
  useLanguage()
  return (
    <div className="w-max max-w-full">
      <Select<LanguageMode>
        label={t('appearance.language')}
        value={value}
        onChange={onChange}
        options={[
          { value: 'auto', label: t('settings.system') },
          { value: 'zh-CN', label: t('appearance.chinese', { lng: 'zh-CN' }) },
          { value: 'en', label: 'English' },
          { value: 'ru', label: 'Русский' },
        ]}
      />
    </div>
  )
}
