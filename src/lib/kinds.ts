import { t } from '../i18n'
import type { ParamValues } from '../types'

// 支持内容索引的种类，顺序与重建提示一致。
export const CONTENT_KINDS = ['image', 'document', 'audio', 'video'] as const

export function isContentKind(kind: string): kind is typeof CONTENT_KINDS[number] {
  return CONTENT_KINDS.some((k) => k === kind)
}

/** 开启内容索引的类型，对应参数 `index_documents`、`index_images`、`index_audio`、`index_video` */
export interface Kinds {
  documents: boolean
  images: boolean
  audio: boolean
  video: boolean
}

/** 各类型对应的参数 */
export const KIND_PARAMS: Record<keyof Kinds, string> = {
  documents: 'index_documents',
  images: 'index_images',
  audio: 'index_audio',
  video: 'index_video',
}

/** 参数值换成类型开关；没有保存过的参数默认开启 */
export function kindsOf(values: ParamValues): Kinds {
  return {
    documents: values.index_documents !== false,
    images: values.index_images !== false,
    audio: values.index_audio !== false,
    video: values.index_video !== false,
  }
}

/** 图片、音频和视频要用多模态模型 */
export function needsMmproj(kinds: Kinds) {
  return kinds.images || kinds.audio || kinds.video
}

/**
 * 视频识别方式，对应参数 `video_preset` 的三个预设；相对耗时与代价同参数表的说明一致。
 * `windowS`、`frames` 为每段视频的秒数与帧数，与 rummage-core `pipeline::VIDEO_PRESETS` 一致，预估索引时间用
 */
export const VIDEO_PRESETS = [
  { value: 1, get title() { return t('folders.objects') }, get desc() { return t('folders.objectsHint') }, windowS: 2, frames: 2 },
  { value: 2, get title() { return t('folders.actions') }, get desc() { return t('folders.actionsHint') }, windowS: 4, frames: 4 },
  { value: 3, get title() { return t('folders.speech') }, get desc() { return t('folders.speechHint') }, windowS: 6, frames: 6 },
]
