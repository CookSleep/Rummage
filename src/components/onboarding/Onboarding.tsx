import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { getLanguageMode, setLanguageMode, t, useLanguage, type LanguageMode } from '../../i18n'
import type { CoreStatus, ParamValues, RootInfo } from '../../types'
import { useBackLayer } from '../../hooks/useBackLayer'
import { useConfigImport } from '../../hooks/useConfigImport'
import { useParamDefs } from '../../hooks/useParamDefs'
import { refreshParams, setParam, useParamStore, useParamValues } from '../../hooks/useParamValues'
import { updateSetup, useSetupStore } from '../../hooks/useSetup'
import { useStorageAccess } from '../../hooks/useStorageAccess'
import { selftestText } from '../../lib/device'
import { errorMessage } from '../../lib/errors'
import { KIND_PARAMS, kindsOf, needsMmproj } from '../../lib/kinds'
import { anyModelReady, requiredModel, rowFile } from '../../lib/models'
import { isAndroid } from '../../lib/platform'
import CoreStatusNotice from '../CoreStatusNotice'
import LanguageSelect from '../LanguageSelect'
import LoadError from '../LoadError'
import { showToast } from '../Toast'
import BackgroundRunRow from '../setup/BackgroundRunRow'
import FolderList from '../setup/FolderList'
import KindOptions from '../setup/KindOptions'
import EstimateStep from './EstimateStep'
import ModelStep from './ModelStep'
import SelftestStep from './SelftestStep'

const STEPS = ['common.selectFolders', 'onboarding.types', 'onboarding.download', 'onboarding.devices', 'onboarding.estimateTitle'] as const

/**
 * 首次使用引导：选文件夹 → 选类型 → 下载模型 → 检测设备 → 预估后开始建索引。
 * 每一步的必需项完成后才能进入下一步：至少一个文件夹、至少一种类型、所需的模型都可用且通过完整校验（开着“图片”“音频”或“视频”时还要 mmproj）、
 * 检测完成，或选择只用 CPU（结果过期时可以直接继续，建立索引时后台服务会自动重新检测）。
 * Android 上所需的模型只有一个（`requiredModel`）；只下了 NPU 模型而 NPU 检测未通过时，检测一步请用户回到上一步下载通用模型。
 * 进行到的步骤记在后台服务中（随数据目录迁移），重启后（包括更改数据目录后的重启）从这一步继续；
 * 之前某一步的必需项已不满足（如模型被删除）时退回到那一步。
 * 各步都要用后台服务：不可用时内容区只显示它的状态（步骤条保留），不能前进；重新连上后重新读取。
 * 手机宽度下按钮固定在底部；Android 的返回键回到上一步，最后一步另有“后台运行”（不强制）。
 * 第 1 步可以导入在另一台同类设备上导出的配置：添加文件夹前导入，文件夹步骤直接列出导入的文件夹（`RootsChanged`），
 * 之后各步的文件类型与参数也是导入后的值；还没有建立索引，不确认重建
 */
