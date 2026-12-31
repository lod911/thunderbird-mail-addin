import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadTrashPaths, onAccountDeleted, onFolderChanged } from './folder-events'

afterEach(() => {
  vi.unstubAllGlobals()
})

const event = () => {
  const listeners: ((...args: unknown[]) => unknown)[] = []
  return {
    addListener: (listener: (...args: unknown[]) => unknown) => listeners.push(listener),
    emit: (...args: unknown[]) => listeners.map((listener) => listener(...args)),
  }
}

function stubFolders(found: object[] = []) {
  const folders = { onRenamed: event(), onMoved: event(), query: vi.fn(async () => found) }
  vi.stubGlobal('messenger', { folders })
  return folders
}

const OLD = { id: 'account1://Alt', accountId: 'account1', path: '/Alt', name: 'Alt' }
const NEW = { id: 'account2://Neu', accountId: 'account2', path: '/Neu', name: 'Neu' }

describe('Ordner-Ereignisse', () => {
  it.each(['onRenamed', 'onMoved'] as const)('meldet alten und neuen Ort bei %s', (name) => {
    const folders = stubFolders()
    const listener = vi.fn(async () => undefined)
    onFolderChanged(listener)

    folders[name].emit(OLD, NEW)

    expect(listener).toHaveBeenCalledExactlyOnceWith(
      { accountId: 'account1', folderPath: '/Alt' },
      { accountId: 'account2', folderPath: '/Neu' },
    )
  })

  it('übergeht Ordner ohne Konto, etwa die gemeinsamen Ordner', () => {
    const folders = stubFolders()
    const listener = vi.fn(async () => undefined)
    onFolderChanged(listener)

    folders.onRenamed.emit({ ...OLD, accountId: undefined }, NEW)

    expect(listener).not.toHaveBeenCalled()
  })

  it('meldet ein gelöschtes Konto', () => {
    const accounts = { onDeleted: event() }
    vi.stubGlobal('messenger', { accounts })
    const listener = vi.fn(async () => undefined)
    onAccountDeleted(listener)

    accounts.onDeleted.emit('account1')

    expect(listener).toHaveBeenCalledOnce()
  })

  it('nennt die Papierkörbe eines Kontos', async () => {
    const folders = stubFolders([{ path: '/INBOX/Trash' }])

    expect(await loadTrashPaths('account1')).toEqual(['/INBOX/Trash'])
    expect(folders.query).toHaveBeenCalledWith({ accountId: 'account1', specialUse: ['trash'] })
  })
})
