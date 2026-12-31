import { afterEach, onTestFinished } from 'vitest'
import type { SetupStatus } from '../types'
import { resetLanguageForTests } from '../i18n'
import { useSetupStore } from '../hooks/useSetup'

afterEach(resetLanguageForTests)

/** 单独渲染引导或设置页时提供 App 已读取的状态。 */
export function seedSetup({ task, ...status }: SetupStatus) {
  useSetupStore.setState({ status, task })
  onTestFinished(() => useSetupStore.setState(useSetupStore.getInitialState()))
}
