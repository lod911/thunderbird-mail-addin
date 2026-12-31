import { describe, expect, it } from 'vitest'
import { applyMailActionChange } from './change-mail-actions'
import { type MailAction, parseMailActions } from './mail-actions'

const action = (id: string, name: string, more: Partial<MailAction> = {}): MailAction => ({
  id,
  name,
  color: '#1f6feb',
  accountId: 'account1',
  folderPath: `/${id}`,
  ...more,
})
const BILLS = action('a', 'Rechnungen')
const PROOFS = action('b', 'Belege')
const ALL = [BILLS, PROOFS]
const NEW_ID = 'neu-1'
const apply = (change: Parameters<typeof applyMailActionChange>[1], actions = ALL) =>
  applyMailActionChange(actions, change, NEW_ID)
const { id: _, ...DRAFT } = action('', 'Archiv', { folderPath: '/Archiv' })

describe('Quick Action anlegen', () => {
  it('stellt sie ans Ende, mit der neuen Kennung', () => {
    expect(apply({ kind: 'add', draft: DRAFT })).toEqual({
      actions: [...ALL, { ...DRAFT, id: NEW_ID }],
      id: NEW_ID,
    })
  })

  it('räumt den Namen auf, damit der Speicher ihn nicht als kaputt verwirft', () => {
    const { actions } = apply({ kind: 'add', draft: { ...DRAFT, name: ' Neu\tund \n alt ' } })
    expect(actions?.at(-1)?.name).toBe('Neu und alt')
    expect(parseMailActions(actions)).toEqual(actions)
  })

  it('nimmt 30 Zeichen an, auch aus Emojis, und speichert sie so, dass sie wieder lesbar sind', () => {
    const { actions } = apply({ kind: 'add', draft: { ...DRAFT, name: '🎉'.repeat(30) } })
    expect(parseMailActions(actions)).toHaveLength(3)
  })

  it('lehnt einen Namen ab, den es im Konto schon gibt, mit dem neusten Stand als Massstab', () => {
    expect(apply({ kind: 'add', draft: { ...DRAFT, name: 'BELEGE' } })).toEqual({
      actions: null,
      problem: 'nameTaken',
    })
    const spaced = [action('a', 'Offene Rechnungen')]
    const twice = { ...DRAFT, name: 'Offene  Rechnungen' }
    expect(apply({ kind: 'add', draft: twice }, spaced).problem).toBe('nameTaken')
    const elsewhere = { ...DRAFT, name: 'BELEGE', accountId: 'account2' }
    expect(apply({ kind: 'add', draft: elsewhere }).problem).toBeUndefined()
  })

  it('speichert nichts, was der Speicher beim Lesen verwerfen würde', () => {
    expect(() => apply({ kind: 'add', draft: { ...DRAFT, color: 'rot' } })).toThrow()
  })
})

describe('Quick Action bearbeiten', () => {
  it('ändert nur, was genannt ist, und lässt Platz und Kennung', () => {
    expect(apply({ kind: 'edit', id: 'a', changes: { color: '#cf222e' } })).toEqual({
      actions: [{ ...BILLS, color: '#cf222e' }, PROOFS],
      id: 'a',
    })
    const target = { accountId: 'account2', folderPath: '/Neu' }
    expect(apply({ kind: 'edit', id: 'a', changes: { target } }).actions?.[0]).toEqual({
      ...BILLS,
      ...target,
    })
  })

  it('prüft den Namen im Konto, in dem sie danach liegt', () => {
    const others = [...ALL, action('c', 'Rechnungen', { accountId: 'account2' })]
    const target = { accountId: 'account2', folderPath: '/Neu' }
    expect(apply({ kind: 'edit', id: 'a', changes: { target } }, others).problem).toBe('nameTaken')
    expect(apply({ kind: 'edit', id: 'a', changes: { name: 'rechnungen' } }).actions).toHaveLength(
      2,
    )
  })

  it('meldet, wenn es sie nicht mehr gibt', () => {
    expect(apply({ kind: 'edit', id: 'weg', changes: { name: 'X' } })).toEqual({
      actions: null,
      problem: 'gone',
    })
  })
})

describe('Löschen und zurückholen', () => {
  it('löscht und holt mit derselben Kennung an denselben Platz zurück', () => {
    const { actions } = apply({ kind: 'remove', id: 'a' })
    expect(actions).toEqual([PROOFS])
    expect(apply({ kind: 'restore', action: BILLS, at: 0 }, actions ?? [])).toEqual({
      actions: ALL,
      id: 'a',
    })
  })

  it('holt auch zurück, wenn die Liste inzwischen kürzer ist', () => {
    expect(apply({ kind: 'restore', action: PROOFS, at: 7 }, [BILLS]).actions).toEqual(ALL)
  })

  it('stellt nichts doppelt her und verdrängt keine gleichnamige', () => {
    expect(apply({ kind: 'restore', action: BILLS, at: 0 })).toEqual({ actions: null, id: 'a' })
    const renamed = [action('n', 'rechnungen')]
    expect(apply({ kind: 'restore', action: BILLS, at: 0 }, renamed)).toEqual({
      actions: null,
      problem: 'nameTaken',
    })
  })

  it('meldet, wenn sie schon gelöscht ist', () => {
    expect(apply({ kind: 'remove', id: 'weg' })).toEqual({ actions: null, problem: 'gone' })
  })
})
