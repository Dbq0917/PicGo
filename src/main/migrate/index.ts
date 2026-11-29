import type { DBStore } from '@picgo/store'
import { createHash } from 'node:crypto'
import path from 'path'
import fse from 'fs-extra'
import type { PicGo as PicGoCore } from 'picgo'
import { T } from '~/main/i18n'
import { SHORTKEY_COMMAND_UPLOAD } from 'apis/core/bus/constants'
// from v2.1.2
const updateShortKeyFromVersion212 = (picgo: PicGoCore) => {
  const shortKeyConfig = picgo.getConfig<IShortKeyConfigs | IOldShortKeyConfigs | undefined>('settings.shortKey')
  // #557 极端情况可能会出现配置不存在，需要重新写入
  if (shortKeyConfig === undefined) {
    const defaultShortKeyConfig = {
      enable: true,
      key: 'CommandOrControl+Shift+U',
      name: 'upload',
      label: T('QUICK_UPLOAD')
    }
    picgo.saveConfig({
      [`settings.shortKey[${SHORTKEY_COMMAND_UPLOAD}]`]: defaultShortKeyConfig
    })
    return true
  }
  if (typeof (shortKeyConfig as IOldShortKeyConfigs).upload === 'string') {
    const oldKey = (shortKeyConfig as IOldShortKeyConfigs).upload
    const nextConfig = Object.fromEntries(
      Object.entries(shortKeyConfig).filter(([key]) => key !== 'upload')
    ) as IShortKeyConfigs
    nextConfig[SHORTKEY_COMMAND_UPLOAD] = {
      enable: true,
      key: oldKey,
      name: 'upload',
      label: T('QUICK_UPLOAD')
    }
    picgo.saveConfig({
      'settings.shortKey': nextConfig
    })
    return true
  }
  return false
}

const ALBUM_MIGRATION_ID_PREFIX = 'migrate-2.3.0-'

type MigratedAlbumItem = ImgInfo & { id: string }

const prepareAlbumMigration = (album: ImgInfo[]): MigratedAlbumItem[] => {
  return album.map((item, index) => {
    if (typeof item.id === 'string' && item.id.trim() !== '') {
      return { ...item, id: item.id }
    }
    const fingerprint = `${index}:${JSON.stringify(item)}`
    const id = `${ALBUM_MIGRATION_ID_PREFIX}${createHash('sha256').update(fingerprint).digest('hex')}`
    return { ...item, id }
  })
}

const migrateAlbumFromVersion230 = async (albumDB: DBStore, picgo: PicGoCore) => {
  const originAlbum = picgo.getConfig<ImgInfo[] | undefined>('uploaded')
  // if hasMigrate, we don't need to migrate
  const hasMigrate = picgo.getConfig<boolean | undefined>('__migrateUploaded') === true
  if (hasMigrate) {
    return
  }
  const configPath = picgo.configPath
  const configBakPath = path.join(path.dirname(configPath), 'config.bak.json')
  // migrate gallery from config to gallery db
  if (originAlbum && Array.isArray(originAlbum) && originAlbum?.length > 0) {
    if (fse.existsSync(configBakPath)) {
      fse.copyFileSync(configPath, configBakPath)
    }
    const migratedAlbum = prepareAlbumMigration(originAlbum)
    const existingAlbum = await albumDB.get()
    const existingIds = new Set(
      existingAlbum.data
        .map(item => item.id)
        .filter((id): id is string => typeof id === 'string' && id !== '')
    )
    const pendingAlbum = migratedAlbum.filter(item => !existingIds.has(item.id))
    if (pendingAlbum.length > 0) {
      await albumDB.insertMany(pendingAlbum)
    }
    picgo.saveConfig({
      uploaded: [],
      __migrateUploaded: true
    })
  }
}

export {
  updateShortKeyFromVersion212,
  migrateAlbumFromVersion230
}
