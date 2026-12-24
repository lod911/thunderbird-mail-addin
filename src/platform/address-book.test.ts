import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRecipientSearch, listMailingLists } from './address-book'

const card = (name: string, ...emails: string[]) => ({
  vCard: [`FN:${name}`, ...emails.map((email) => `EMAIL:${email}`), ''].join('\r\n'),
})
const TEAM = { id: 'l1', name: 'Team', nickName: '', description: 'Alle im Team' }

const events = () => {
  const listeners: (() => void)[] = []
  const event = { addListener: (listener: () => void) => void listeners.push(listener) }
  return {
    api: { onCreated: event, onUpdated: event, onDeleted: event },
    fire: () => {
      for (const listener of listeners) listener()
    },
  }
}

function stubAddressBooks() {
  const contactEvents = events()
  const contacts = {
    ...contactEvents.api,
    list: vi.fn(
      async (bookId: string): Promise<{ vCard: string }[]> =>
        bookId === 'b1'
          ? [card('Anna Muster', 'anna@example.com', 'privat@example.com'), card('Ohne Adresse')]
          : [card('Karl Müller', 'karl@example.com')],
    ),
  }
  const mailingLists = {
    ...events().api,
    list: vi.fn(async (bookId: string): Promise<object[]> => (bookId === 'b1' ? [TEAM] : [])),
  }
  const list = vi.fn(async () => [
    { id: 'b1', name: 'Persönlich', remote: false },
    { id: 'ldap', name: 'Firma', remote: true },
    { id: 'b2', name: 'Gesammelt' },
  ])
  vi.stubGlobal('messenger', {
    addressBooks: { ...events().api, list, contacts, mailingLists },
  })
  return { list, contacts, mailingLists, contactChanged: contactEvents.fire }
}

let warn: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const ALL = [
  { kind: 'address', name: 'Anna Muster', email: 'anna@example.com' },
  { kind: 'address', name: 'Anna Muster', email: 'privat@example.com' },
  { kind: 'mailingList', id: 'l1', name: 'Team' },
  { kind: 'address', name: 'Karl Müller', email: 'karl@example.com' },
]

describe('createRecipientSearch', () => {
  it('liefert Kontakte mit jeder Adresse und Listen aus allen lokalen Adressbüchern', async () => {
    const { contacts, mailingLists } = stubAddressBooks()

    expect(await createRecipientSearch()()).toEqual(ALL)
    // Ein Verzeichnis im Netz antwortete womöglich erst nach Sekunden
    expect(contacts.list).not.toHaveBeenCalledWith('ldap')
    expect(mailingLists.list).not.toHaveBeenCalledWith('ldap')
  })

  it('liest die Adressbücher erst bei der ersten Suche und nur einmal', async () => {
    const { list, contacts } = stubAddressBooks()
    const search = createRecipientSearch()
    expect(list).not.toHaveBeenCalled()

    await Promise.all([search(), search()])
    await search()

    expect(list).toHaveBeenCalledOnce()
    expect(contacts.list).toHaveBeenCalledTimes(2)
  })

  it('liest nach einer Änderung im Adressbuch neu, auch wenn sie während des Lesens kommt', async () => {
    const { contacts, contactChanged } = stubAddressBooks()
    const search = createRecipientSearch()
    await search()

    contacts.list.mockImplementation(async () => [card('Neu', 'neu@example.com')])
    contactChanged()
    const reading = search()
    contactChanged()
    await reading

    contacts.list.mockImplementation(async () => [card('Neuer', 'neuer@example.com')])
    expect(await search()).toContainEqual({
      kind: 'address',
      name: 'Neuer',
      email: 'neuer@example.com',
    })
  })

  it('findet den Rest, wenn ein Adressbuch nicht lesbar ist', async () => {
    const { contacts } = stubAddressBooks()
    contacts.list.mockRejectedValueOnce(new Error('gesperrt'))

    expect(await createRecipientSearch()()).toEqual(ALL.slice(2))
    expect(warn).toHaveBeenCalledOnce()
  })

  it('versucht es nach einem Fehler beim nächsten Mal nochmals', async () => {
    const { list } = stubAddressBooks()
    list.mockRejectedValueOnce(new Error('noch nicht bereit'))
    const search = createRecipientSearch()

    await expect(search()).rejects.toThrow('noch nicht bereit')
    expect(await search()).toEqual(ALL)
  })
})

describe('listMailingLists', () => {
  it('liefert die Listen aller lokalen Adressbücher', async () => {
    stubAddressBooks()
    expect(await listMailingLists()).toEqual([
      { id: 'l1', name: 'Team', description: 'Alle im Team' },
    ])
  })

  it('lässt Listen weg, die Thunderbird beim Senden nicht wiedererkennt', async () => {
    const { mailingLists } = stubAddressBooks()
    const descriptions = [
      'Bern, Basel (alle)',
      'team@example.com',
      '',
      'siehe team@example.com',
      'das "beste" Team',
      'eins; zwei',
      'Bern <x>',
    ]
    mailingLists.list.mockImplementation(async (bookId) =>
      bookId === 'b1'
        ? descriptions.map((description, i) => ({ id: `l${i}`, name: `Liste ${i}`, description }))
        : [],
    )

    expect((await listMailingLists()).map(({ id }) => id)).toEqual(['l0', 'l1', 'l2'])
    const found = await createRecipientSearch()()
    expect(found.filter(({ kind }) => kind === 'mailingList')).toHaveLength(3)
    expect(warn).toHaveBeenCalled()
  })

  it('hält das Öffnen des Editors bei einem Fehler nicht auf', async () => {
    const { list } = stubAddressBooks()
    list.mockRejectedValueOnce(new Error('gesperrt'))
    expect(await listMailingLists()).toEqual([])
  })
})