export default function Onboarding({ coreStatus, language = getLanguageMode(), onLanguage = setLanguageMode }: {
  coreStatus: CoreStatus
  language?: LanguageMode
  onLanguage?: (mode: LanguageMode) => Promise<void> | void
}) {
  useLanguage()
  const running = coreStatus === 'running'
  const status = useSetupStore((s) => s.status!)
  const verifyPending = useSetupStore(({ task }) => task?.kind === 'verify' && (task.state === 'running' || task.state === 'done'))
  // 恢复到上次的步骤之前为空
  const [step, setStep] = useState<number | null>(null)
  const [rootCount, setRootCount] = useState<number | null>(null)
  // 读取过文件夹列表；读取失败时文件夹数未知（为空），不据此退回第 1 步
  const [rootsRead, setRootsRead] = useState(false)
  const [finishing, setFinishing] = useState(false)
  const values = useParamValues(running)
  const paramsError = useParamStore((s) => s.error?.() ?? '')
  // 保存期间只覆盖正在修改的参数，失败时该项随即恢复为后台服务的值。
  const [saving, setSaving] = useState<ParamValues>({})
  const current = { ...values, ...saving }
  const kinds = values && kindsOf(current)
  const preset = typeof current.video_preset === 'number' ? current.video_preset : undefined
  const { defs } = useParamDefs(running)
  const minFree = current.min_free_disk_gb ?? defs?.find((d) => d.key === 'min_free_disk_gb')?.default
  const minFreeGb = typeof minFree === 'number' ? minFree : 0

  const config = useConfigImport(null, refreshParams)
  // Android 授权前导入会丢掉配置中的全部文件夹：按钮显示为不可用，点击时提示先授权
  const storage = useStorageAccess()
  const importBlocked = storage.granted === false
  const importConfig = () => {
    if (importBlocked) {
      showToast(t('onboarding.permission'))
      return
    }
    config.start()
  }

  useEffect(() => {
    if (!running) return
    invoke<RootInfo[]>('list_roots')
      .then((roots) => setRootCount(roots.length))
      .catch((err) => console.warn('Could not read folders', err))
      .finally(() => setRootsRead(true))
  }, [running])

  const save = async (key: string, value: boolean | number) => {
    setSaving((s) => ({ ...s, [key]: value }))
    try {
      const note = await setParam(key, value)
      if (note) showToast(note)
    } catch (err) {
      console.warn(key === 'video_preset' ? 'Could not save video preset' : 'Could not save file types', err)
      showToast(errorMessage(err, t('onboarding.saveFailed')), 'error')
    } finally {
      setSaving((s) => {
        if (s[key] !== value) return s
        const { [key]: _, ...rest } = s
        return rest
      })
    }
  }

  const st = status.selftest
  const mmprojOn = Boolean(kinds && needsMmproj(kinds))
  const required = requiredModel(status)
  const reqFile = rowFile(status, required)
  // Android：只要一个模型
  const androidModel = !reqFile.ready
    ? t('onboarding.needModel')
    : reqFile.verified === false
      ? t('onboarding.invalid', { model: required.label })
      : reqFile.verified !== true
        ? verifyPending
          ? t('onboarding.waitVerify')
          : t('onboarding.notVerified')
        : ''
  /** 第 `i` 步还缺的必需项；没有时为空串 */
  const blockerAt = (i: number) => [
    rootCount === 0 ? t('onboarding.needFolder') : '',
    kinds && !kinds.documents && !mmprojOn ? t('onboarding.needType') : '',
    isAndroid
      ? androidModel
      : !status.model.ready
      ? t('onboarding.needModel')
      : status.model.verified === false
        ? t('onboarding.textInvalid')
        : mmprojOn && !status.mmproj.ready
          ? t('onboarding.missingMedia')
          : mmprojOn && status.mmproj.verified === false
            ? t('onboarding.mediaInvalid')
            : status.model.verified !== true || (mmprojOn && status.mmproj.verified !== true)
              ? verifyPending
                ? t('onboarding.waitVerify')
                : t('onboarding.notVerified')
              : '',
    st.running
      ? t('onboarding.waitTest')
      : st.preferred === 'cpu'
        ? isAndroid && !status.model.ready
          ? t('onboarding.cpuNeedsModel')
          : ''
        : !st.devices.length
          ? t('onboarding.startTest')
          : isAndroid && !st.devices.some((d) => d.status === 'passed')
            ? status.model.ready
              ? t('onboarding.retryTest')
              : t('onboarding.npuFailed')
            : '',
    '',
  ][i]

  // 恢复到记下的步骤：从头检查之前各步的必需项，第一个不满足的就停在那一步
  useEffect(() => {
    if (step !== null || !kinds || !rootsRead) return
    const saved = Math.min(status.step, STEPS.length - 1)
    let target = 0
    while (target < saved && !blockerAt(target)) target++
    setStep(target)
  })

  const go = (next: number) => {
    setStep(next)
    invoke('set_onboarding_step', { step: next }).catch((err) => console.warn('Could not save setup step', err))
  }

  const finish = () => {
    setFinishing(true)
    invoke('finish_setup')
      .then(() => updateSetup({ onboarded: true }))
      .catch((err) => {
        console.warn('Could not finish setup', err)
        showToast(errorMessage(err, t('onboarding.failedSetup')), 'error')
      })
      .finally(() => setFinishing(false))
  }

  const blocker = step === null ? '' : blockerAt(step)
  const last = step === STEPS.length - 1
  useBackLayer(() => step !== null && go(step - 1), step !== null && step > 0 && running)

  return (
    <main className="flex min-h-screen justify-center px-4 pt-[calc(1.5rem+var(--safe-top))] sm:px-6 sm:py-10">
      {/* 状态栏的底色：页面滚动时内容不和状态栏图标叠在一起 */}
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-30 h-[var(--safe-top)] bg-chrome/85 backdrop-blur-xl" />
      <div className="flex w-full max-w-xl flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold text-fg">{t('onboarding.welcome')}</h1>
          <div className="ml-auto">
            <LanguageSelect value={language} onChange={(mode) => {
              void onLanguage(mode)?.catch((err) => showToast(errorMessage(err, t('appearance.saveFailed')), 'error'))
            }} />
          </div>
        </div>
        <p className="mt-1 text-sm text-fg-muted">{t('onboarding.introSearch')}</p>

        <ol className="mt-6 flex items-start gap-1.5 text-xs">
          {STEPS.map((label, i) => (
            <li key={label} className="flex min-w-0 flex-1 flex-col gap-1.5 [overflow-wrap:anywhere]">
              <div className={`h-1 rounded-full transition duration-200 ${step !== null && i <= step ? 'bg-blue-500' : 'bg-fill-hover'}`} />
              <span className={i === step ? 'font-medium text-fg-body' : 'text-fg-faint'}>{t(label)}</span>
            </li>
          ))}
        </ol>

        <section className="mt-5 rounded-3xl border border-white/50 bg-surface p-4 shadow-[0_8px_40px_rgb(0,0,0,0.06)] ring-1 ring-edge dark:border-white/[0.08] sm:p-6">
          {!running && <CoreStatusNotice status={coreStatus} className="py-16" />}
          {running && step === 0 && <FolderList onCount={setRootCount} />}
          {running && step === 1 && kinds && (
            <KindOptions
              kinds={kinds}
              mmprojBytes={status.mmproj.bytes}
              mmprojReady={status.mmproj.ready}
              onChange={(key, on) => save(KIND_PARAMS[key], on)}
              preset={preset}
              onPreset={(value) => save('video_preset', value)}
            />
          )}
          {running && step === 2 && kinds && <ModelStep status={status} mmproj={mmprojOn} onProxy={(proxy) => updateSetup({ proxy })} />}
          {running && step === 3 && <SelftestStep selftest={st} model={isAndroid ? anyModelReady(status) : status.model.ready} cpu={!isAndroid || status.model.ready} text={selftestText(status)} />}
          {running && step === 4 && kinds && <EstimateStep kinds={kinds} preset={preset} selftest={st} minFreeGb={minFreeGb} />}
          {running && step === 4 && isAndroid && (
            <div className="mt-5">
              <BackgroundRunRow />
            </div>
          )}
        </section>

        {running && paramsError && <LoadError message={paramsError} onRetry={refreshParams} className="mt-3 px-1" />}

        {step !== null && (
          <footer className="mt-5 flex flex-wrap items-center gap-3 max-sm:sticky max-sm:bottom-0 max-sm:-mx-4 max-sm:mt-auto max-sm:bg-chrome/85 max-sm:px-4 max-sm:pb-[calc(0.75rem+var(--safe-bottom))] max-sm:pt-5 max-sm:backdrop-blur-xl">
            {step > 0 && (
              <button type="button" className="btn-secondary shrink-0" disabled={!running} onClick={() => go(step - 1)}>
                {t('onboarding.previous')}
              </button>
            )}
            {step === 0 && (
              <button type="button" className={`shrink-0 btn-secondary ${importBlocked ? 'cursor-not-allowed opacity-50' : ''}`} aria-disabled={importBlocked || undefined} disabled={!running || config.busy} onClick={importConfig}>
                {config.busy ? t('onboarding.importing') : t('onboarding.import')}
              </button>
            )}
            <span className="ml-auto min-w-0 flex-1 text-right text-xs text-fg-faint max-sm:order-first max-sm:basis-full max-sm:text-center empty:hidden">{blocker}</span>
            {last ? (
              <button type="button" className="btn-primary ml-auto shrink-0" disabled={finishing || !running} onClick={finish}>
                {t('onboarding.start')}
              </button>
            ) : (
              <button
                type="button"
                className="btn-primary ml-auto shrink-0"
                disabled={Boolean(blocker) || !kinds || !running}
                onClick={() => go(step + 1)}
              >
                {t('onboarding.next')}
              </button>
            )}
          </footer>
        )}
      </div>
    </main>
  )
}
