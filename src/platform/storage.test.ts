import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  changeMailActions,
  liveSnapshotIds,
  loadStoredMailActions,
  loadStoredSettings,
  loadStoredSnapshots,
  markSnapshotLive,
  onStoredMailActionsChanged,
  recallEditorWindow,
  rememberEditorWindow,
  removeSnapshots,
  storeSettings,
  storeSnapshot,
} from './storage'

function fakeArea() {
  const data = new Map<string, unknown>()
  return {
    get: async (key?: string) =>
      Object.fromEntries([...data].filter(([name]) => key === undefined || name === key)),
    set: async (values: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(values)) data.set(key, value)
    },
    remove: async (keys: string[]) => {
      for (const key of keys) data.delete(key)
    },
  }
}

beforeEach(() => {
  vi.stubGlobal('messenger', { storage: { local: fakeArea(), session: fakeArea() } })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const snapshot = (id: string) => ({ id, savedAt: 1, subject: '', html: '<p>x</p>', preview: 'x' })

describe('Speicher der Quick Actions', () => {
  const action = {
    id: 'a1',
    name: 'Archiv',
    color: '#1f6feb',
    accountId: 'account1',
    folderPath: '/Archiv',
  }

  it('bewahrt die Liste getrennt von den Einstellungen auf', async () => {
    await storeSettings({ font: 'Arial' })
    await changeMailActions(() => [action])

    expect(await loadStoredMailActions()).toEqual([action])
    expect(await loadStoredSettings()).toEqual({ font: 'Arial' })
  })

  it('verliert nichts, wenn zwei gleichzeitig ändern', async () => {
    await Promise.all([
      changeMailActions((actions) => [...actions, action]),
      changeMailActions((actions) => [...actions, { ...action, id: 'a2' }]),
    ])

    expect(await loadStoredMailActions()).toEqual([action, { ...action, id: 'a2' }])
  })

  it('schreibt nichts, wenn es nichts zu ändern gibt', async () => {
    const set = vi.spyOn(messenger.storage.local, 'set')

    await changeMailActions(() => null)

    expect(set).not.toHaveBeenCalled()
  })

  it('lässt die nächste Änderung zu, wenn eine misslingt', async () => {
    const failed = changeMailActions(() => {
      throw new Error('gestört')
    })
    const next = changeMailActions(() => [action])

    await expect(failed).rejects.toThrow('gestört')
    await next
    expect(await loadStoredMailActions()).toEqual([action])
  })

  it('meldet nur Änderungen der Liste', () => {
    const listeners: ((changes: object, area: string) => void)[] = []
    vi.stubGlobal('messenger', {
      storage: { onChanged: { addListener: (listener: () => void) => listeners.push(listener) } },
    })
    const onChange = vi.fn()
    onStoredMailActionsChanged(onChange)
    const change = (changes: object, area = 'local') => {
      for (const listener of listeners) listener(changes, area)
    }

    change({ settings: { newValue: {} } })
    change({ mailActions: { newValue: [] } }, 'session')
    expect(onChange).not.toHaveBeenCalled()

    change({ mailActions: { newValue: [action] } })
    expect(onChange).toHaveBeenCalledOnce()
  })
})

describe('Speicher', () => {
  it('trennt Einstellungen und Zwischenstände', async () => {
    await storeSettings({ font: 'Arial' })
    await storeSnapshot(snapshot('a'))
    await storeSnapshot(snapshot('b'))

    expect(await loadStoredSettings()).toEqual({ font: 'Arial' })
    expect(await loadStoredSnapshots()).toEqual([snapshot('a'), snapshot('b')])

    await removeSnapshots(['a'])
    expect(await loadStoredSnapshots()).toEqual([snapshot('b')])
    expect(await loadStoredSettings()).toEqual({ font: 'Arial' })
  })

  it('merkt sich das Editor-Fenster je Verfassen-Fenster', async () => {
    await rememberEditorWindow(1, 100)

    expect(await recallEditorWindow(1)).toBe(100)
    expect(await recallEditorWindow(2)).toBeNull()
  })

  it('kennt Zwischenstände, deren Fenster noch offen ist', async () => {
    await markSnapshotLive('a', 100)
    await markSnapshotLive('b', 101)
    await rememberEditorWindow(1, 100)

    expect(await liveSnapshotIds([100, 5])).toEqual(new Set(['a']))
  })
})
