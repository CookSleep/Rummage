// 多处共用的布局与文字样式。颜色、按钮、卡片、输入框等外观见 src/index.css 的公共组件样式（.btn-*、.card 等）

/** 分区标题 */
export const SECTION_TITLE = 'text-sm font-bold text-fg'

/** 设置项名称 */
export const ROW_LABEL = 'text-sm text-fg-secondary'

/** 设置项下方的说明 */
export const ROW_DESC = 'text-xs text-fg-muted'

/** 错误提示 */
export const ERROR_TEXT = 'text-xs text-tone-red'

/** 标题行右侧的小按钮（全部恢复默认、重新检测） */
export const HEADER_BUTTON = 'btn-secondary btn-sm inline-flex flex-shrink-0 items-center gap-1 rounded-xl'

/** 分段选择的外框：一行放不下时横向滑动，不换行 */
export const SEGMENTS = 'inline-flex max-w-full overflow-x-auto rounded-xl bg-fill p-1 [scrollbar-width:none]'

/** 分段选择中的一项 */
export function segmentClass(active: boolean) {
  return `shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs transition duration-200 ${active ? 'bg-white text-fg shadow-sm dark:bg-white/[0.12]' : 'text-fg-muted hover:text-fg-body'}`
}

/** 卡片中的一行；手机宽度下可换行，配合 `ROW_ACTIONS` 把右侧的按钮移到文字下方 */
export const CARD_ROW = 'flex min-h-[56px] w-full items-center gap-3 px-4 py-2.5 max-sm:flex-wrap max-sm:gap-y-2'

/** 卡片行右侧的按钮组（间距由使用处给出）：手机宽度下单独占一行，靠右 */
export const ROW_ACTIONS = 'flex flex-shrink-0 items-center max-sm:basis-full max-sm:justify-end'

/** 按钮组可能另起一行的卡片行的行首图标：手机宽度下靠上，不随折行的文字居中 */
export const ROW_ICON_TILE = 'max-sm:self-start'

/** 卡片行中的长文字（路径、文件名）：宽屏时截断成一行，手机宽度下换行显示完整 */
export const ROW_LONG_TEXT = 'truncate max-sm:whitespace-normal max-sm:[overflow-wrap:anywhere]'

/**
 * 可点的行的悬停底色。只过渡底色：行由第一行变为后续行（如文件夹列表加载完成）时会加上分隔线，
 * 过渡边框颜色会让分隔线从默认的浅色渐变过来，闪一下白线
 */
export const CARD_ROW_HOVER = 'text-left outline-none transition-[background-color] hover:bg-fill-subtle focus-visible:bg-fill-subtle disabled:cursor-not-allowed disabled:opacity-50'
