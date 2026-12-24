import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  adoptCompose,
  closeHiddenCompose,
  discardHiddenCompose,
  isComposeHidden,
  isEditorSending,
  onCloseRequested,
  openVisible,
  setEditorOnly,
  showHiddenCompose,
} from './compose-visibility'

const session = new Map<string, unknown>()
const windowUpdate = vi.fn(async () => ({}))
const tabsRemove = vi.fn(async () => undefined)

function stubMessenger(experiment?: object) {
  vi.stubGlobal('messenger', {
    storage: {
      session: {
        get: async (key: string) => ({ [key]: session.get(key) }),
        set: async (entries: object) => {
          for (const [key, value] of Object.entries(entries)) session.set(key, value)
        },
        remove: async (key: string) => session.delete(key),
      },
    },
    tabs: { get: async (id: number) => ({ id, windowId: id + 100 }), remove: tabsRemove },
    windows: { update: windowUpdate },
    ...(experiment && { composeVisibility: experiment }),
  })
}

const fakeExperiment = ({ isHidden = true, isVisible = false } = {}) => ({
  setEditorOnly: vi.fn(async () => undefined),
  showNext: vi.fn(async () => undefined),
  cancelShowNext: vi.fn(async () => undefined),
  isHidden: vi.fn(async () => isHidden),
  isVisible: vi.fn(async () => isVisible),
  show: vi.fn(async () => undefined),
  closeAsking: vi.fn(async () => true),
  discard: vi.fn(async () => undefined),
})

beforeEach(() => {
  session.clear()
  windowUpdate.mockClear()
})
afterEach(() => vi.unstubAllGlobals())

describe('Verstecktes Verfassen-Fenster', () => {
  it('übernimmt ein Fenster, das beim Öffnen versteckt wurde', async () => {
    stubMessenger(fakeExperiment())

    expect(await adoptCompose(7, true)).toBe(true)

    expect(await isComposeHidden(7)).toBe(true)
    expect(windowUpdate).not.toHaveBeenCalled()
  })

  it('lässt ein bewusst sichtbares Fenster in Ruhe, etwa zu einer Nur-Text-Mail', async () => {
    stubMessenger(fakeExperiment({ isHidden: false, isVisible: true }))

    expect(await adoptCompose(7, true)).toBe(false)

    expect(await isComposeHidden(7)).toBe(false)
    expect(windowUpdate).not.toHaveBeenCalled()
  })

  it('lässt ohne Experiment bei «Editor und Verfassen-Fenster» alles, wie es ist', async () => {
    stubMessenger()

    expect(await adoptCompose(7, false)).toBe(false)
    expect(windowUpdate).not.toHaveBeenCalled()
  })

  it('zeigt das Fenster nur einmal und nur, wenn es versteckt war', async () => {
    const experiment = fakeExperiment()
    stubMessenger(experiment)
    await showHiddenCompose(7)
    expect(experiment.show).not.toHaveBeenCalled()

    await adoptCompose(7, true)
    await showHiddenCompose(7)
    await showHiddenCompose(7)

    expect(experiment.show).toHaveBeenCalledOnce()
    expect(await isComposeHidden(7)).toBe(false)
  })

  it.each([
    ['ohne Experiment', undefined],
    ['wenn das Verstecken nicht wirkt', fakeExperiment({ isVisible: true })],
    [
      'wenn das Experiment versagt',
      {
        isHidden: () => Promise.reject(new Error('kaputt')),
        isVisible: () => Promise.reject(new Error('kaputt')),
      },
    ],
  ])('minimiert %s', async (_, experiment) => {
    stubMessenger(experiment)

    expect(await adoptCompose(7, true)).toBe(true)

    expect(windowUpdate).toHaveBeenLastCalledWith(107, { state: 'minimized' })
  })

  it('holt ein minimiertes Fenster wieder hervor', async () => {
    stubMessenger()
    await adoptCompose(7, true)

    await showHiddenCompose(7)

    expect(windowUpdate).toHaveBeenLastCalledWith(107, { state: 'normal', focused: true })
  })

  it('meldet dem Experiment die Arbeitsweise; ohne Experiment geschieht nichts', async () => {
    const experiment = fakeExperiment()
    stubMessenger(experiment)
    await setEditorOnly(true)
    expect(experiment.setEditorOnly).toHaveBeenCalledExactlyOnceWith(true)

    stubMessenger()
    await expect(setEditorOnly(true)).resolves.toBeUndefined()
  })

  it('kündigt ein bewusst sichtbares Fenster an, bevor es aufgeht', async () => {
    const experiment = fakeExperiment()
    stubMessenger(experiment)
    const open = vi.fn(async () => 7)

    await openVisible(open)

    expect(experiment.showNext.mock.invocationCallOrder[0]).toBeLessThan(
      open.mock.invocationCallOrder[0] ?? 0,
    )
    expect(experiment.cancelShowNext).not.toHaveBeenCalled()

    await expect(openVisible(() => Promise.reject(new Error('zu')))).rejects.toThrow('zu')
    expect(experiment.cancelShowNext).toHaveBeenCalledOnce()
  })

  it('minimiert ein bewusst sichtbares Fenster auch ohne Experiment nicht', async () => {
    stubMessenger()
    let isAdopted = true

    await openVisible(async () => {
      isAdopted = await adoptCompose(7, true)
    })

    expect(isAdopted).toBe(false)
    expect(await adoptCompose(8, true)).toBe(true)
  })

  it('erkennt, ob der Editor sendet', async () => {
    const experiment = fakeExperiment()
    stubMessenger(experiment)
    expect(await isEditorSending(7)).toBe(false)

    await adoptCompose(7, true)
    expect(await isEditorSending(7)).toBe(true)

    // Nach einem Absturz des Add-ins holt das Experiment das Fenster selbst hervor
    experiment.isVisible.mockResolvedValue(true)
    expect(await isEditorSending(7)).toBe(false)
  })
})

