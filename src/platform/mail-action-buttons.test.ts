import { afterEach, describe, expect, it, vi } from 'vitest'
import { onMailActionClicked, setMailActionButtons } from './mail-action-buttons'

afterEach(() => {
  vi.unstubAllGlobals()
})

const action = {
  id: 'a1',
  name: 'Archiv',
  color: '#1f6feb',
  accountId: 'account1',
  folderPath: '/Archiv',
}

function stubButtons() {
  const setButtons = vi.fn(async () => undefined)
  vi.stubGlobal('messenger', { mailActions: { setButtons } })
  return setButtons
}

describe('Knöpfe der Quick Actions', () => {
  it('gibt der Leiste nur, was sie für den Knopf braucht', async () => {
    const setButtons = stubButtons()

    await setMailActionButtons([action])

    expect(setButtons).toHaveBeenCalledWith([{ id: 'a1', name: 'Archiv', color: '#1f6feb' }])
  })

  it('nimmt mit der letzten Quick Action auch den letzten Knopf weg', async () => {
    const setButtons = stubButtons()

    await setMailActionButtons([])

    expect(setButtons).toHaveBeenCalledWith([])
  })

  it('lässt die Knöpfe in Ruhe, solange nichts gespeichert ist', async () => {
    const setButtons = stubButtons()

    await setMailActionButtons(undefined)

    expect(setButtons).not.toHaveBeenCalled()
  })

  it.each([null, 'kaputt', { 0: action }])(
    'lässt die Knöpfe in Ruhe und meldet einen Fehler, wenn %j gespeichert ist',
    async (stored) => {
      const setButtons = stubButtons()

      await expect(setMailActionButtons(stored)).rejects.toThrow('keine Liste')

      expect(setButtons).not.toHaveBeenCalled()
    },
  )

  it('meldet einen Klick mit Kennung und Hauptfenster', () => {
    const listeners: ((id: string, windowId: number) => void)[] = []
    const addListener = (listener: () => void) => listeners.push(listener)
    vi.stubGlobal('messenger', { mailActions: { onClicked: { addListener } } })
    const onClick = vi.fn()

    onMailActionClicked(onClick)
    for (const listener of listeners) listener('a1', 7)

    expect(onClick).toHaveBeenCalledWith('a1', 7)
  })

  it('bleibt ohne Experiment still', async () => {
    vi.stubGlobal('messenger', {})

    await expect(setMailActionButtons([action])).resolves.toBeUndefined()
    expect(() => onMailActionClicked(vi.fn())).not.toThrow()
  })
})
