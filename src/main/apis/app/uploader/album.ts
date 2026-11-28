import { AlbumDB } from '~/main/apis/core/datastore'
import { showNotification } from '~/main/utils/common'
import { T } from '~/main/i18n'
import logger from '@core/picgo/logger'

/**
 * Register successfully uploaded images into the album DB, one item at a time.
 *
 * Uploading to the picBed and registering in the album are separate steps: a
 * registration failure (disk full, locked DB, ...) must not fail the whole
 * upload or abort the remaining batch. Failures are logged and surfaced via a
 * notification so the album never silently misses entries; the affected
 * images can be re-registered later without re-uploading them.
 */
export const registerUploadedImagesToAlbum = async (imgs: ImgInfo[]): Promise<void> => {
  const failedItems: ImgInfo[] = []
  for (const img of imgs) {
    try {
      await AlbumDB.getInstance().insert(img)
    } catch (e: unknown) {
      logger.error('[registerUploadedImagesToAlbum] insert failed for', img.fileName ?? img.imgUrl ?? 'unknown', e)
      failedItems.push(img)
    }
  }
  if (failedItems.length > 0) {
    const files = failedItems
      .map(item => item.fileName || item.imgUrl || '')
      .filter(name => name !== '')
      .join(', ')
    showNotification({
      title: T('ALBUM_REGISTER_FAILED'),
      body: T('ALBUM_REGISTER_FAILED_TIPS', { files })
    })
  }
}
