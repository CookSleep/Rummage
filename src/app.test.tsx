// @vitest-environment jsdom

import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { Appearance, CoreStatus, SetupStatus } from './types'

import { type Handler, button, click, device, emitEvent, findButton, flush, mockCore, render, section, selftest, setupStatus, text } from './test/tauri'
import './test/setup'
import App from './App'
import SearchPage from './components/SearchPage'

vi.mock('./components/SearchPage', { spy: true })

const APPEARANCE: Appearance = { language: 'zh-CN', uiFont: 'custom', uiFontName: 'Foo Sans', monoFont: 'builtin', monoFontName: '' }

/** 后台服务：没有列出的命令返回 null；`over` 中的处理函数测试中途可以替换 */
function core(status: CoreStatus, over: Record<string, Handler> = {}) {
  const handlers: Record<string, Handler> = {
    core_status: () => status,
    setup_status: () => setupStatus(),
    get_appearance: () => APPEARANCE,
    get_params: () => ({}),
    param_defs: () => [],
    get_notices: () => [],
    list_roots: () => [],
    data_dir_notices: () => [],
    db_status: () => ({ error: null, rebuildable: false }),
    fetch_releases: () => '[]',
    storage_info: () => ({ dataDir: 'D:\\RummageData', db: 1024, thumbs: 0, models: 0, logs: 0, other: 0 }),
    ...over,
  }
  const calls = mockCore(handlers)
  return { handlers, calls, count: (cmd: string) => calls.filter((c) => c.cmd === cmd).length }
}

const searchShown = () => findButton('设置') !== null

/** 打开设置并切到某一页 */
async function openSettings(tab: string) {
  await click(button('设置'))
  await click(button(tab, document.querySelector('[aria-label="设置"][role="dialog"]')!))
}

async function selectLanguage(label: string) {
  Element.prototype.scrollIntoView = vi.fn()
  await click(button('语言'))
  await click([...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent === label)!)
}

