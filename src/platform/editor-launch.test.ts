import { describe, expect, it } from 'vitest'
import { buildEditorLaunchQuery, parseEditorLaunchParams } from './editor-launch'

describe('Startparameter des Editors', () => {
  it('überstehen den Weg über die URL unverändert', () => {
    const query = buildEditorLaunchQuery({ composeTabId: 42, clickedAt: 1_765_000_000_123 })

    expect(parseEditorLaunchParams(query)).toEqual({
      composeTabId: 42,
      clickedAt: 1_765_000_000_123,
    })
  })

  it('sagen, ob der Editor selbst sendet, weil das Verfassen-Fenster versteckt ist', () => {
    const query = buildEditorLaunchQuery({ composeTabId: 42, clickedAt: null, isHidden: true })

    expect(parseEditorLaunchParams(query)).toEqual({
      composeTabId: 42,
      clickedAt: null,
      isHidden: true,
    })
  })

  it('liefern null ohne gültige Kennung des Verfassen-Fensters', () => {
    expect(parseEditorLaunchParams('')).toBeNull()
    expect(parseEditorLaunchParams('?composeTabId=abc&clickedAt=1')).toBeNull()
    expect(parseEditorLaunchParams('?composeTabId=-3&clickedAt=1')).toBeNull()
  })

  it('lassen die Klickzeit weg, wenn sie fehlt oder ungültig ist', () => {
    expect(parseEditorLaunchParams('?composeTabId=7')).toEqual({ composeTabId: 7, clickedAt: null })
    expect(parseEditorLaunchParams('?composeTabId=7&clickedAt=x')).toEqual({
      composeTabId: 7,
      clickedAt: null,
    })
  })
})
