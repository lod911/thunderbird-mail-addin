import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyWorkMode } from './work-mode'

function stubMessenger({ hasExperiment = true } = {}) {
  const setEditorOnly = vi.fn(async () => undefined)
  const setOriginalButtonsHidden = vi.fn(async () => undefined)
  const update = vi.fn(async () => undefined)
  vi.stubGlobal('messenger', {
    menus: { update },
    ...(hasExperiment && {
      composeVisibility: { setEditorOnly },
      mainWindow: { setOriginalButtonsHidden },
    }),
  })
  return { setEditorOnly, setOriginalButtonsHidden, update }
}

afterEach(() => vi.unstubAllGlobals())

describe('Arbeitsweise anwenden', () => {
  it('blendet die Originalknöpfe bei «Nur Editor» nur auf Wunsch aus', async () => {
    const api = stubMessenger()

    await applyWorkMode({ workMode: 'editorOnly', hideOriginalButtons: false })
    expect(api.setEditorOnly).toHaveBeenLastCalledWith(true)
    expect(api.setOriginalButtonsHidden).toHaveBeenLastCalledWith(false)
    expect(api.update).toHaveBeenLastCalledWith('thunderbird', { visible: true })

    await applyWorkMode({ workMode: 'editorOnly', hideOriginalButtons: true })
    expect(api.setOriginalButtonsHidden).toHaveBeenLastCalledWith(true)
  })

  it('lässt sie bei «Editor und Verfassen-Fenster» immer stehen', async () => {
    const api = stubMessenger()

    await applyWorkMode({ workMode: 'sideBySide', hideOriginalButtons: true })

    expect(api.setEditorOnly).toHaveBeenLastCalledWith(false)
    expect(api.setOriginalButtonsHidden).toHaveBeenLastCalledWith(false)
    expect(api.update).toHaveBeenLastCalledWith('thunderbird', { visible: false })
  })

  it('geht auch ohne Experiment', async () => {
    stubMessenger({ hasExperiment: false })
    await expect(
      applyWorkMode({ workMode: 'editorOnly', hideOriginalButtons: true }),
    ).resolves.toBeUndefined()
  })
})