describe('App 启动', () => {
  it('订阅前已发现协议不匹配时，读取当前状态即可显示原因并重试', async () => {
    const { count } = core('protocol_mismatch')
    render(<App />)
    await flush()
    expect(text()).toContain('协议版本不一致')
    await click(button('重试'))
    expect(count('restart_core')).toBe(1)
  })

  it('协议版本不一致时显示原因，重连后清除', async () => {
    core('starting')
    render(<App />)
    await flush()
    await emitEvent('core-status', 'protocol_mismatch')
    expect(text()).toContain('协议版本不一致')
    await emitEvent('core-status', 'running')
    await emitEvent('core-status', 'failed')
    expect(text()).not.toContain('协议版本不一致')
  })

  it.each([
    ['en', 'English', 'Language'],
    ['ru', 'Русский', 'Язык интерфейса'],
  ])('离线切换界面和原生语言为 %s，重连后合并后台字体并按当前语言读取参数表', async (language, label, heading) => {
    const { count, calls } = core('failed')
    render(<App />)
    await flush()
    await openSettings('外观')
    await selectLanguage(label)
    expect(document.documentElement.lang).toBe(language)
    expect(text()).toContain(heading)
    expect(JSON.parse(localStorage.getItem('rummage.appearance')!).language).toBe(language)
    expect(calls).toContainEqual({ cmd: 'set_ui_language', args: { mode: language, language } })
    expect(count('set_appearance')).toBe(0)
    await emitEvent('core-status', 'running')
    expect(calls).toContainEqual({ cmd: 'set_appearance', args: { appearance: { ...APPEARANCE, language } } })
    expect(calls).toContainEqual({ cmd: 'param_defs', args: { language } })
    expect(localStorage.getItem('rummage.languagePending')).toBeNull()
    expect(count('set_param')).toBe(0)
  })

  it('离线切换语言后关闭窗口，重开并重连时保留本地语言和后台字体，写回成功才清除标记', async () => {
    let finish!: () => void
    const { calls } = core('failed', { set_appearance: () => new Promise<void>((resolve) => { finish = resolve }) })
    const { rerender } = render(<App />)
    await flush()
    await openSettings('外观')
    await selectLanguage('English')
    rerender(null)
    rerender(<App />)
    await flush()
    await emitEvent('core-status', 'running')
    expect(document.documentElement.lang).toBe('en')
    expect(calls).toContainEqual({ cmd: 'set_appearance', args: { appearance: { ...APPEARANCE, language: 'en' } } })
    expect(localStorage.getItem('rummage.languagePending')).toBe('en')
    finish()
    await flush()
    expect(localStorage.getItem('rummage.languagePending')).toBeNull()
  })

  it('切换引导语言不改变步骤，只自动更新已过时的 Skill', async () => {
    const { calls, count } = core('running', {
      setup_status: () => setupStatus({ onboarded: false }),
      agent_info: () => ({ skills: [{ id: 'claude', state: 'outdated' }, { id: 'agents', state: 'invalid' }] }),
    })
    render(<App />)
    await flush()
    expect(count('skill_install')).toBe(1)
    await selectLanguage('English')
    expect(text()).toContain('Welcome to Rummage')
    expect(text()).toContain('Add folder')
    expect(count('skill_install')).toBe(2)
    expect(calls.filter((c) => c.cmd === 'skill_install').every((c) => c.args.target === 'claude')).toBe(true)
    expect(count('set_onboarding_step')).toBe(0)
    expect(count('set_param')).toBe(0)
    expect(count('run_selftest')).toBe(0)
  })

  it('拿到引导状态前只显示后台服务的状态，不闪现搜索页', async () => {
    let resolve: (s: SetupStatus) => void = () => {}
    core('running', { setup_status: () => new Promise<SetupStatus>((r) => (resolve = r)) })
    render(<App />)
    await flush()
    expect(text()).toContain('正在启动后台服务，请稍候')
    expect(searchShown()).toBe(false)

    resolve(setupStatus())
    await flush()
    expect(searchShown()).toBe(true)
    expect(text()).not.toContain('正在启动后台服务')
  })

  it('后台服务启动中、重新启动中显示对应的整页提示，连上后显示搜索页', async () => {
    core('starting')
    render(<App />)
    await flush()
    expect(text()).toContain('正在启动后台服务，请稍候')
    expect(searchShown()).toBe(false)

    await emitEvent('core-status', 'restarting')
    expect(text()).toContain('后台服务正在重新启动，请稍候')
    expect(searchShown()).toBe(false)

    await emitEvent('core-status', 'running')
    expect(searchShown()).toBe(true)
  })

  it('等待可信语言，再丢弃切换前迟到的 Skill 状态', async () => {
    let finish!: (info: unknown) => void
    const pending = new Promise((resolve) => { finish = resolve })
    const { count, handlers } = core('running', { agent_info: () => pending })
    render(<App />)
    await flush()
    expect(count('agent_info')).toBe(1)
    await openSettings('外观')
    await selectLanguage('English')
    handlers.agent_info = () => ({ skills: [{ id: 'agents', state: 'absent' }] })
    finish({ skills: [{ id: 'claude', state: 'outdated' }] })
    await flush()
    expect(count('agent_info')).toBe(2)
    expect(count('skill_install')).toBe(0)
  })

  it('跟随系统时响应语言变化，不改写自动模式或触发参数操作', async () => {
    const languages = vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['zh-CN'])
    const { count, calls } = core('running', {
      get_appearance: () => ({ ...APPEARANCE, language: 'auto' }),
      agent_info: () => ({ skills: [] }),
    })
    render(<App />)
    await flush()
    await openSettings('外观')
    languages.mockReturnValue(['fr', 'en-US'])
    act(() => { window.dispatchEvent(new Event('languagechange')) })
    await flush()
    expect(document.documentElement.lang).toBe('en')
    expect(calls).toContainEqual({ cmd: 'set_ui_language', args: { mode: 'auto', language: 'en' } })
    expect(text()).toContain('System default')
    expect(count('param_defs')).toBe(2)
    expect(count('set_appearance')).toBe(0)
    expect(count('set_param')).toBe(0)
  })

  it('还没完成引导时连上后显示引导', async () => {
    core('running', { setup_status: () => setupStatus({ onboarded: false }) })
    render(<App />)
    await flush()
    expect(text()).toContain('欢迎使用 Rummage')
    expect(searchShown()).toBe(false)
  })

  it('后台服务无法启动时显示搜索页与“后台服务无法启动”，点击“重试”调用 restart_core', async () => {
    const { count } = core('failed')
    render(<App />)
    await flush()
    expect(searchShown()).toBe(true)
    expect(text()).toContain('后台服务无法启动')

    await click(button('重试'))
    expect(count('restart_core')).toBe(1)
  })

  it('读取引导状态失败时显示搜索页，不停在启动提示', async () => {
    core('running', {
      setup_status: () => {
        throw { code: 'db', message: '索引数据库不可用。' }
      },
    })
    render(<App />)
    await flush()
    expect(searchShown()).toBe(true)
    expect(text()).not.toContain('正在启动后台服务')
  })

  it('显示过搜索页后，后台服务断开或无法启动都不再退回整页提示', async () => {
    core('running')
    render(<App />)
    await flush()
    expect(searchShown()).toBe(true)

    await emitEvent('core-status', 'restarting')
    expect(searchShown()).toBe(true)
    expect(text()).toContain('后台服务正在重新启动，请稍候')

    await emitEvent('core-status', 'failed')
    expect(searchShown()).toBe(true)
    expect(text()).toContain('后台服务无法启动')
  })
})

