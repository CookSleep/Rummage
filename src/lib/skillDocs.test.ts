import { expect, it } from 'vitest'

const SKILL_DIRS = ['../../skills/rummage/', '../../skills/en/rummage/', '../../skills/ru/rummage/']
const CLI_TOKENS = [
  '--data-dir',
  '--lang <auto|zh-CN|en|ru>',
  '## search',
  '--image',
  '--type',
  '--folder',
  '--since',
  '--until',
  '--limit',
  '--include-weak',
  '--output',
  '--json',
  '## status',
  '## context',
  '## folders',
  '--types',
  '--exclude',
  '--no-exclude',
  '## settings',
  '## failed',
]
const MCP_TOOLS = [
  'search_files',
  'save_search_results',
  'get_hit_context',
  'index_status',
  'list_folders',
  'add_folder',
  'update_folder',
  'remove_folder',
  'get_settings',
  'set_setting',
  'pause_indexing',
  'resume_indexing',
  'list_failed_files',
  'retry_failed_files',
]

it('中英俄 Skill 文件齐全，名称、目录结构与核心文档一致', () => {
  const docs = import.meta.glob<string>('../../skills/{rummage,en/rummage,ru/rummage}/**/*', {
    eager: true,
    query: '?raw',
    import: 'default',
  })
  const paths = SKILL_DIRS.map((dir) => {
    const files = Object.keys(docs).filter((path) => path.startsWith(dir))
    for (const file of files) expect(docs[file].trim(), file).not.toBe('')
    expect(docs[dir + 'SKILL.md'], dir + 'SKILL.md').toMatch(/^---\r?\nname: rummage\r?\n/)
    for (const token of CLI_TOKENS) {
      expect(docs[dir + 'references/cli.md'], `${dir}references/cli.md -> ${token}`).toContain(token)
    }
    for (const tool of MCP_TOOLS) {
      expect(docs[dir + 'references/mcp-setup.md'], `${dir}references/mcp-setup.md -> ${tool}`).toContain(tool)
    }
    return files.map((path) => path.slice(dir.length)).sort()
  })
  expect(paths[0]).toEqual(expect.arrayContaining(['SKILL.md', 'references/cli.md', 'references/mcp-setup.md']))
  expect(paths[1]).toEqual(paths[0])
  expect(paths[2]).toEqual(paths[0])

  const ruFiles = Object.keys(docs).filter((path) => path.startsWith('../../skills/ru/rummage/'))
  for (const file of ruFiles) {
    expect(docs[file], file).not.toMatch(/[\u3400-\u9fff\uf900-\ufaff]/)
  }
})
