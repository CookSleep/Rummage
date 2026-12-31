/** 标签与路径的列表框：更改数据目录的确认框与启动提示中使用 */
export default function PathBox({ rows }: { rows: [string, string][] }) {
  return (
    <div data-selectable-text className="space-y-1.5 rounded-xl bg-fill-subtle px-3 py-2.5 text-xs leading-relaxed">
      {rows.map(([label, path]) => (
        <div key={label} className="flex gap-3">
          <span className="shrink-0 text-fg-faint">{label}</span>
          <span className="min-w-0 break-all text-fg-secondary">{path}</span>
        </div>
      ))}
    </div>
  )
}
