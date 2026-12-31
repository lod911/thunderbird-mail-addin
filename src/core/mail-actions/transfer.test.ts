import { describe, expect, it } from 'vitest'
import { type MailAction, parseMailActions } from './mail-actions'
import {
  exportMailActions,
  importMailActions,
  MAX_TRANSFERRED,
  type TransferAccount,
} from './transfer'

const account = (id: string, more: Partial<TransferAccount> = {}): TransferAccount => ({
  id,
  isLocal: false,
  addresses: ['anna@example.com'],
  folders: new Set(['/Archiv', '/Belege']),
  blockedFolders: new Set(['/Gesucht']),
  ...more,
})
const OFFICE = account('account1')
const HOME = account('account2', { addresses: ['privat@example.com'] })
const LOCAL = account('account3', { isLocal: true, addresses: [] })
const ACCOUNTS = [OFFICE, HOME, LOCAL]

const action = (id: string, name: string, more: Partial<MailAction> = {}): MailAction => ({
  id,
  name,
  color: '#1f6feb',
  accountId: 'account1',
  folderPath: '/Archiv',
  ...more,
})
const entry = (name: unknown, more: object = {}) => ({
  name,
  color: '#1f6feb',
  address: 'anna@example.com',
  folderPath: '/Archiv',
  ...more,
})

const take = (
  file: unknown,
  {
    actions = [],
    accounts = ACCOUNTS,
  }: { actions?: MailAction[]; accounts?: TransferAccount[] } = {},
) => {
  let count = 0
  return importMailActions(actions, file, accounts, () => `neu-${++count}`)
}
/** Was weggelassen wird, als [Bezeichnung, Grund] */
const leftOutOf = (file: unknown, options?: Parameters<typeof take>[1]) =>
  take(file, options).leftOut.map(({ label, reason }) => [label, reason])

describe('Quick Actions für die Datei', () => {
  it('nennt Name, Farbe, Adresse des Kontos und Ordnerpfad, sonst nichts', () => {
    expect(exportMailActions([action('a', 'Archiv')], ACCOUNTS)).toEqual({
      entries: [
        { name: 'Archiv', color: '#1f6feb', address: 'anna@example.com', folderPath: '/Archiv' },
      ],
      leftOut: [],
    })
  })

  it('nimmt bei mehreren Identitäten die Hauptadresse', () => {
    const several = account('account1', { addresses: ['anna@example.com', 'zweite@example.com'] })
    const [first] = exportMailActions([action('a', 'Archiv')], [several]).entries
    expect(first).toMatchObject({ address: 'anna@example.com' })
  })

  it('erkennt «Lokale Ordner» an der Art, nicht an einer Adresse', () => {
    const local = action('a', 'Archiv', { accountId: 'account3' })
    expect(exportMailActions([local], ACCOUNTS).entries).toEqual([
      { name: 'Archiv', color: '#1f6feb', localFolders: true, folderPath: '/Archiv' },
    ])
  })

  it('hält sich an die Adresse, wenn ein lokales Konto eine hat', () => {
    const own = account('account4', { isLocal: true, addresses: ['lokal@example.com'] })
    const accounts = [own, ...ACCOUNTS]
    const actions = [
      action('a', 'Archiv', { accountId: 'account4' }),
      action('b', 'Archiv', { accountId: 'account3' }),
    ]
    const { entries } = exportMailActions(actions, accounts)
    expect(entries).toMatchObject([{ address: 'lokal@example.com' }, { localFolders: true }])
    expect(take(entries, { accounts }).actions?.map(({ accountId }) => accountId)).toEqual([
      'account4',
      'account3',
    ])
    // Gibt es nur dieses lokale Konto, ist es «Lokale Ordner»
    const [, localEntry] = entries
    expect(take([localEntry], { accounts: [OFFICE, own] }).actions).toMatchObject([
      { accountId: 'account4' },
    ])
  })

  it('lässt weg und nennt, was zu keinem erkennbaren Konto gehört', () => {
    const feeds = account('account4', { addresses: [] })
    const actions = [
      action('a', 'Verwaist', { accountId: 'weg' }),
      action('b', 'Feeds', { accountId: 'account4' }),
    ]
    expect(exportMailActions(actions, [...ACCOUNTS, feeds])).toEqual({
      entries: [],
      leftOut: [
        { label: '«Verwaist»', reason: 'accountGone' },
        { label: '«Feeds»', reason: 'accountWithoutAddress' },
      ],
    })
  })
})

