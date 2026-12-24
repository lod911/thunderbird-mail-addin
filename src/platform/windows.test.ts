import { afterEach, describe, expect, it, vi } from 'vitest'
import { closeCurrentWindow } from './windows'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('closeCurrentWindow', () => {
  it('schliesst das Fenster, in dem die Seite läuft', async () => {
    const remove = vi.fn(async (_windowId: number) => undefined)
    const getCurrent = vi.fn(async () => ({ id: 42 }))
    vi.stubGlobal('messenger', { windows: { getCurrent, remove } })

    await closeCurrentWindow()

    expect(remove).toHaveBeenCalledWith(42)
  })
})
