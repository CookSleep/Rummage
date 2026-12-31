import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { t, useLanguage } from '../i18n'
import type { FolderFilter, RootInfo } from '../types'
import { customLabel, folderScope, KIND_OPTIONS, TIME_OPTIONS, type Filters, type TimeRange } from '../lib/filter'
import { errorMessage } from '../lib/errors'
import { folderName } from '../lib/format'
import { isTauri } from '../lib/platform'
import { useCoreEvent } from '../hooks/useCoreEvent'
import DateRangePopover from './DateRangePopover'
import FolderFilterDialog from './FolderFilterDialog'
import { FilterIcon } from './icons'
import MultiSelect from './MultiSelect'
import Select from './Select'
import { showToast } from './Toast'

interface Props {
  filters: Filters
  onChange: (next: Filters) => void
  /** 变化时重新读取文件夹列表（设置中可能增删了文件夹） */
  refresh: unknown
  /** 后台服务是否已连接；连上时重新读取文件夹列表 */
  connected: boolean
}

/** 下拉框按内容定宽，限制在这个范围内：选项短时宽度一致，较长的界面文字也能放下 */
const SELECT_WIDTH = 'w-max min-w-32 max-w-[min(16rem,100%)]'

/**
 * 搜索框下方的筛选条：类型多选菜单（至少留一项），文件夹、修改时间下拉框。
 * “自定义”：选项右侧的按钮打开弹窗或弹出层；还没设过或已选自定义时点选项本身也打开它，保存或确定后才选中。
 * 文件夹的勾选保存在后台服务中，筛选条只按保存的结果算出生效范围
 */
export default function FilterBar({ filters, onChange, refresh, connected }: Props) {
  useLanguage()
  const [roots, setRoots] = useState<RootInfo[]>([])
  // 读取过文件夹列表；读到之前不禁用文件夹筛选
  const [loaded, setLoaded] = useState(false)
  const [folder, setFolder] = useState<FolderFilter>({ custom: false, entries: [] })
  const [editing, setEditing] = useState(false)
  const [picking, setPicking] = useState(false)
  const range = customLabel(filters.from, filters.to)

  const loadRoots = () => {
    invoke<RootInfo[]>('list_roots')
      .then((list) => {
        setRoots(list)
        setLoaded(true)
      })
      .catch((err) => console.warn('Could not read folder list', err))
    invoke<FolderFilter>('get_folder_filter')
      .then((f) => setFolder({ custom: f.custom, entries: f.entries }))
      .catch((err) => console.warn('Could not read folder filter', err))
  }

  useEffect(() => {
    if (isTauri && connected) loadRoots()
  }, [refresh, connected])

  // 命令行或 MCP 增删文件夹时刷新
  useCoreEvent((ev) => {
    if (ev.type === 'RootsChanged' && connected) loadRoots()
  })

  const active = folderScope(folder.entries)
  const custom = folder.custom && active.length > 0
  const scope = custom ? active : []
  const scopeKey = JSON.stringify(scope)
  useEffect(() => {
    if (JSON.stringify(filters.folders) !== scopeKey) onChange({ ...filters, folders: scope })
  }, [scopeKey, filters, onChange])

  // 文件夹列表读到之前没有根目录的名称，先不列出
  const names = active.flatMap((e) => {
    const root = roots.find((r) => r.id === e.rootId)
    if (!root) return []
    return [folderName(e.rel || root.path)]
  })
  const summary = names.length <= 2 ? names.join(t('common.separator')) : t('filter.folderCount', { count: names.length })

  const save = (next: FolderFilter) =>
    invoke('set_folder_filter', { custom: next.custom, entries: next.entries })
      .then(() => setFolder(next))
      .catch((err) => {
        console.warn('Could not save folder filter', err)
        showToast(errorMessage(err, t('filter.saveFailed')), 'error')
      })

  const empty = loaded && !roots.length

  return (
    <div role="group" aria-label={t('filter.title')} className="mt-2.5 flex flex-wrap items-center justify-center gap-2 px-1">
      <div className={SELECT_WIDTH}>
        <MultiSelect
          label={t('common.type')}
          values={filters.kinds}
          onChange={(kinds) => onChange({ ...filters, kinds })}
          options={KIND_OPTIONS.map((o) => ({ label: o.label, value: o.kind }))}
          allText={t('filter.allTypes')}
          unit={t('filter.types')}
          tip={t('filter.typesHint')}
        />
      </div>
      <div className={SELECT_WIDTH}>
        <Select<'all' | 'custom'>
          label={t('common.folders')}
          value={custom ? 'custom' : 'all'}
          onChange={(v) => {
            if (v === 'all') {
              if (folder.custom) save({ custom: false, entries: folder.entries })
              return
            }
            // 选项右侧的按钮键盘够不到：已选自定义时再选一次也打开弹窗
            if (!active.length || custom) setPicking(true)
            else save({ custom: true, entries: folder.entries })
          }}
          options={[
            { label: t('filter.allFolders'), value: 'all' },
            { label: t('common.custom'), value: 'custom', display: summary || t('common.custom'), action: { label: t('common.selectFolders'), icon: <FilterIcon className="h-3.5 w-3.5" />, onClick: () => setPicking(true) } },
          ]}
          disabled={empty}
          tip={empty ? t('filter.empty') : undefined}
        />
        {picking && (
          <FolderFilterDialog
            roots={roots}
            filter={folder}
            onSaved={(next) => {
              setFolder(next)
              setPicking(false)
            }}
            onClose={() => setPicking(false)}
          />
        )}
      </div>
      {/* 自定义范围比其他选项长，按内容定宽 */}
      <div className="relative w-max min-w-32 max-w-full">
        <Select<TimeRange>
          label={t('common.modified')}
          value={filters.time}
          // 选项右侧的按钮键盘够不到：已选自定义时再选一次也打开弹出层
          onChange={(time) => (time === 'custom' && (!range || filters.time === 'custom') ? setEditing(true) : onChange({ ...filters, time }))}
          options={TIME_OPTIONS.map((o) =>
            o.value === 'custom'
              ? { label: o.label, value: o.value, display: range || o.label, action: { label: t('filter.dates'), icon: <FilterIcon className="h-3.5 w-3.5" />, onClick: () => setEditing(true) } }
              : { label: o.label, value: o.value },
          )}
        />
        {editing && (
          <DateRangePopover
            from={filters.from}
            to={filters.to}
            onApply={(from, to) => {
              onChange({ ...filters, time: 'custom', from, to })
              setEditing(false)
            }}
            onClose={() => setEditing(false)}
          />
        )}
      </div>
    </div>
  )
}
