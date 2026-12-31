import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { useShallow } from 'zustand/react/shallow'
import { t, useLanguage } from '../../i18n'
import type { ModelFileStatus } from '../../types'
import { useModelTask, useSetupStore } from '../../hooks/useSetup'
import { errorMessage } from '../../lib/errors'
import { formatSize } from '../../lib/format'
import { modelLabel, rowFile } from '../../lib/models'
import { isAndroid } from '../../lib/platform'
import { ROW_DESC, SECTION_TITLE } from '../../lib/uiClasses'
import ConfirmDialog from '../ConfirmDialog'
import { showToast } from '../Toast'
import { ImportRow, type ModelInfo, ModelRow, modelInfos, PausedProgress, PauseResumeButton, type SourceChoice, SourcePicker, TaskProgress, taskMessageClass, toSource } from '../setup/ModelDownload'

interface Props {
  /** 本次打开设置后在这一页开始过任务，或看到过进行中的任务；只显示这些任务的结果，不显示引导中留下的 */
  acted: boolean
  onAct: () => void
}

/**
 * “模型”页：文字模型与图片与音视频模型的安装状态、大小与上次校验的结果；
 * 下载（暂停即取消并保留已下载的部分，继续时续传）、导入、校验，以及删除任一模型（或它下载了一部分的文件）。
 * 设备检测进行中不能下载、导入或删除（检测要打开模型文件），校验不受影响。
 * 任务都在后台服务中进行，同一时间只有一个，关闭设置也会继续；任务结束后引导状态会重新读取。
 * 校验的结果以底部的胶囊通知显示，只显示在这一页看到开始或进行中的校验。
 * 删除文字模型后不能按内容搜索（查询也要它算向量），也不再识别新内容；已建立的索引保留，重新下载或导入后恢复。
 * Android 上为本机芯片的 NPU 模型（芯片有 NPU 版时）与通用模型（`modelInfos`），两者用不同的模型文件，换用时重建索引
 */
