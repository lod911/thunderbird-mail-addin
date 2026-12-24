import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DraftSnapshot } from '../core/content/snapshots'
import { SnapshotKeeper } from './snapshot-keeper'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

function setup() {
  const log: string[] = []
  const store = vi.fn(async (snapshot: DraftSnapshot) => {
    await Promise.resolve()
    log.push(`store ${snapshot.html}`)
  })
  const remove = vi.fn(async (ids: readonly string[]) => {
    log.push(`remove ${ids}`)
  })
  const keeper = new SnapshotKeeper({ id: 'a', subject: 'Offerte', store, remove })
  return { keeper, store, remove, log }
}

describe('SnapshotKeeper', () => {
  it('sichert höchstens einmal pro Sekunde, immer den neusten Stand', async () => {
    const { keeper, store } = setup()
    keeper.changed('<p>1</p>')
    await vi.advanceTimersByTimeAsync(600)
    keeper.changed('<p>12</p>')
    expect(store).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(400)

    expect(store).toHaveBeenCalledTimes(1)
    expect(store.mock.calls[0]?.[0]).toMatchObject({
      id: 'a',
      subject: 'Offerte',
      html: '<p>12</p>',
      preview: '12',
    })
  })

  it('löscht nach einem laufenden Sichern und sichert danach nichts mehr', async () => {
    const { keeper, log } = setup()
    keeper.changed('<p>1</p>')
    keeper.flush()
    await keeper.discard()
    keeper.changed('<p>2</p>')
    await vi.advanceTimersByTimeAsync(5000)

    expect(log).toEqual(['store <p>1</p>', 'remove a'])
  })

  it('verkraftet einen Fehler beim Speichern', async () => {
    const { keeper, store, remove } = setup()
    const onError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    store.mockRejectedValueOnce(new Error('voll'))
    keeper.changed('<p>1</p>')
    keeper.flush()
    await keeper.discard()

    expect(onError).toHaveBeenCalled()
    expect(remove).toHaveBeenCalledWith(['a'])
    onError.mockRestore()
  })
})
