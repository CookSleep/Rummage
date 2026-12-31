import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode, type SVGProps } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage, whenLanguageSynced } from '../../i18n'
import type { AgentClient, AgentInfo, AgentState } from '../../types'
import { SKILL_LABEL } from '../../lib/agent'
import { copyText } from '../../lib/clipboard'
import { errorMessage } from '../../lib/errors'
import { trimPeriod } from '../../lib/format'
import { CARD_ROW, ROW_ACTIONS, ROW_DESC, ROW_ICON_TILE, ROW_LONG_TEXT, SECTION_TITLE } from '../../lib/uiClasses'
import { CheckIcon, ClaudeCodeIcon, ClaudeIcon, CodexIcon, CopyIcon, CursorIcon, FolderIcon, OpenCodeIcon, VscodeIcon } from '../icons'
import LoadError from '../LoadError'
import PathText from '../PathText'
import TruncatedText from '../TruncatedText'
import { showToast } from '../Toast'
import TooltipButton from '../TooltipButton'

const CLIENT_LABEL: Record<AgentClient, string> = {
  claudeCode: 'Claude Code',
  codex: 'Codex',
  claudeDesktop: 'Claude Desktop',
  cursor: 'Cursor',
  vscode: 'VS Code',
  opencode: 'OpenCode',
}

const CLIENT_ICON: Record<AgentClient, ComponentType<SVGProps<SVGSVGElement>>> = {
  claudeCode: ClaudeCodeIcon,
  codex: CodexIcon,
  claudeDesktop: ClaudeIcon,
  cursor: CursorIcon,
  vscode: VscodeIcon,
  opencode: OpenCodeIcon,
}

/** 复制给用户手动添加的配置；写 `rummage-core.exe` 的完整路径，不依赖安装时是否加入 PATH */
function mcpConfig(client: AgentClient, exe: string) {
  const json = (v: unknown) => JSON.stringify(v, null, 2)
  if (client === 'claudeCode') return `claude mcp add --scope user rummage -- "${exe}" mcp`
  if (client === 'codex') return `codex mcp add rummage -- "${exe}" mcp`
  if (client === 'vscode') return json({ servers: { rummage: { type: 'stdio', command: exe, args: ['mcp'] } } })
  // OpenCode 2 也能读 1 的这种写法
  if (client === 'opencode') return json({ mcp: { rummage: { type: 'local', command: [exe, 'mcp'], enabled: true } } })
  return json({ mcpServers: { rummage: { command: exe, args: ['mcp'] } } })
}

const SUBTITLE = 'mt-0.5 block text-xs text-fg-muted'
const SUBTITLE_WARN = 'mt-0.5 block text-xs text-tone-amber'

/** 卡片中的一行：图标、名称、下方的路径或状态说明，右侧为操作 */
function Row({ icon, title, path, note, warn, children }: { icon: ReactNode; title: string; path?: string; note?: string; warn?: boolean; children: ReactNode }) {
  return (
    <div className={CARD_ROW}>
      <span className={`${ROW_ICON_TILE} icon-tile`}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-fg">{title}</span>
        {note ? (
          <span className={warn ? SUBTITLE_WARN : SUBTITLE}>{note}</span>
        ) : (
          path && (
            <TruncatedText text={path} selectable className={`${SUBTITLE} ${ROW_LONG_TEXT}`}>
              <PathText path={path} />
            </TruncatedText>
          )
        )}
      </span>
      <span className={`gap-1.5 ${ROW_ACTIONS}`}>{children}</span>
    </div>
  )
}

/**
 * “Agent”页：把 Rummage 的 MCP 服务添加到常用 AI 工具（检测到的工具可直接添加、更新与移除，都可复制配置手动添加），
 * 以及把随安装包附带的 Skill 安装到 Claude Code 或 `~/.agents/skills`。改动由 Rust 侧完成（`src-tauri/src/agent.rs`），
 * 只改名为 rummage 的那一项；不依赖后台服务
 */
