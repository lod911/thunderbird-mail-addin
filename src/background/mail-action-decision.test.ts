import { describe, expect, it, vi } from 'vitest'
import type { MailAction } from '../core/mail-actions/mail-actions'
import { decideMailAction, mailActionRefusals } from './mail-action-decision'

const action: MailAction = {
  id: 'a1',
  name: 'Archiv',
  color: '#1f6feb',
  accountId: 'account1',
  folderPath: '/Archiv',
}
const inbox = { accountId: 'account1', folderPath: '/Posteingang', isRemovable: true }

function createOps() {
  return {
    loadActions: vi.fn(async () => [{ ...action, id: 'a0', folderPath: '/Anderswo' }, action]),
    areTargetsCurrent: vi.fn(() => true),
    findTarget: vi.fn(async (): Promise<{ canAddMessages: boolean } | null> => {
      return { canAddMessages: true }
    }),
    refusalText: vi.fn((reason: string, { name }: { name: string }) => `${name}: ${reason}`),
  }
}

describe('decideMailAction', () => {
  it('nennt den Zielordner der geklickten Quick Action', async () => {
    const ops = createOps()

    expect(await decideMailAction('a1', [inbox], ops)).toEqual({
      target: { accountId: 'account1', folderPath: '/Archiv' },
    })
    expect(ops.findTarget).toHaveBeenCalledWith(action)
  })

  it('sagt mit dem Grund ab, wenn eine Regel dagegen spricht', async () => {
    const mails = [{ ...inbox, accountId: 'account2' }]

    expect(await decideMailAction('a1', mails, createOps())).toEqual({
      refusal: 'Archiv: otherAccount',
    })
  })

  it('sagt ab, wenn es den Zielordner nicht mehr gibt', async () => {
    const ops = createOps()
    ops.findTarget.mockResolvedValue(null)

    expect(await decideMailAction('a1', [inbox], ops)).toEqual({ refusal: 'Archiv: folderMissing' })
  })

  it('sagt ab, wenn der gespeicherte Zielordner veraltet sein kann', async () => {
    const ops = createOps()
    ops.areTargetsCurrent.mockReturnValue(false)

    expect(await decideMailAction('a1', [inbox], ops)).toEqual({
      refusal: 'Archiv: targetUncertain',
    })
  })

  it('meldet einen Fehler, wenn es die Quick Action nicht mehr gibt', async () => {
    await expect(decideMailAction('weg', [inbox], createOps())).rejects.toThrow('gibt es nicht')
  })
})

describe('mailActionRefusals', () => {
  it('nennt je Quick Action den Grund oder gibt sie frei', async () => {
    const mails = { sources: [{ ...inbox, folderPath: '/Anderswo' }], isMoving: false }

    expect(await mailActionRefusals(mails, createOps())).toEqual({
      a0: { reason: 'alreadyThere', text: 'Archiv: alreadyThere' },
      a1: null,
    })
  })

  it('sperrt alle, solange Mails verschoben werden', async () => {
    const moving = { reason: 'moving', text: 'Archiv: moving' }
    expect(await mailActionRefusals({ sources: [], isMoving: true }, createOps())).toEqual({
      a0: moving,
      a1: moving,
    })
  })

  it('sperrt alle, wenn die gespeicherten Zielordner veraltet sein können', async () => {
    const ops = createOps()
    ops.areTargetsCurrent.mockReturnValue(false)

    const uncertain = { reason: 'targetUncertain', text: 'Archiv: targetUncertain' }
    expect(await mailActionRefusals({ sources: [inbox], isMoving: false }, ops)).toEqual({
      a0: uncertain,
      a1: uncertain,
    })
  })

  it('sagt dasselbe wie der Klick', async () => {
    const sources = [{ ...inbox, accountId: 'account2' }]
    const ops = createOps()

    const { a1 } = await mailActionRefusals({ sources, isMoving: false }, ops)

    expect(await decideMailAction('a1', sources, ops)).toEqual({ refusal: a1?.text })
  })
})
