import { describe, expect, it, vi } from 'vitest'
import { EditorRegistry } from './editor-registry'

function setup() {
  let nextWindowId = 100
  const open = new Set<number>()
  const stored = new Map<number, number>()
  const ops = {
    openEditor: vi.fn(async (_composeTabId: number, _clickedAt: number | null) => {
      open.add(nextWindowId)
      return nextWindowId++
    }),
    focusWindow: vi.fn(async (windowId: number) => open.has(windowId)),
    recall: async (composeTabId: number) => stored.get(composeTabId) ?? null,
    remember: async (composeTabId: number, windowId: number) => {
      stored.set(composeTabId, windowId)
    },
  }
  return { registry: new EditorRegistry(ops), ops, open, ...ops }
}

describe('EditorRegistry', () => {
  it('öffnet beim ersten Aufruf einen Editor für das Verfassen-Fenster', async () => {
    const { registry, openEditor } = setup()

    expect(await registry.openOrFocus(1)).toBe(100)
    expect(openEditor).toHaveBeenCalledWith(1, null)
  })

  it('gibt die Klickzeit an das neue Editor-Fenster weiter', async () => {
    const { registry, openEditor } = setup()

    await registry.openOrFocus(1, 1_765_000_000_000)

    expect(openEditor).toHaveBeenCalledWith(1, 1_765_000_000_000)
  })

  it('fokussiert beim erneuten Aufruf den offenen Editor statt einen zweiten zu öffnen', async () => {
    const { registry, openEditor, focusWindow } = setup()
    await registry.openOrFocus(1)

    expect(await registry.openOrFocus(1)).toBe(100)
    expect(openEditor).toHaveBeenCalledTimes(1)
    expect(focusWindow).toHaveBeenCalledWith(100)
  })

  it('findet den offenen Editor auch nach einem Neustart des Hintergrundskripts', async () => {
    const { registry, ops, openEditor } = setup()
    await registry.openOrFocus(1)

    expect(await new EditorRegistry(ops).openOrFocus(1)).toBe(100)
    expect(openEditor).toHaveBeenCalledTimes(1)
  })

  it('öffnet nur einen Editor, wenn zweimal schnell hintereinander geklickt wird', async () => {
    const { registry, openEditor } = setup()

    const [first, second] = await Promise.all([registry.openOrFocus(1), registry.openOrFocus(1)])

    expect(openEditor).toHaveBeenCalledTimes(1)
    expect(second).toBe(first)
  })

  it('öffnet je Verfassen-Fenster einen eigenen Editor', async () => {
    const { registry } = setup()

    const first = await registry.openOrFocus(1)

    expect(await registry.openOrFocus(2)).not.toBe(first)
  })

  it('öffnet nach dem Schliessen des Editors wieder einen neuen', async () => {
    const { registry, openEditor, open } = setup()
    open.delete(await registry.openOrFocus(1))

    expect(await registry.openOrFocus(1)).toBe(101)
    expect(openEditor).toHaveBeenCalledTimes(2)
  })

  it('versucht es beim nächsten Klick erneut, wenn das Öffnen fehlschlägt', async () => {
    const { registry, openEditor } = setup()
    openEditor.mockRejectedValueOnce(new Error('kaputt'))

    await expect(registry.openOrFocus(1)).rejects.toThrow('kaputt')
    await registry.openOrFocus(1)

    expect(openEditor).toHaveBeenCalledTimes(2)
  })
})
