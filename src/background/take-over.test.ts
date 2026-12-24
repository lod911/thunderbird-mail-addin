import { describe, expect, it, vi } from 'vitest'
import { type TakeOverOps, takeOverCompose } from './take-over'

function setup(overrides: Partial<TakeOverOps> = {}) {
  const ops = {
    adopt: vi.fn(async () => true),
    loadBody: vi.fn(async () => ({ isPlainText: false })),
    openEditor: vi.fn(async () => undefined),
    show: vi.fn(async () => undefined),
    ...overrides,
  }
  return { ops, takeOver: () => takeOverCompose(7, ops) }
}

describe('takeOverCompose', () => {
  it('öffnet zu einem versteckten Verfassen-Fenster den Editor', async () => {
    const { ops, takeOver } = setup()

    expect(await takeOver()).toBe(true)

    expect(ops.openEditor).toHaveBeenCalledExactlyOnceWith(7)
    expect(ops.show).not.toHaveBeenCalled()
  })

  it('rührt ein sichtbares Verfassen-Fenster nicht an', async () => {
    const { ops, takeOver } = setup({ adopt: async () => false })

    expect(await takeOver()).toBe(false)

    expect(ops.openEditor).not.toHaveBeenCalled()
    expect(ops.show).not.toHaveBeenCalled()
  })

  it('zeigt eine Nur-Text-Mail, denn der Editor kann sie nicht bearbeiten', async () => {
    const { ops, takeOver } = setup({ loadBody: async () => ({ isPlainText: true }) })

    expect(await takeOver()).toBe(true)

    expect(ops.show).toHaveBeenCalledExactlyOnceWith(7)
    expect(ops.openEditor).not.toHaveBeenCalled()
  })

  it.each(['loadBody', 'openEditor'] as const)(
    'lässt die Mail nicht versteckt, wenn «%s» scheitert',
    async (step) => {
      const { ops, takeOver } = setup({ [step]: () => Promise.reject(new Error('kaputt')) })

      await expect(takeOver()).rejects.toThrow('kaputt')

      expect(ops.show).toHaveBeenCalledExactlyOnceWith(7)
    },
  )
})