it('下载字节数更新进度条，不重新渲染搜索页', async () => {
  core('running')
  render(<App />)
  await flush()
  await openSettings('模型')
  const page = vi.mocked(SearchPage)
  const renders = page.mock.calls.length
  const task = {
    type: 'ModelTask', kind: 'download', state: 'running', phase: 'downloading', file: 'model.gguf',
    index: 1, count: 1, total: 1024, speed: null, message: null,
  }
  await emitEvent('core-event', { ...task, done: 100 })
  expect(text()).toContain('100 B / 1.0 KB')
  await emitEvent('core-event', { ...task, done: 500 })
  expect(text()).toContain('500 B / 1.0 KB')
  expect(page.mock.calls.length).toBe(renders)
})

describe('设置：后台服务重新连上后重新读取', () => {
  it('设备页：断开时显示状态，重新连上后按新的引导状态显示', async () => {
    const { handlers, count } = core('running')
    render(<App />)
    await flush()
    await openSettings('设备')
    expect(text()).toContain('检测结果')

    await emitEvent('core-status', 'restarting')
    expect(text()).toContain('后台服务正在重新启动，请稍候')
    expect(text()).not.toContain('检测结果')

    const gpu = device({ id: 'gpu-3070', gpu: true, name: 'RTX 3070 Laptop', imageMs: 200, state: 'usable' })
    handlers.setup_status = () => setupStatus({ selftest: selftest({ devices: [device(), gpu], selected: 1 }) })
    await emitEvent('core-status', 'running')
    expect(count('setup_status')).toBe(2)
    expect(text(section('检测结果'))).toContain('RTX 3070 Laptop')
  })

  it('设备页：读取引导状态失败时显示原因与“重试”，重试成功后显示设备', async () => {
    let fail = true
    core('running', {
      setup_status: () => {
        if (fail) throw { code: 'db', message: '无法读取设备与模型的状态：索引数据库不可用。' }
        return setupStatus()
      },
    })
    render(<App />)
    await flush()
    await openSettings('设备')
    expect(text()).toContain('无法读取设备与模型的状态：索引数据库不可用。')

    fail = false
    await click(button('重试'))
    expect(text()).not.toContain('无法读取设备与模型的状态')
    expect(text()).toContain('检测结果')
  })

  it('模型页：重新连上后按新的模型状态显示', async () => {
    const { handlers } = core('running')
    render(<App />)
    await flush()
    await openSettings('模型')
    expect(findButton('下载')).toBeNull()

    await emitEvent('core-status', 'restarting')
    expect(text()).toContain('后台服务正在重新启动，请稍候')

    const s = setupStatus()
    handlers.setup_status = () => ({ ...s, mmproj: { ...s.mmproj, ready: false } })
    await emitEvent('core-status', 'running')
    expect(findButton('下载')).not.toBeNull()
  })

  it('网络页：断开时代理分区显示状态，重新连上后重新读取并显示代理设置', async () => {
    const { count } = core('running', { setup_status: () => setupStatus({ proxy: { mode: 'custom', url: 'http://127.0.0.1:7890' } }) })
    render(<App />)
    await flush()
    await openSettings('网络')
    const proxyUrl = () => document.querySelector<HTMLInputElement>('[aria-label="代理地址"]')
    expect(proxyUrl()?.value).toBe('http://127.0.0.1:7890')

    await emitEvent('core-status', 'restarting')
    expect(text(section('网络'))).toContain('后台服务正在重新启动，请稍候')
    expect(proxyUrl()).toBeNull()
    // 存在本地的“自动检查更新”不受影响
    expect(text(section('更新'))).toContain('自动检查更新')

    await emitEvent('core-status', 'running')
    expect(count('setup_status')).toBe(2)
    expect(proxyUrl()?.value).toBe('http://127.0.0.1:7890')
  })

  it('外观页：断开时字体分区显示状态，重新连上后显示后台服务中的字体', async () => {
    const { handlers } = core('running')
    render(<App />)
    await flush()
    await openSettings('外观')
    const uiFont = () => document.querySelector<HTMLInputElement>('[aria-label="界面字体名称"]')
    expect(uiFont()?.value).toBe('Foo Sans')

    await emitEvent('core-status', 'restarting')
    expect(text(section('字体'))).toContain('后台服务正在重新启动，请稍候')
    expect(uiFont()).toBeNull()

    handlers.get_appearance = () => ({ ...APPEARANCE, uiFontName: 'Bar Sans' })
    await emitEvent('core-status', 'running')
    expect(uiFont()?.value).toBe('Bar Sans')
  })

  it('数据页：断开时索引分区显示状态，重新连上后可以清空索引', async () => {
    core('running')
    render(<App />)
    await flush()
    await openSettings('数据')
    expect(findButton('清空')).not.toBeNull()

    await emitEvent('core-status', 'failed')
    expect(text(section('索引'))).toContain('后台服务无法启动')
    expect(findButton('清空')).toBeNull()
    // 数据目录不依赖后台服务，照常显示
    expect(text(section('数据目录'))).toContain('D:\\RummageData')

    await emitEvent('core-status', 'running')
    expect(findButton('清空')).not.toBeNull()
  })

  it('参数页：断开时显示状态，重新连上后重新读取参数', async () => {
    const { count } = core('running')
    render(<App />)
    await flush()
    await click(button('设置'))
    expect(count('param_defs')).toBe(1)
    expect(count('get_params')).toBe(1)
    expect(text()).toContain('文件类型')

    await emitEvent('core-status', 'restarting')
    expect(text()).not.toContain('文件类型')

    await emitEvent('core-status', 'running')
    expect(count('param_defs')).toBe(2)
    expect(count('get_params')).toBe(2)
    expect(text()).toContain('文件类型')
  })
})

describe('搜索页：后台服务重新连上后重新读取', () => {
  it('筛选条的文件夹列表在重新连上后重新读取', async () => {
    const { handlers, count } = core('running')
    render(<App />)
    await flush()
    expect(count('list_roots')).toBe(1)

    await emitEvent('core-status', 'restarting')
    handlers.list_roots = () => [{ id: 1, path: 'D:\\照片', offline: false, missing: false, files: 3, excludes: [], skipNomedia: true, scanning: false }]
    await emitEvent('core-status', 'running')
    expect(count('list_roots')).toBe(2)
    expect(count('get_folder_filter')).toBe(2)
    expect(button('文件夹').getAttribute('aria-disabled')).toBeNull()
  })
})