export default function ModelsTab({ acted, onAct }: Props) {
  useLanguage()
  const setup = useSetupStore(useShallow(({ status }) => {
    const { model, mmproj, npu, npuChip, tokenizerUrl, selftest } = status!
    return { model, mmproj, npu, npuChip, tokenizerUrl, testing: selftest.running }
  }))
  const [source, setSource] = useState<SourceChoice>({ type: 'official', url: '' })
  // 要删除的模型
  const [confirmDelete, setConfirmDelete] = useState<ModelInfo | null>(null)
  // 在这一页看到过进行中的校验，结束时显示结果；没有看到 running 的（如请求失败）不显示
  const verifying = useRef(false)
  const importing = useRef(false)
  const task = useModelTask()
  const running = task?.state === 'running'

  useEffect(() => {
    if (running) onAct()
  }, [running, onAct])

  useEffect(() => {
    if (!task) return
    if (task.state === 'running') {
      verifying.current = task.kind === 'verify'
      importing.current = task.kind === 'import'
      return
    }
    if (verifying.current && task.message) showToast(task.message, task.state === 'done' ? 'success' : task.state === 'failed' ? 'error' : 'info')
    // 取消导入同样只用胶囊通知说明
    if (importing.current && task.state === 'cancelled' && task.message) showToast(task.message)
    verifying.current = false
    importing.current = false
  }, [task])

  // `import_models` 还没返回
  const [picking, setPicking] = useState(false)
  const blocked = running || setup.testing

  const call = (cmd: string, args?: Record<string, unknown>) => {
    onAct()
    return invoke(cmd, args).catch((err) => {
      console.warn(`${cmd} failed`, err)
      showToast(errorMessage(err, t('onboarding.failed')), 'error')
    })
  }

  const importModels = () => {
    setPicking(true)
    call('import_models').then(() => setPicking(false))
  }

  // 删除确认中的模型
  const infos = modelInfos(setup)
  const delFile = confirmDelete ? rowFile(setup, confirmDelete) : setup.model
  const delName = confirmDelete?.label ?? ''
  // 另一个模型可用时，删除这个只是换用另一个（Android）
  const other = isAndroid && confirmDelete ? infos.find((m) => m.npu !== confirmDelete.npu && rowFile(setup, m).ready) : undefined
  const delPartial = !delFile.ready && delFile.partialBytes > 0
  const delEffect = confirmDelete?.mmproj
    ? t('models.removeMedia')
    : other
      ? t('models.switch', { model: other.label, next: other.label })
      : t('models.removeText')

  const args = (m: ModelInfo) => ({ mmproj: m.mmproj, npu: isAndroid && m.npu })
  const startDownload = (m: ModelInfo) => call('download_models', { source: toSource(source), ...args(m) })
  const actions = (file: ModelFileStatus, m: ModelInfo) => {
    const download = (text: string) => (
      <button type="button" className="btn-primary btn-sm shadow-sm" disabled={blocked || picking} onClick={() => startDownload(m)}>
        {text}
      </button>
    )
    const remove = (
      <button type="button" className="btn-raised-danger" disabled={blocked} onClick={() => setConfirmDelete(m)}>
        {t('models.delete')}
      </button>
    )
    if (!file.ready) {
      // 下载了一部分的在下方显示暂停的进度，从那里继续
      if (file.partialBytes === 0) return download(t('common.download'))
      return remove
    }
    return (
      <>
        {file.verified === false ? (
          download(t('onboarding.redownload'))
        ) : (
          <button
            type="button"
            className="btn-raised"
            disabled={running}
            onClick={() => call('verify_model', args(m))}
          >
            {t('models.verify')}
          </button>
        )}
        {remove}
      </>
    )
  }

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h4 className={SECTION_TITLE}>{t('data.models')}</h4>
        <p className={ROW_DESC}>{t('onboarding.modelInfo')}</p>
        <div className="card">
          {infos.map((m) => {
            const file = rowFile(setup, m)
            return <ModelRow key={m.label} info={m} file={file} running={running} actions={actions(file, m)} />
          })}
          {/* 模型都可用且没有校验出问题时不需要导入 */}
          {infos.some((m) => !rowFile(setup, m).ready || rowFile(setup, m).verified === false) && (
            <ImportRow disabled={blocked} picking={picking} onImport={importModels} tokenizerUrl={setup.tokenizerUrl} npu={Boolean(setup.npu)} />
          )}
        </div>

        {running && task && (
          <div className="flex items-center gap-3">
            <TaskProgress label={modelLabel(setup)} className="min-w-0 flex-1" />
            {task.kind === 'download' ? (
              <PauseResumeButton paused={false} onClick={() => call('cancel_model_task')} />
            ) : (
              task.kind !== 'delete' && (
                <button type="button" className="btn-secondary flex-shrink-0" onClick={() => call('cancel_model_task')}>
                  {t('common.cancel')}
                </button>
              )
            )}
          </div>
        )}
        {/* 暂停或出错中断的下载：进度条停在已下载的位置，点图标续传 */}
        {!running &&
          infos.map((m) => {
            const file = rowFile(setup, m)
            if (file.ready || file.partialBytes === 0) return null
            return (
              <div key={m.label} className="flex items-center gap-3">
                <PausedProgress label={m.label} file={file} interrupted={task?.kind === 'download' && task.state === 'failed'} className="min-w-0 flex-1" />
                <PauseResumeButton paused disabled={blocked || picking} onClick={() => startDownload(m)} />
              </div>
            )
          })}
        {/* 暂停的下载由上面的进度说明；下载、导入成功时行中的状态已说明结果；校验的结果与取消导入用胶囊通知显示 */}
        {acted && !running && task?.message && task.kind !== 'verify' && task.state !== 'cancelled' && !((task.kind === 'download' || task.kind === 'import') && task.state === 'done') && (
          <p data-selectable-text className={`text-xs ${taskMessageClass(task)}`}>
            {task.message}
          </p>
        )}
        {setup.testing && <p className={ROW_DESC}>{t('models.testing')}</p>}
      </section>

      <section className="space-y-3">
        <h4 className={SECTION_TITLE}>{t('common.download')}</h4>
        <SourcePicker value={source} onChange={setSource} disabled={running} />
      </section>

      {confirmDelete && (
        <ConfirmDialog
          title={delPartial ? t('models.partial') : t('models.remove', { model: delName })}
          message={delPartial ? t('models.deletePartial', { model: delName, size: formatSize(delFile.partialBytes) }) : t('models.deleteFull', { model: delName, size: formatSize(delFile.bytes), effect: delEffect })}
          confirmText={t('models.delete')}
          danger
          onConfirm={() => {
            setConfirmDelete(null)
            call('delete_model', args(confirmDelete))
          }}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
    </div>
  )
}
