import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MailAction } from '../core/mail-actions/mail-actions'
import { MailActionFollower } from './mail-action-follower'

const place = (folderPath: string, accountId = 'account1') => ({ accountId, folderPath })
const action = (id: string, folderPath: string): MailAction => ({
  id,
  name: id,
  color: '#1f6feb',
  ...place(folderPath),
})

/** Speicher, der sich Zeit lässt, wie der echte */
function setUp(actions: MailAction[]) {
  const storage = { actions, writes: 0, failNext: false, delayNext: 1 }
  const trash = { delayNext: 1 }
  const pause = (of: { delayNext: number }) => {
    const delay = of.delayNext
    of.delayNext = 1
    return new Promise<void>((resolve) => {
      if (Number.isFinite(delay)) setTimeout(resolve, delay)
    })
  }
  const follower = new MailActionFollower({
    async changeActions(change) {
      await pause(storage)
      if (storage.failNext) {
        storage.failNext = false
        throw new Error('Speicher gestört')
      }
      const changed = change(storage.actions)
      if (!changed) return
      storage.actions = changed
      storage.writes++
    },
    async loadTrashPaths(accountId) {
      await pause(trash)
      return accountId === 'account1' ? ['/Trash'] : []
    },
  })
  const paths = () => storage.actions.map(({ folderPath }) => folderPath)
  return { storage, trash, follower, paths }
}

describe('Quick Actions den Ordnern nachführen', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('verliert nichts, wenn mehrere Ordner kurz nacheinander umbenannt werden', async () => {
    const { follower, paths } = setUp([action('a', '/A'), action('b', '/B')])

    await Promise.all([
      follower.folderChanged(place('/A'), place('/A1')),
      follower.folderChanged(place('/B'), place('/B1')),
      follower.folderChanged(place('/A1'), place('/A2')),
    ])

    expect(paths()).toEqual(['/A2', '/B1'])
  })

  it('schreibt nichts, wenn keine Quick Action betroffen ist', async () => {
    const { follower, storage } = setUp([action('a', '/A')])

    await follower.folderChanged(place('/B'), place('/C'))

    expect(storage.writes).toBe(0)
  })

  it('behält den Pfad, wenn der Ordner in den Papierkorb kommt und wieder zurück', async () => {
    const { follower, paths } = setUp([action('a', '/A')])

    await follower.folderChanged(place('/A'), place('/Trash/A'))
    expect(paths()).toEqual(['/A'])

    await follower.folderChanged(place('/Trash/A'), place('/A'))
    expect(paths()).toEqual(['/A'])
  })

  it('meldet einen Fehler und führt die nächste Änderung trotzdem nach', async () => {
    const { follower, storage, paths } = setUp([action('a', '/A')])
    storage.failNext = true

    const failed = follower.folderChanged(place('/X'), place('/Y'))
    const next = follower.folderChanged(place('/A'), place('/B'))

    await expect(failed).rejects.toThrow('Speicher gestört')
    await next
    expect(paths()).toEqual(['/B'])
  })

  it('ist erst fertig, wenn alle gemeldeten Änderungen gespeichert sind', async () => {
    const { follower, paths } = setUp([action('a', '/A')])
    await follower.settled()

    void follower.folderChanged(place('/A'), place('/tmp'))
    void follower.folderChanged(place('/B'), place('/A'))
    await follower.settled()

    expect(paths()).toEqual(['/tmp'])
  })

  it('traut den Zielordnern, solange jede Änderung gelingt', async () => {
    const { follower } = setUp([action('a', '/A')])

    await follower.folderChanged(place('/A'), place('/B'))

    expect(follower.areTargetsCurrent()).toBe(true)
  })

  it('traut den Zielordnern nicht mehr, sobald eine Änderung misslang', async () => {
    const { follower, storage } = setUp([action('a', '/A')])
    storage.failNext = true

    follower.folderChanged(place('/A'), place('/tmp')).catch(() => undefined)
    const last = follower.folderChanged(place('/B'), place('/A'))

    await follower.settled()
    expect(follower.areTargetsCurrent()).toBe(false)
    await last
    await follower.settled()
    expect(follower.areTargetsCurrent()).toBe(false)
  })

  it('traut den Zielordnern nicht mehr, wenn die Papierkorb-Abfrage hängt', async () => {
    vi.useFakeTimers()
    const { follower, paths, trash } = setUp([action('a', '/A'), action('b', '/B')])
    trash.delayNext = Number.POSITIVE_INFINITY

    follower.folderChanged(place('/A'), place('/tmp')).catch(() => undefined)
    const next = follower.folderChanged(place('/B'), place('/A'))
    const settled = follower.settled()
    await vi.advanceTimersByTimeAsync(10_000)

    await Promise.all([settled, next])
    expect(paths()).toEqual(['/A', '/A'])
    expect(follower.areTargetsCurrent()).toBe(false)
  })

  it('schreibt Aufgegebenes nicht mehr, wenn die Papierkorb-Abfrage verspätet antwortet', async () => {
    vi.useFakeTimers()
    const { follower, paths, trash } = setUp([action('a', '/A'), action('b', '/B')])
    trash.delayNext = 6000

    follower.folderChanged(place('/A'), place('/tmp')).catch(() => undefined)
    follower.folderChanged(place('/B'), place('/A')).catch(() => undefined)
    await vi.advanceTimersByTimeAsync(10_000)

    expect(paths()).toEqual(['/A', '/A'])
    expect(follower.areTargetsCurrent()).toBe(false)
  })

  it('schreibt Aufgegebenes nicht mehr, wenn der Speicher erst danach frei wird', async () => {
    vi.useFakeTimers()
    const { follower, paths, storage } = setUp([action('a', '/A')])
    storage.delayNext = 6000

    const change = expect(follower.folderChanged(place('/A'), place('/tmp'))).rejects.toThrow(
      'dauert zu lange',
    )
    await vi.advanceTimersByTimeAsync(10_000)

    await change
    expect(paths()).toEqual(['/A'])
  })
})
