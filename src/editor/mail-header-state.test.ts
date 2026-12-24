import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_MAIL_OPTIONS } from '../core/content/mail-options'
import type { Recipient } from '../core/recipients/recipient'
import type { SenderSwitch } from '../platform/compose-header'
import { createInOrder } from './in-order'
import { type MailHeaderPort, MailHeaderState } from './mail-header-state'
import type { MailHeaderFields } from './ui/MailHeader'

const address = (email: string): Recipient => ({ kind: 'address', name: '', email })
const ANNA = address('anna@example.com')
const BEAT = address('beat@example.com')
const CARLA = address('carla@example.com')

const unchanged: SenderSwitch = {
  before: { html: 'alt', cc: [], bcc: [], returnReceipt: false },
  after: { html: 'neu', cc: [], bcc: [], returnReceipt: false },
}

function open(fields: Partial<MailHeaderFields> = {}) {
  const calls: unknown[] = []
  const port = {
    write: vi.fn<MailHeaderPort['write']>(async (patch) => {
      calls.push(patch)
    }),
    switchSender: vi.fn<MailHeaderPort['switchSender']>(async (identityId) => {
      calls.push(identityId)
      return unchanged
    }),
    hasNewsgroups: vi.fn(async () => false),
  }
  const state = new MailHeaderState({
    fields: {
      ...DEFAULT_MAIL_OPTIONS,
      ...{ identityId: 'id1', to: [ANNA], cc: [], bcc: [], subject: 'Offerte' },
      ...fields,
    },
    identities: [],
    port,
    inOrder: createInOrder(),
  })
  return { state, port, calls }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Schreiben ins Verfassen-Fenster', () => {
  it('bündelt getippten Betreff, schreibt Empfänger sofort und in der Reihenfolge', async () => {
    const { state, calls } = open()

    state.change({ subject: 'N' })
    state.change({ subject: 'Neu' })
    await vi.advanceTimersByTimeAsync(100)
    expect(calls).toEqual([])
    await vi.advanceTimersByTimeAsync(300)
    expect(calls).toEqual([{ subject: 'Neu' }])

    state.change({ subject: 'Neuer' })
    state.change({ cc: [BEAT] })
    state.change({ identityId: 'id2' })
    await vi.advanceTimersByTimeAsync(0)
    expect(calls.slice(1)).toEqual([{ subject: 'Neuer', cc: [BEAT] }, 'id2'])
  })

  it('zeigt Änderungen sofort und merkt sie als geändert', () => {
    const { state } = open()
    const listener = vi.fn()
    state.subscribe(listener)
    expect(state.isModified).toBe(false)

    state.change({ subject: 'Neu' })

    expect(state.fields.subject).toBe('Neu')
    expect(state.isModified).toBe(true)
    expect(listener).toHaveBeenCalledOnce()
  })

  it('sagt, solange im Verfassen-Fenster noch etwas fehlt', async () => {
    const { state, port } = open()
    let finish = () => {}
    port.write.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    expect(state.isPending).toBe(false)

    state.change({ subject: 'Neu' })
    expect(state.isPending).toBe(true)
    const written = state.flush()
    await vi.advanceTimersByTimeAsync(0)
    expect(state.isPending).toBe(true)

    finish()
    await written
    expect(state.isPending).toBe(false)

    port.write.mockRejectedValueOnce(new Error('weg'))
    state.change({ cc: [BEAT] })
    await vi.advanceTimersByTimeAsync(0)
    expect(state.isPending).toBe(true)
  })

  it('schreibt beim nächsten Mal nach, was nicht gelang; Neueres geht vor', async () => {
    const { state, port, calls } = open()
    port.write.mockRejectedValueOnce(new Error('weg'))

    state.change({ cc: [BEAT], subject: 'Alt' })
    await vi.advanceTimersByTimeAsync(0)
    state.change({ subject: 'Neu' })
    await state.flush()

    expect(calls).toEqual([{ cc: [BEAT], subject: 'Neu' }])
  })
})

