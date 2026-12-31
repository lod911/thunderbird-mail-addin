import { afterEach, describe, expect, it, vi } from 'vitest'
import { findTargetFolder } from './mail-action-target'

afterEach(() => {
  vi.unstubAllGlobals()
})

const action = { accountId: 'account1', folderPath: '/Archiv' }

function stubFolders(found: object[], capabilities: object = {}) {
  const query = vi.fn(async (_query: object) => found)
  const getFolderCapabilities = vi.fn(async (_id: string) => capabilities)
  vi.stubGlobal('messenger', { folders: { query, getFolderCapabilities } })
  return { query, getFolderCapabilities }
}

describe('findTargetFolder', () => {
  it('sucht den Zielordner im Konto der Quick Action', async () => {
    const folders = stubFolders([{ id: 'account1://Archiv' }], { canAddMessages: true })

    expect(await findTargetFolder(action)).toEqual({ canAddMessages: true })
    expect(folders.query).toHaveBeenCalledWith({ accountId: 'account1', path: '/Archiv' })
    expect(folders.getFolderCapabilities).toHaveBeenCalledWith('account1://Archiv')
  })

  it('findet nichts, wenn es den Ordner nicht mehr gibt', async () => {
    stubFolders([])

    expect(await findTargetFolder(action)).toBeNull()
  })

  it('hält einen Ordner ohne Angabe für schreibgeschützt', async () => {
    stubFolders([{ id: 'account1://Archiv' }])

    expect(await findTargetFolder(action)).toEqual({ canAddMessages: false })
  })
})
