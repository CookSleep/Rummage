import type { ReactNode } from 'react'
import { ROW_DESC, ROW_LABEL } from '../../lib/uiClasses'

/** 设置行中下拉框的外层：按最长的选项定宽，最多占六成宽 */
export const SETTING_SELECT_WRAPPER_CLASS = 'w-max min-w-0 max-w-[60%]'

/** 设置页的一行：左侧名称、右侧控件，说明在下方 */
export default function SettingRow({ label, description, children }: { label: ReactNode; description?: ReactNode; children?: ReactNode }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-3">
        <span className={`min-w-0 ${ROW_LABEL}`}>{label}</span>
        {children}
      </div>
      {description && <div data-selectable-text className={ROW_DESC}>{description}</div>}
    </div>
  )
}
