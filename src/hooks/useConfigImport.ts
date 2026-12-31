import { useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { t } from '../i18n'
import type { ConfigImport, ConfigPreview, ParamDef, ParamValue } from '../types'
import { errorMessage } from '../lib/errors'
import { importMessage } from '../lib/config'
import { showToast } from '../components/Toast'

/**
 * 导入配置：Rust 侧选择并校验文件（`import_config`），再导入（`apply_config`）。
 * 传入 `defs` 时（设置页），会改变影响索引的参数就先等确认（`pending`，确认文字见 `rebuildConfirmText`），同参数页的修改；
 * 引导中还没有建立索引，传空，不确认。结果与失败原因都用胶囊通知，成功后调用 `onDone`；参数已保存、但需要告诉用户的情况接在结果后面
 */
export function useConfigImport(defs: ParamDef[] | null, onDone?: () => void) {
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<[ParamDef, ParamValue][] | null>(null)

  const apply = () => {
    invoke<ConfigImport>('apply_config')
      .then((r) => {
        showToast(r.warning ? `${importMessage(r)}\n${errorMessage(r.warning, '')}` : importMessage(r), r.warning ? 'info' : 'success')
        onDone?.()
      })
      .catch((err) => {
        console.warn('Configuration import failed', err)
        showToast(errorMessage(err, t('errors.importFailed')), 'error')
      })
      .finally(() => setBusy(false))
  }

  const start = () => {
    setBusy(true)
    invoke<ConfigPreview | null>('import_config')
      .then((p) => {
        if (!p) {
          setBusy(false)
          return
        }
        const changes = (defs ?? []).filter((d) => d.key in p.params).map((d): [ParamDef, ParamValue] => [d, p.params[d.key]])
        if (changes.some(([d]) => d.affectsIndex)) {
          setPending(changes)
          return
        }
        apply()
      })
      .catch((err) => {
        console.warn('Could not read configuration', err)
        showToast(errorMessage(err, t('errors.readConfig')), 'error')
        setBusy(false)
      })
  }

  const confirm = () => {
    setPending(null)
    apply()
  }

  const cancel = () => {
    setPending(null)
    setBusy(false)
  }

  return { busy, pending, start, confirm, cancel }
}