describe('Schliessen ohne zu senden', () => {
  it('überlässt die Frage nach dem Entwurf Thunderbird', async () => {
    const experiment = fakeExperiment()
    stubMessenger(experiment)
    await closeHiddenCompose(7)
    expect(experiment.closeAsking).not.toHaveBeenCalled()

    await adoptCompose(7, true)
    await closeHiddenCompose(7)

    expect(experiment.closeAsking).toHaveBeenCalledExactlyOnceWith(7)
    expect(experiment.show).not.toHaveBeenCalled()
    expect(await isComposeHidden(7)).toBe(false)
  })

  it('holt ein minimiertes Fenster hervor, statt zu fragen', async () => {
    stubMessenger()
    await adoptCompose(7, true)

    await closeHiddenCompose(7)

    expect(windowUpdate).toHaveBeenLastCalledWith(107, { state: 'normal', focused: true })
  })

  it('meldet dem Editor das Schliessen; ohne Experiment bleibt es beim Üblichen', () => {
    const addListener = vi.fn()
    const listener = vi.fn()
    stubMessenger({ ...fakeExperiment(), onCloseRequested: { addListener } })
    onCloseRequested(7, listener)
    expect(addListener).toHaveBeenCalledExactlyOnceWith(listener, 7)

    stubMessenger()
    expect(() => onCloseRequested(7, listener)).not.toThrow()
  })

  it('verwirft auch ohne Experiment', async () => {
    const experiment = fakeExperiment()
    stubMessenger(experiment)
    await discardHiddenCompose(7)
    expect(experiment.discard).toHaveBeenCalledWith(7)
    expect(tabsRemove).not.toHaveBeenCalled()

    stubMessenger()
    await discardHiddenCompose(7)
    expect(tabsRemove).toHaveBeenCalledWith(7)
  })
})
