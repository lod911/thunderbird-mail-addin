import { afterEach, describe, expect, it, vi } from 'vitest'
import { closeTab, hideAddressBar } from './settings-tab'

afterEach(() => vi.unstubAllGlobals())

describe('Der Tab «Einstellungen» schliesst sich', () => {
  const stub = (current: { id?: number } | undefined) => {
    const removed: number[] = []
    vi.stubGlobal('messenger', {
      tabs: {
        getCurrent: async () => current,
        remove: async (id: number) => void removed.push(id),
      },
    })
    return removed
  }

  it('den Tab, in dem die Seite steht', async () => {
    const removed = stub({ id: 9 })
    await closeTab()
    expect(removed).toEqual([9])
  })

  it('nichts, wenn die Seite in keinem Tab steht', async () => {
    const removed = stub(undefined)
    await closeTab()
    expect(removed).toEqual([])
  })
})

describe('Der Tab «Einstellungen» blendet die Adresszeile über sich aus', () => {
  it('über das Experiment für das Hauptfenster', async () => {
    const hide = vi.fn(async () => true)
    vi.stubGlobal('messenger', { mainWindow: { hideAddressBar: hide } })
    expect(await hideAddressBar()).toBe(true)
    expect(hide).toHaveBeenCalledTimes(1)
  })

  it('und kommt ohne das Experiment zurecht', async () => {
    vi.stubGlobal('messenger', {})
    expect(await hideAddressBar()).toBe(false)
  })
})
