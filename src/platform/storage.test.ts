import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  liveSnapshotIds,
  loadStoredSettings,
  loadStoredSnapshots,
  markSnapshotLive,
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
