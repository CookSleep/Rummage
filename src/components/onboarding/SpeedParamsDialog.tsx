import { t } from '../../i18n'
import type { ParamValues } from '../../types'
import { useParamDefs } from '../../hooks/useParamDefs'
import { setParam } from '../../hooks/useParamValues'
import { saveParam } from '../../lib/params'
import ConfirmDialog from '../ConfirmDialog'
import LoadError from '../LoadError'
import ParamField from '../setup/ParamField'

/** 影响建立索引速度的参数，按此顺序列出 */
const SPEED_KEYS = ['image_tokens', 'long_image_tokens', 'video_frame_tokens', 'chunk_tokens', 'index_threads']

/**
 * 引导“检测设备”一步的“高级”：只列出影响建立索引速度的参数，修改即保存。引导时还没有索引，影响索引的参数也不确认重建；
 * 只在其他平台显示的参数不列出
 */
export default function SpeedParamsDialog({ values, onClose }: { values: ParamValues; onClose: () => void }) {
  const { defs, loadError, load } = useParamDefs()
  const list = SPEED_KEYS.flatMap((k) => defs?.find((d) => d.key === k) ?? [])

  return (
    <ConfirmDialog title={t('devices.advanced')} message={t('devices.speedHint')} confirmText={t('devices.done')} hideCancel onConfirm={onClose} onCancel={onClose}>
      <div className="space-y-4">
        {loadError && <LoadError message={loadError} onRetry={load} />}
        {list.map((d) => (
          <ParamField key={d.key} def={d} value={values[d.key] ?? d.default} onChange={(v) => values[d.key] !== v && void saveParam(setParam, d.key, v)} />
        ))}
      </div>
    </ConfirmDialog>
  )
}