describe('Quick Actions aus der Datei', () => {
  it('liest ein, was es selbst geschrieben hat', () => {
    const actions = [
      action('a', 'Archiv'),
      action('b', 'Belege', { accountId: 'account2', folderPath: '/Belege', color: '#cf222e' }),
      action('c', 'Archiv', { accountId: 'account3' }),
    ]
    const { entries } = exportMailActions(actions, ACCOUNTS)
    const result = take(JSON.parse(JSON.stringify(entries)))
    expect(result).toMatchObject({ added: 3, replaced: 0, leftOut: [], tooMany: 0 })
    expect(result.actions).toEqual(actions.map((one, at) => ({ ...one, id: `neu-${at + 1}` })))
    expect(parseMailActions(result.actions)).toEqual(result.actions)
  })

  it('lässt vorhandene stehen und stellt neue ans Ende', () => {
    const actions = [action('a', 'Alt', { folderPath: '/Belege' })]
    expect(take([entry('Neu')], { actions }).actions).toEqual([...actions, action('neu-1', 'Neu')])
  })

  it('nimmt bei gleichem Namen im selben Konto die aus der Datei; Kennung und Platz bleiben', () => {
    const actions = [action('a', 'archiv', { folderPath: '/Weg' }), action('b', 'Belege')]
    const result = take([entry(' Archiv ', { color: '#CF222E', folderPath: '/Belege' })], {
      actions,
    })
    expect(result).toMatchObject({ added: 0, replaced: 1 })
    expect(result.actions).toEqual([
      action('a', 'Archiv', { color: '#CF222E', folderPath: '/Belege' }),
      action('b', 'Belege'),
    ])
  })

  it('lässt den gleichen Namen in einem anderen Konto in Ruhe', () => {
    const actions = [action('a', 'Archiv', { accountId: 'account2' })]
    expect(take([entry('Archiv')], { actions }).actions).toEqual([
      ...actions,
      action('neu-1', 'Archiv'),
    ])
  })

  it('hat nichts zu speichern, wenn nichts übernommen wurde', () => {
    expect(take([]).actions).toBeNull()
    expect(take([entry('X', { address: 'fremd@example.com' })]).actions).toBeNull()
  })

  it('findet das Konto ohne Rücksicht auf Gross- und Kleinschreibung und Leerraum', () => {
    const shouting = account('account1', { addresses: ['Anna@Example.com'] })
    const file = [entry('Archiv', { address: ' ANNA@example.COM ' })]
    expect(take(file, { accounts: [shouting] }).actions).toEqual([action('neu-1', 'Archiv')])
  })

  it('findet das Konto auch über eine weitere Identität, die Hauptadresse geht vor', () => {
    const second = account('account5', { addresses: ['zweite@example.com', 'anna@example.com'] })
    const accountOf = (accounts: TransferAccount[]) =>
      take([entry('Archiv')], { accounts }).actions?.[0]?.accountId
    expect(accountOf([second])).toBe('account5')
    expect(accountOf([second, OFFICE])).toBe('account1')
  })

  it('lässt weg und nennt, wofür es kein Konto gibt', () => {
    expect(take([entry('Fremd', { address: 'fremd@example.com' })]).leftOut).toEqual([
      { label: '«Fremd»', reason: 'accountMissing', detail: 'fremd@example.com' },
    ])
    const file = [entry('Lokal', { address: undefined, localFolders: true })]
    expect(leftOutOf(file, { accounts: [OFFICE] })).toEqual([['«Lokal»', 'localFoldersMissing']])
  })

  it('behält eine, deren Ordner fehlt: Ihr Knopf ist grau', () => {
    expect(take([entry('Archiv', { folderPath: '/Weg' })]).actions).toEqual([
      action('neu-1', 'Archiv', { folderPath: '/Weg' }),
    ])
  })

  it('lässt weg, was auf einen Ordner zeigt, in den keine Mails gehören', () => {
    expect(leftOutOf([entry('Suche', { folderPath: '/Gesucht' })])).toEqual([
      ['«Suche»', 'folderBlocked'],
    ])
  })
})

