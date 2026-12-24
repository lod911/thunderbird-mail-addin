import { isValidEmail } from '../core/recipients/parse-recipients'
import type { Recipient } from '../core/recipients/recipient'
import { recipientsOfVCard } from '../core/recipients/vcard'

export interface MailingList {
  id: string
  name: string
  description: string
}

type BookEvent = { addListener(listener: () => void): void }
type BookEvents = Record<'onCreated' | 'onUpdated' | 'onDeleted', BookEvent>

/** Bei Manifest 3 liegen Kontakte und Listen unter `addressBooks`; die Typen kennen nur Manifest 2. */
interface AddressBooksApi extends BookEvents {
  list(): Promise<{ id: string; remote?: boolean }[]>
  contacts: BookEvents & { list(bookId: string): Promise<{ vCard: string }[]> }
  mailingLists: BookEvents & { list(bookId: string): Promise<MailingList[]> }
}

const api = () => messenger.addressBooks as unknown as AddressBooksApi

/**
 * Alle Kontakte und Verteilerlisten der lokalen Adressbücher, je Adresse ein Eintrag. Gelesen wird
 * einmal alles statt je Eingabe gesucht: Die Suche von Thunderbird findet mit «mueller» kein
 * «Müller», kennt nur die ersten zwei Adressen und dauert bei kurzen Eingaben gleich lang.
 */
export function createRecipientSearch(): () => Promise<Recipient[]> {
  let loading: Promise<Recipient[]> | null = null
  let isWatching = false
  const forget = () => {
    loading = null
  }
  return () => {
    if (!isWatching) {
      isWatching = true
      watchChanges(forget)
    }
    if (loading) return loading
    const current = loadRecipients()
    loading = current
    current.catch(() => {
      if (loading === current) forget()
    })
    return current
  }
}

function watchChanges(onChange: () => void): void {
  const { contacts, mailingLists, ...books } = api()
  for (const { onCreated, onUpdated, onDeleted } of [books, contacts, mailingLists]) {
    for (const event of [onCreated, onUpdated, onDeleted]) event.addListener(onChange)
  }
}

async function loadRecipients(): Promise<Recipient[]> {
  const { contacts, mailingLists } = api()
  const parts = await Promise.all(
    (await localBookIds()).flatMap((bookId): Promise<Recipient[]>[] => [
      orEmpty(contacts.list(bookId)).then((nodes) =>
        nodes.flatMap(({ vCard }) => recipientsOfVCard(vCard)),
      ),
      orEmpty(mailingLists.list(bookId)).then((lists) =>
        lists.filter(isSendable).map(({ id, name }) => ({ kind: 'mailingList', id, name })),
      ),
    ]),
  )
  return parts.flat()
}

/**
 * Beim Senden erkennt Thunderbird eine Liste an ihrer Beschreibung in der Empfängerzeile. Manche
 * übersteht den Weg dorthin nicht: Die Mail ginge an «"siehe info"@example.com» statt an die
 * Mitglieder, oder Thunderbird verweigert sie.
 */
function isSendable({ name, description }: MailingList): boolean {
  const isKept =
    !/[";<>]/.test(description) && (!description.includes('@') || isValidEmail(description))
  if (!isKept) {
    console.warn(`[Mail-Editor] Liste «${name}» fehlt: Zeichen in der Beschreibung`, description)
  }
  return isKept
}

/** Verteilerlisten der lokalen Adressbücher; leer, wenn sie sich nicht lesen lassen. */
export function listMailingLists(): Promise<MailingList[]> {
  const load = async () => {
    const { mailingLists } = api()
    const lists = await Promise.all(
      (await localBookIds()).map((bookId) => orEmpty(mailingLists.list(bookId))),
    )
    return lists
      .flat()
      .filter(isSendable)
      .map(({ id, name, description }) => ({ id, name, description }))
  }
  return orEmpty(load())
}

/** Ohne Verzeichnisse im Netz (LDAP): Auf deren Antwort wartete man sonst bei jedem Empfänger. */
async function localBookIds(): Promise<string[]> {
  const books = await api().list()
  return books.filter(({ remote }) => !remote).map(({ id }) => id)
}

/** Ein unlesbares Adressbuch soll die anderen nicht mitreissen. */
async function orEmpty<T>(reading: Promise<T[]>): Promise<T[]> {
  try {
    return await reading
  } catch (error) {
    console.warn('[Mail-Editor] Adressbuch nicht lesbar', error)
    return []
  }
}
