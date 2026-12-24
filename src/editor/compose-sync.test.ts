import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ComposeSync } from './compose-sync'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function setup(write = vi.fn(async (_html: string) => undefined)) {
  return { write, sync: new ComposeSync(write, 'geladen') }
}

describe('Laufendes Übertragen ins versteckte Verfassen-Fenster', () => {
  it('schreibt die erste Änderung sofort, danach nach kurzer Pause nur den letzten Stand', async () => {
    const { write, sync } = setup()

    sync.changed('a')
    await vi.advanceTimersByTimeAsync(0)
    expect(write.mock.calls).toEqual([['a']])

    sync.changed('ab')
    await vi.advanceTimersByTimeAsync(600)
    sync.changed('abc')
    await vi.advanceTimersByTimeAsync(600)
    expect(write).toHaveBeenCalledOnce()
    expect(sync.isPending).toBe(true)

    await vi.advanceTimersByTimeAsync(600)
    expect(write.mock.calls).toEqual([['a'], ['abc']])
    expect(sync.isPending).toBe(false)

    await vi.advanceTimersByTimeAsync(20_000)
    sync.changed('abcd')
    await vi.advanceTimersByTimeAsync(0)
    expect(write).toHaveBeenLastCalledWith('abcd')
  })

  it('schreibt bei durchgehendem Tippen trotzdem regelmässig', async () => {
    const { write, sync } = setup()

    for (let i = 0; i < 25; i++) {
      sync.changed(`Text ${i}`)
      await vi.advanceTimersByTimeAsync(500)
    }

    // Die erste Änderung und nach 10 s nochmals
    expect(write).toHaveBeenCalledTimes(2)
  })

  it('schreibt auf Wunsch auch denselben Text nochmals', async () => {
    const { write, sync } = setup()

    sync.rewrite('geladen')
    await sync.flush()

    expect(write.mock.calls).toEqual([['geladen']])
  })

  it('schreibt den geladenen Text nur, wenn vorher etwas anderes dort stand', async () => {
    const { write, sync } = setup()
    sync.changed('geladen')
    await sync.flush()
    expect(write).not.toHaveBeenCalled()

    sync.changed('neu')
    await sync.flush()
    sync.changed('geladen')
    await sync.flush()
    expect(write.mock.calls).toEqual([['neu'], ['geladen']])
  })

  it('schreibt nacheinander, auch wenn eine Übertragung länger dauert', async () => {
    const finish: (() => void)[] = []
    const { write, sync } = setup(
      vi.fn(() => new Promise<undefined>((resolve) => finish.push(() => resolve(undefined)))),
    )
    sync.changed('eins')
    const first = sync.flush()
    sync.changed('zwei')
    const second = sync.flush()
    await vi.advanceTimersByTimeAsync(0)
    expect(write).toHaveBeenCalledOnce()

    finish[0]?.()
    await first
    await vi.advanceTimersByTimeAsync(0)
    expect(write).toHaveBeenLastCalledWith('zwei')
    finish[1]?.()
    await second
  })

  it('meldet einen Fehlschlag und versucht es beim nächsten Mal wieder', async () => {
    const write = vi.fn(async (_html: string) => undefined)
    write.mockRejectedValueOnce(new Error('zu'))
    const { sync } = setup(write)

    sync.changed('wichtig')
    await expect(sync.flush()).rejects.toThrow('zu')
    expect(sync.isPending).toBe(true)

    await sync.flush()
    expect(write).toHaveBeenCalledTimes(2)
    expect(sync.isPending).toBe(false)
  })

  it('schreibt während des Sendens nichts und holt es danach nach', async () => {
    const { write, sync } = setup()

    await sync.pause()
    sync.changed('beim Senden getippt')
    await vi.advanceTimersByTimeAsync(5000)
    expect(write).not.toHaveBeenCalled()

    sync.resume()
    await vi.advanceTimersByTimeAsync(5000)
    expect(write.mock.calls).toEqual([['beim Senden getippt']])
  })
})
