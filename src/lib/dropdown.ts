// 下拉面板分两层：圆角外壳只负责裁切，滚动交给内层，滚动条才不会伸出圆角；
// 最大高度设在外壳上，含边框在内
export const DROPDOWN_PANEL_CLASS = 'popover-panel flex flex-col overflow-hidden rounded-xl'
// 内层按外壳的内圆角（12px 减 1px 边框）裁切
export const DROPDOWN_SCROLL_CLASS = 'min-h-0 overflow-y-auto rounded-[11px]'
/** 菜单中的一项（Select、MultiSelect、暂停菜单） */
export const DROPDOWN_OPTION_CLASS = 'flex min-h-9 items-center justify-between gap-2 px-3 py-2 text-xs transition-colors'
/** 当前选中的一项 */
export const DROPDOWN_SELECTED_CLASS = 'bg-fill-hover font-medium text-tone-blue'