export default function AgentTab() {
  const language = useLanguage()
  const added = (
    <span className="mr-1 inline-flex items-center gap-1 text-xs text-tone-green">
      <CheckIcon className="h-3.5 w-3.5" />
      {t('agent.added')}
    </span>
  )
  const [info, setInfo] = useState<AgentInfo | null>(null)
  const [loadError, setLoadError] = useState('')
  // 正在处理的行，处理期间该行的按钮不可用
  const [busy, setBusy] = useState('')

  const revision = useRef(0)
  const load = useCallback(() => {
    const id = ++revision.current
    whenLanguageSynced()
      .then(() => invoke<AgentInfo>('agent_info'))
      .then((i) => {
        if (revision.current !== id) return
        setInfo(i)
        setLoadError('')
      })
      .catch((err) => {
        if (revision.current !== id) return
        console.warn('Could not read AI tool configuration', err)
        setLoadError(errorMessage(err, t('agent.readFailed')))
      })
  }, [])

  useEffect(() => {
    load()
    window.addEventListener('skills-updated', load)
    return () => {
      revision.current++
      window.removeEventListener('skills-updated', load)
    }
  }, [load, language])

  const act = (key: string, cmd: string, args: Record<string, string>, done: string) => {
    setBusy(key)
    invoke<AgentInfo>(cmd, args)
      .then((i) => {
        setInfo(i)
        showToast(done, 'success')
      })
      .catch((err) => {
        console.warn(`${cmd} failed`, err)
        showToast(trimPeriod(errorMessage(err, t('onboarding.failed'))), 'error')
      })
      .finally(() => setBusy(''))
  }

  const copy = async (text: string) => {
    try {
      await copyText(text)
      showToast(t('agent.copied'), 'success')
    } catch (err) {
      console.warn(err)
      showToast(t('agent.copyFailed'), 'error')
    }
  }

  const openDir = () => {
    invoke('open_skill_dir').catch((err) => {
      console.warn('Could not open Skill folder', err)
      showToast(trimPeriod(errorMessage(err, t('agent.openFailed'))), 'error')
    })
  }

  if (loadError) return <LoadError message={loadError} onRetry={load} />
  if (!info) return null

  const note = (state: AgentState, invalid: string) => {
    if (state === 'notFound') return { note: t('agent.missing') }
    if (state === 'invalid') return { note: invalid, warn: true }
    if (state === 'outdated') return { note: t('agent.outdated'), warn: true }
    return {}
  }

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div className="space-y-1">
          <h4 className={SECTION_TITLE}>MCP</h4>
          <p className={ROW_DESC}>{t('agent.intro')}</p>
        </div>
        <div className="card">
          {info.clients.map((c) => {
            const label = CLIENT_LABEL[c.id]
            const Icon = CLIENT_ICON[c.id]
            const key = `mcp-${c.id}`
            return (
              <Row key={c.id} icon={<Icon className="h-4 w-4" />} title={label} path={c.path} {...note(c.state, t('agent.invalid'))}>
                {c.state === 'added' && added}
                {(c.state === 'absent' || c.state === 'outdated') && (
                  <button type="button" className="btn-raised" disabled={busy === key} onClick={() => act(key, 'mcp_add', { client: c.id }, t('agent.restart', { client: label }))}>
                    {c.state === 'absent' ? t('agent.add') : t('agent.update')}
                  </button>
                )}
                {(c.state === 'added' || c.state === 'outdated') && (
                  <button type="button" className="btn-raised" disabled={busy === key} onClick={() => act(key, 'mcp_remove', { client: c.id }, t('agent.restartRemoved', { client: label }))}>
                    {t('agent.remove')}
                  </button>
                )}
                <TooltipButton className="btn-icon p-1.5" tooltip={t('agent.copy')} onClick={() => copy(mcpConfig(c.id, info.coreExe))}>
                  <CopyIcon className="h-4 w-4" />
                </TooltipButton>
              </Row>
            )
          })}
        </div>
      </section>

      <section className="space-y-3">
        <div className="space-y-1">
          <h4 className={SECTION_TITLE}>Skill</h4>
          <p className={ROW_DESC}>{t('agent.skillInfo')}</p>
        </div>
        <div className="card">
          {info.skills.map((s) => {
            const key = `skill-${s.id}`
            return (
              <Row key={s.id} icon={s.id === 'claude' ? <ClaudeCodeIcon className="h-4 w-4" /> : <CodexIcon className="h-4 w-4" />} title={SKILL_LABEL[s.id]} path={s.path} {...note(s.state, t('agent.conflict'))}>
                {s.state === 'added' && added}
                {(s.state === 'absent' || s.state === 'outdated') && (
                  <button type="button" className="btn-raised" disabled={busy === key} onClick={() => act(key, 'skill_install', { target: s.id }, s.state === 'absent' ? t('agent.installed') : t('agent.updated'))}>
                    {s.state === 'absent' ? t('common.install') : t('agent.update')}
                  </button>
                )}
                {(s.state === 'added' || s.state === 'outdated') && (
                  <button type="button" className="btn-raised" disabled={busy === key} onClick={() => act(key, 'skill_remove', { target: s.id }, t('agent.removed'))}>
                    {t('agent.remove')}
                  </button>
                )}
              </Row>
            )
          })}
          <Row icon={<FolderIcon className="h-4 w-4" />} title={t('agent.folder')} path={info.skillDir}>
            <button type="button" className="btn-raised" onClick={openDir}>
              {t('common.open')}
            </button>
          </Row>
        </div>
      </section>
    </div>
  )
}
