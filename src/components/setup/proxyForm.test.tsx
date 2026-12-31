// @vitest-environment jsdom

import { act } from 'react'
import { expect, it, vi } from 'vitest'

import { button, click, mockCore, render, text } from '../../test/tauri'
import '../../test/setup'
import { setLanguageMode } from '../../i18n'
import ProxyForm from './ProxyForm'

it('代理地址校验失败后，已有提示随语言切换', async () => {
  mockCore({
    set_proxy: () => {
      throw { code: 'bad_request', reason: 'proxy.socks', message: 'fallback' }
    },
  })
  render(<ProxyForm saved={{ mode: 'system', url: 'socks5://127.0.0.1:1080' }} onSaved={vi.fn()} />)
  await click(button('自定义'))
  expect(text()).toContain('暂不支持 SOCKS 代理')
  await act(async () => setLanguageMode('en'))
  expect(text()).toContain('SOCKS proxies are not supported')
})
