import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Recipient } from '../core/recipients/recipient'
import type { ComposeMail } from './compose'
import {
  fromComposeRecipients,
  hasNewsgroups,
  headerOfMail,
  listSenders,
  mailWithHeader,
  switchComposeSender,
  toComposeRecipients,
  writeComposeHeader,
} from './compose-header'

type RecipientList = Parameters<typeof fromComposeRecipients>[0]

const ANNA: Recipient = { kind: 'address', name: 'Anna Muster', email: 'anna@example.com' }

afterEach(() => {
  vi.unstubAllGlobals()
})

function stubCompose(...details: Record<string, unknown>[]) {
  const compose = {
    getComposeDetails: vi.fn(async (_tabId: number) => details.shift() ?? {}),
    setComposeDetails: vi.fn(async (_tabId: number, _details: object) => undefined),
  }
  vi.stubGlobal('messenger', { compose })
  return compose
}

describe('Empfänger umwandeln', () => {
  it('liest Adressen mit und ohne Namen, auch mit Komma im Namen', () => {
    expect(
      fromComposeRecipients([
        'Anna Muster <anna@example.com>',
        'beat@example.com',
        '"Muster, Carla" <carla@example.com>',
      ]),
    ).toEqual([
      ANNA,
      { kind: 'address', name: '', email: 'beat@example.com' },
      { kind: 'address', name: 'Muster, Carla', email: 'carla@example.com' },
    ])
  })

  it('kommt mit einem einzelnen und ohne Empfänger zurecht', () => {
    expect(fromComposeRecipients('Anna Muster <anna@example.com>')).toEqual([ANNA])
    expect(fromComposeRecipients(undefined)).toEqual([])
  })

  it('erkennt Verteilerlisten an Thunderbirds Schreibweise', () => {
    expect(fromComposeRecipients(['Team <Team>', '"Team, Bern" <Team, Bern>'])).toMatchObject([
      { kind: 'mailingList', name: 'Team' },
      { kind: 'mailingList', name: 'Team, Bern' },
    ])
  })

  it('erkennt Listen mit eigener Beschreibung am Adressbuch, wie Thunderbird sie schreibt', () => {
    const lists = [
      { id: 'l1', name: 'Team', description: '' },
      { id: 'l2', name: 'Vorstand', description: 'Alle im Vorstand' },
      { id: 'l3', name: 'Verein (Bern)', description: 'Bern, Basel\\Land' },
      { id: 'l4', name: 'Adresse', description: 'team@example.com' },
    ]
    const texts = [
      'Team <Team>',
      'Vorstand <"Alle im Vorstand">',
      '"Verein (Bern)" <"Bern, Basel\\\\Land">',
      'Adresse <team@example.com>',
      'Anna Muster <anna@example.com>',
      'Vorstand <Andere>',
    ]

    const recipients = fromComposeRecipients(texts, lists)

    expect(recipients.slice(0, 4)).toEqual(
      lists.map(({ id, name }) => ({ kind: 'mailingList', id, name })),
    )
    expect(recipients.slice(4)).toMatchObject([{ email: 'anna@example.com' }, { kind: 'address' }])
    expect(toComposeRecipients(recipients)).toEqual(texts)
  })

  it.each<{ list: unknown[] }>([
    { list: ['Team <Team>'] },
    { list: ['Anna <anna@>'] },
    { list: ['a@example.com; b@example.com'] },
    { list: ['"Muster, Anna" <anna@example.com>'] },
    { list: [{ id: 'l1', type: 'mailingList' }] },
    { list: [{ nodeId: 'c1', type: 'contact' }] },
  ])('gibt Unverändertes genau so zurück: $list', ({ list }) => {
    expect(toComposeRecipients(fromComposeRecipients(list as RecipientList))).toEqual(list)
  })

  it('übergibt neue Adressen als Text und neue Verteilerlisten mit ihrer Kennung', () => {
    expect(
      toComposeRecipients([
        ANNA,
        { kind: 'address', name: 'Muster, Carla', email: 'carla@example.com' },
        { kind: 'mailingList', id: 'l1', name: 'Team' },
      ]),
    ).toEqual([
      'Anna Muster <anna@example.com>',
      '"Muster, Carla" <carla@example.com>',
      { nodeId: 'l1', type: 'mailingList' },
    ])
  })
})

