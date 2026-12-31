import { invoke } from '@tauri-apps/api/core'
import { t } from '../i18n'
import { copyText } from './clipboard'
import { errorMessage } from './errors'
import { showToast } from '../components/Toast'

/** 在文件管理器中打开文件所在的文件夹；打不开（如 Android 上没有能接收的文件管理器）时改为复制路径 */
export async function revealFile(fileId: number, path: string) {
  try {
    await invoke('reveal_file', { fileId })
  } catch (err) {
    console.warn('Could not open containing folder', err)
    const msg = errorMessage(err, t('index.revealFailed'))
    try {
      await copyText(path)
      showToast(t('index.copied', { message: msg.replace(/[。.]$/, '') }), 'info')
    } catch (copyErr) {
      console.warn('Could not copy path', copyErr)
      showToast(msg, 'error')
    }
  }
}
