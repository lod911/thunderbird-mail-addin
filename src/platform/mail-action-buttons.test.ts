import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  loadMailActionRefusals,
  onMailActionClicked,
  onMailSelectionChanged,
  recheckMailActionButtons,
  setMailActionButtons,
} from './mail-action-buttons'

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

  it('meldet einen Klick mit Hauptfenster und Herkunft der Mails und gibt die Antwort zurück', async () => {
    const addListener = vi.fn()
    vi.stubGlobal('messenger', { mailActions: { onClicked: { addListener } } })
    const onClick = vi.fn(async () => ({ refusal: 'geht nicht' }))
    const sources = [{ accountId: 'account1', folderPath: '/Posteingang', isRemovable: true }]

    onMailActionClicked(onClick)
    const [listener] = addListener.mock.calls[0] ?? []

    expect(await listener('a1', 7, sources)).toEqual({ refusal: 'geht nicht' })
    expect(onClick).toHaveBeenCalledWith('a1', 7, sources)
  })

  it('gibt weiter, was neu markiert ist, und antwortet der Leiste mit den Gründen', async () => {
    const addListener = vi.fn()
    vi.stubGlobal('messenger', { mailActions: { onSelectionChanged: { addListener } } })
    const refusals = vi.fn(async () => ({ a1: 'geht nicht', a2: null }))
    const selection = { sources: [], isMoving: false }

    onMailSelectionChanged(refusals)
    const [listener] = addListener.mock.calls[0] ?? []

    expect(await listener(selection)).toEqual({ a1: 'geht nicht', a2: null })
    expect(refusals).toHaveBeenCalledWith(selection)
  })

  it('nennt für ein Hauptfenster je Quick Action den Grund oder «frei»', async () => {
    const getRefusals = vi.fn(async () => ({ a1: 'geht nicht', a2: null }))
    vi.stubGlobal('messenger', { mailActions: { getRefusals } })

    expect(await loadMailActionRefusals(7)).toEqual({ a1: 'geht nicht', a2: null })
    expect(getRefusals).toHaveBeenCalledWith(7)
  })

  it('bleibt ohne Experiment still', async () => {
    vi.stubGlobal('messenger', {})
    expect(await loadMailActionRefusals(7)).toEqual({})
    await expect(recheckMailActionButtons()).resolves.toBeUndefined()
    expect(() => onMailSelectionChanged(vi.fn())).not.toThrow()

    await expect(setMailActionButtons([action])).resolves.toBeUndefined()
    expect(() => onMailActionClicked(vi.fn())).not.toThrow()
  })
})
