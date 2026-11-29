import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DBStore } from '@picgo/store'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'

vi.mock('~/main/i18n', () => ({
  T: (key: string) => key
}))

import { migrateAlbumFromVersion230 } from '../../main/migrate'

type ConfigValues = Record<string, unknown>

type PicGoTestDouble = {
  configPath: string
  getConfig: <T>(key?: string) => T | undefined
  saveConfig: (data: ConfigValues) => void
}

describe('album migration from v2.3.0', () => {
  let tempDir: string
  let albumDB: DBStore
  let configValues: ConfigValues
  let saveConfigMock: Mock<(data: ConfigValues) => void>
  let picgo: PicGoTestDouble

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(tmpdir(), 'picgo-album-migration-'))
    albumDB = new DBStore(path.join(tempDir, 'picgo.db'), 'gallery')
    configValues = {}
    saveConfigMock = vi.fn<(data: ConfigValues) => void>((data) => {
      Object.assign(configValues, data)
    })
    picgo = {
      configPath: path.join(tempDir, 'config.json'),
      getConfig: <T>(key = '') => configValues[key] as T | undefined,
      saveConfig: saveConfigMock
    }
  })

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('does not duplicate a batch when config commit is interrupted and migration runs again', async () => {
    const legacyAlbum: ImgInfo[] = [
      {
        imgUrl: 'https://example.com/first.png',
        fileName: 'first.png',
        type: 'github',
        createdAt: 1
      },
      {
        imgUrl: 'https://example.com/second.png',
        fileName: 'second.png',
        type: 'smms',
        createdAt: 2
      }
    ]
    configValues.uploaded = legacyAlbum

    const insertManySpy = vi.spyOn(albumDB, 'insertMany')
    const saveError = new Error('config save interrupted')
    saveConfigMock.mockImplementationOnce(() => {
      throw saveError
    })

    await expect(migrateAlbumFromVersion230(albumDB, picgo as unknown as Parameters<typeof migrateAlbumFromVersion230>[1]))
      .rejects.toThrow(saveError)

    const afterInterruptedRun = await albumDB.get()
    const firstRunIds = afterInterruptedRun.data
      .map(item => item.id)
      .filter((id): id is string => typeof id === 'string')
      .sort()
    expect(afterInterruptedRun.total).toBe(legacyAlbum.length)
    expect(configValues.uploaded).toEqual(legacyAlbum)
    expect(configValues.__migrateUploaded).toBeUndefined()
    expect(insertManySpy).toHaveBeenCalledTimes(1)
    expect(saveConfigMock).toHaveBeenCalledTimes(1)
    expect(insertManySpy.mock.invocationCallOrder[0])
      .toBeLessThan(saveConfigMock.mock.invocationCallOrder[0])

    await migrateAlbumFromVersion230(albumDB, picgo as unknown as Parameters<typeof migrateAlbumFromVersion230>[1])

    const afterRetry = await albumDB.get()
    expect(afterRetry.total).toBe(legacyAlbum.length)
    expect(
      afterRetry.data
        .map(item => item.id)
        .filter((id): id is string => typeof id === 'string')
        .sort()
    ).toEqual(firstRunIds)
    expect(afterRetry.data.map(item => item.imgUrl).sort()).toEqual(
      legacyAlbum.map(item => item.imgUrl).sort()
    )
    expect(insertManySpy).toHaveBeenCalledTimes(1)
    expect(configValues.uploaded).toEqual([])
    expect(configValues.__migrateUploaded).toBe(true)
  })
})