describe('Kopfzeilen der Mail', () => {
  const mail: ComposeMail = {
    html: '<p>Text</p>',
    isPlainText: false,
    subject: 'Offerte',
    originalMessageId: 3,
    identityId: 'id1',
    recipients: { to: ['Anna Muster <anna@example.com>'], cc: [], bcc: undefined },
    options: { priority: 'high', returnReceipt: true },
  }

  it('liest alle Felder', () => {
    expect(headerOfMail(mail)).toEqual({
      identityId: 'id1',
      to: [ANNA],
      cc: [],
      bcc: [],
      subject: 'Offerte',
      priority: 'high',
      returnReceipt: true,
    })
  })

  it('übernimmt Änderungen in eine neue Mail', () => {
    const options: ComposeMail['options'] = { priority: 'low', returnReceipt: false }
    const changes = { bcc: [ANNA], subject: 'Neu', identityId: 'id2' }
    const header = { ...headerOfMail(mail), ...changes, ...options }

    expect(mailWithHeader(mail, header)).toEqual({
      ...mail,
      options,
      identityId: 'id2',
      subject: 'Neu',
      recipients: {
        to: ['Anna Muster <anna@example.com>'],
        cc: [],
        bcc: ['Anna Muster <anna@example.com>'],
      },
    })
  })
})

describe('writeComposeHeader', () => {
  it('schreibt nur die genannten Felder', async () => {
    const { setComposeDetails } = stubCompose()

    await writeComposeHeader(7, { cc: [ANNA] })
    await writeComposeHeader(7, { to: [], subject: '' })
    await writeComposeHeader(7, { priority: 'normal', returnReceipt: false })

    expect(setComposeDetails.mock.calls).toEqual([
      [7, { cc: ['Anna Muster <anna@example.com>'] }],
      [7, { to: [], subject: '' }],
      [7, { priority: 'normal', returnReceipt: false }],
    ])
  })
})

describe('switchComposeSender', () => {
  it('liefert Mailtext, Cc, Bcc und Lesebestätigung vor und nach dem Wechsel', async () => {
    const { setComposeDetails } = stubCompose(
      { body: '<p>A</p>', cc: [], bcc: [], returnReceipt: false },
      {
        body: '<p>B</p>',
        cc: ['Anna Muster <anna@example.com>'],
        bcc: ['Team <Alle>'],
        returnReceipt: true,
      },
    )
    const lists = [{ id: 'l1', name: 'Team', description: 'Alle' }]

    expect(await switchComposeSender(7, 'id2', lists)).toEqual({
      before: { html: '<p>A</p>', cc: [], bcc: [], returnReceipt: false },
      after: {
        html: '<p>B</p>',
        cc: [ANNA],
        bcc: [{ kind: 'mailingList', id: 'l1', name: 'Team' }],
        returnReceipt: true,
      },
    })
    expect(setComposeDetails.mock.calls).toEqual([[7, { identityId: 'id2' }]])
  })
})

describe('hasNewsgroups', () => {
  it('sagt, ob die Mail an eine Newsgruppe geht', async () => {
    stubCompose({ newsgroups: [] }, { newsgroups: ['ch.beispiel'] }, {})

    expect(await hasNewsgroups(7)).toBe(false)
    expect(await hasNewsgroups(7)).toBe(true)
    expect(await hasNewsgroups(7)).toBe(false)
  })
})

describe('listSenders', () => {
  it('schreibt Absender mit Name, Adresse und eigener Bezeichnung an', async () => {
    const list = async () => [
      { id: 'id1', name: 'Ben Muster', email: 'ben@example.com', label: '' },
      { id: 'id2', name: '', email: 'info@example.com', label: 'Verein' },
    ]
    vi.stubGlobal('messenger', { identities: { list } })

    expect(await listSenders()).toEqual([
      { id: 'id1', label: 'Ben Muster <ben@example.com>' },
      { id: 'id2', label: 'info@example.com (Verein)' },
    ])
  })
})