describe('Absenderwechsel', () => {
  it('meldet den Mailtext mit der neuen Signatur', async () => {
    const { state } = open()
    state.onSenderSwitched = vi.fn()

    state.change({ identityId: 'id2' })
    await state.flush()

    expect(state.onSenderSwitched).toHaveBeenCalledExactlyOnceWith('neu')
  })

  it('übernimmt feste Cc und Bcc des Absenders und behält eigene', async () => {
    const { state, port } = open({ cc: [ANNA, BEAT] })
    const own = state.fields.cc[1]
    port.switchSender.mockResolvedValueOnce({
      before: {
        ...unchanged.before,
        cc: [address('ANNA@example.com'), address('beat@example.com')],
      },
      after: { ...unchanged.after, cc: [address('beat@example.com')], bcc: [CARLA] },
    })

    state.change({ identityId: 'id2' })
    await state.flush()

    expect(state.fields).toMatchObject({ cc: [BEAT], bcc: [CARLA] })
    expect(state.fields.cc[0]).toBe(own)
  })

  it('verliert nicht, was währenddessen eingetragen wird', async () => {
    const { state, port, calls } = open()
    let finish = (_: SenderSwitch) => {}
    port.switchSender.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )

    state.change({ identityId: 'id2' })
    await vi.advanceTimersByTimeAsync(0)
    state.change({ cc: [BEAT] })
    finish({ before: unchanged.before, after: { ...unchanged.after, cc: [CARLA] } })
    await state.flush()

    expect(state.fields.cc).toEqual([BEAT, CARLA])
    expect(calls).toEqual([{ cc: [BEAT, CARLA] }])
  })

  it('zeigt die Lesebestätigung, die der Absender vorgibt, ausser man hat inzwischen gewählt', async () => {
    const { state, port } = open()
    const withReceipt = { ...unchanged, after: { ...unchanged.after, returnReceipt: true } }
    port.switchSender.mockResolvedValue(withReceipt)

    state.change({ identityId: 'id2' })
    await state.flush()
    expect(state.fields.returnReceipt).toBe(true)

    port.switchSender.mockImplementationOnce(async () => {
      state.change({ returnReceipt: false })
      return withReceipt
    })
    state.change({ identityId: 'id1' })
    await state.flush()
    expect(state.fields.returnReceipt).toBe(false)
  })
})

describe('Vor dem Senden', () => {
  it('trägt Getipptes ein und schreibt alles Ausstehende', async () => {
    const { state, calls } = open({ to: [] })
    state.commitRef.current = () => state.change({ to: [ANNA] })
    state.change({ subject: 'Neu' })

    expect(await state.prepareSend()).toBeNull()
    expect(calls).toEqual([{ to: [ANNA], subject: 'Neu' }])
  })

  it('nennt eine ungültige Adresse', async () => {
    const { state } = open({ bcc: [address('carla@')] })
    expect(await state.prepareSend()).toContain('«carla@» ist keine gültige Adresse')
  })

  it('verlangt einen Empfänger, ausser bei Newsgruppen', async () => {
    const { state, port } = open({ to: [] })
    expect(await state.prepareSend()).toContain('fehlt ein Empfänger')

    port.hasNewsgroups.mockResolvedValueOnce(true)
    expect(await state.prepareSend()).toBeNull()
  })

  it('meldet, wenn sich der Kopf nicht schreiben lässt, und versucht es beim nächsten Mal', async () => {
    const { state, port } = open()
    port.write.mockRejectedValue(new Error('weg'))
    state.change({ cc: [BEAT] })
    expect(await state.prepareSend()).toContain('nicht gesendet')

    port.write.mockReset()
    expect(await state.prepareSend()).toBeNull()
    expect(port.write).toHaveBeenCalledExactlyOnceWith({ cc: [BEAT] })
  })

  it('versucht einen gescheiterten Absenderwechsel nochmals', async () => {
    const { state, port } = open()
    port.switchSender.mockRejectedValueOnce(new Error('weg'))
    state.change({ identityId: 'id2' })
    await vi.advanceTimersByTimeAsync(0)

    expect(await state.prepareSend()).toBeNull()
    expect(port.switchSender).toHaveBeenCalledTimes(2)
  })
})