describe('Zwei Konten mit derselben Adresse', () => {
  const twin = (id: string, folder: string) => account(id, { folders: new Set([folder]) })

  it('gilt das Konto, das den Ordner hat', () => {
    const accounts = [twin('eins', '/Belege'), twin('zwei', '/Archiv')]
    expect(take([entry('Archiv')], { accounts }).actions?.[0]?.accountId).toBe('zwei')
  })

  it('bleibt ein gleicher Name in beiden Konten auch nach dem Einlesen in beiden', () => {
    const accounts = [account('eins'), account('zwei')]
    const actions = [
      action('b', 'Ablage', { accountId: 'zwei', folderPath: '/Belege' }),
      action('a', 'Ablage', { accountId: 'eins' }),
    ]
    const { entries } = exportMailActions(actions, accounts)
    const result = take(entries, { actions, accounts })
    expect(result).toMatchObject({ replaced: 2, leftOut: [] })
    expect(result.actions).toEqual(actions)
  })
})

describe('Kaputte Datei', () => {
  const GOOD = entry('Gut')
  it.each([
    ['kein Objekt', 7, 'Eintrag 1', 'unreadable'],
    ['null', null, 'Eintrag 1', 'unreadable'],
    ['ohne Namen', entry(undefined), 'Eintrag 1', 'name'],
    ['leerer Name', entry(' \n '), 'Eintrag 1', 'name'],
    ['Name zu lang', entry('x'.repeat(31)), `«${'x'.repeat(30)}…»`, 'name'],
    ['Farbe mit Zusatz', entry('A', { color: '#1f6feb;}' }), '«A»', 'color'],
    ['Farbe kein Text', entry('A', { color: 7 }), '«A»', 'color'],
    ['Pfad ohne Schrägstrich', entry('A', { folderPath: 'Archiv' }), '«A»', 'folder'],
    ['Pfad nur das Konto', entry('A', { folderPath: '/' }), '«A»', 'folder'],
    ['Pfad mit Steuerzeichen', entry('A', { folderPath: '/A\u0000b' }), '«A»', 'folder'],
    ['Pfad zu lang', entry('A', { folderPath: `/${'x'.repeat(1000)}` }), '«A»', 'folder'],
    ['ohne Konto', entry('A', { address: undefined }), '«A»', 'account'],
    ['Adresse leer', entry('A', { address: ' ' }), '«A»', 'account'],
    [
      'Adresse zu lang',
      entry('A', { address: `${'x'.repeat(400)}@example.com` }),
      '«A»',
      'account',
    ],
    [
      '«Lokale Ordner» unklar',
      entry('A', { address: undefined, localFolders: 'ja' }),
      '«A»',
      'account',
    ],
  ])('%s: fällt allein weg und wird genannt', (_, broken, label, reason) => {
    const { actions, leftOut } = take([broken, GOOD])
    expect(leftOut).toEqual([{ label, reason }])
    expect(actions).toEqual([action('neu-1', 'Gut')])
  })

  it('übernimmt keine fremden Angaben, auch keine Kennung', () => {
    const file = [entry('Gut', { id: 'fremd', accountId: 'account2', extra: 1 })]
    expect(take(file).actions).toEqual([action('neu-1', 'Gut')])
  })

  it('nimmt von zwei gleichen Namen im selben Konto den ersten', () => {
    const { actions, leftOut } = take([GOOD, entry('GUT', { folderPath: '/Belege' })])
    expect(actions).toEqual([action('neu-1', 'Gut')])
    expect(leftOut).toEqual([{ label: '«GUT»', reason: 'duplicate' }])
  })

  it(`liest höchstens ${MAX_TRANSFERRED} Einträge und zählt den Rest`, () => {
    const file = Array.from({ length: MAX_TRANSFERRED + 3 }, (_, at) => entry(`Nr ${at}`))
    expect(take(file)).toMatchObject({ added: MAX_TRANSFERRED, leftOut: [], tooMany: 3 })
  })

  it('sagt es, wenn gar keine Liste dasteht', () => {
    for (const file of ['text', {}, null, 7]) {
      expect(take(file)).toMatchObject({ actions: null, isUnreadable: true })
    }
    expect(take([]).isUnreadable).toBe(false)
  })
})
