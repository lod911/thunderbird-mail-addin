// S7.4 im echten Thunderbird: Vorschläge aus den Adressbüchern und Verteilerlisten im Kopfbereich.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { KEY_ENTER, MailClient } from './mail-client'
import { type SmtpServer, startSmtpServer } from './smtp-server'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient
let smtp: SmtpServer

const KARL = 'Karl Müller <karl@example.com>'
const EVA = 'Eva Mueller <eva@example.com>'

/** Beschreibungen, die Thunderbird in der Empfängerzeile auf verschiedene Arten schreibt */
const LISTS = [
  { name: 'Team', members: ['karl@example.com', 'eva@example.com'] },
  { name: 'Vorstand', description: 'Alle im Vorstand', members: ['lea@example.com'] },
  { name: 'Verein (Bern)', description: 'Bern, Basel (alle)', members: ['noa@example.com'] },
  { name: 'Leitung', description: 'leitung@example.com', members: ['uma@example.com'] },
]

beforeAll(async () => {
  smtp = await startSmtpServer()
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.importMail('einfache-mail.eml', 'Testmails')
  await mail.useSmtpServer(smtp.port)
  await mail.setWorkMode('editorOnly')
  await mail.fillAddressBook({
    contacts: [
      ['FN:Karl Müller', 'EMAIL;PREF=1:karl@example.com', 'EMAIL:k.privat@example.com'],
      ['FN:Eva Mueller', 'EMAIL:eva@example.com'],
      ['FN:Lea Muster', 'EMAIL:lea@example.com'],
      ['FN:Noa Muster', 'EMAIL:noa@example.com'],
      ['FN:Uma Muster', 'EMAIL:uma@example.com'],
    ],
    lists: [
      ...LISTS,
      // Ginge in Thunderbird an die Adresse «"siehe info"@example.com» statt an die Mitglieder
      { name: 'Unsendbar', description: 'siehe info@example.com', members: ['uma@example.com'] },
    ],
  })
  await mail.fillAddressBook({
    book: 'Zweites Adressbuch',
    contacts: [['FN:Zoe Beispiel', 'EMAIL:info@example.com']],
  })
  await mail.addIdentity({
    name: 'Verein Beispiel',
    email: 'verein@example.com',
    signature: '',
    bcc: 'Vorstand <Alle im Vorstand>',
  })
})
afterAll(async () => {
  await tb?.stop()
  await smtp?.stop()
})
afterEach(async () => {
  await mail.closeAll()
})

/** Weiterleitung: Der Cursor steht im leeren Feld «An». */
async function forward(): Promise<void> {
  await mail.showMail('einfache-mail@example.com')
  await mail.respondFromHeader('Weiterleiten')
  expect(await mail.waitForEditor()).toBe(1)
  expect((await mail.editorHeader())?.focus).toBe('An')
}

const type = (text: string) => mail.pressKeysInEditor([...text])
const recipients = async () => (await mail.editorHeader())?.to

async function send(): Promise<string[] | undefined> {
  const before = smtp.received.length
  expect(await mail.clickSend()).toBeNull()
  expect(smtp.received).toHaveLength(before + 1)
  return smtp.envelopes.at(-1)?.sort()
}

describe('Vorschläge', () => {
  it('finden Name und Adresse in jeder Schreibweise und in allen Adressbüchern', async () => {
    await forward()

    const eva = ['Eva Mueller | eva@example.com']
    const karl = ['Karl Müller | karl@example.com', 'Karl Müller | k.privat@example.com']
    expect(await mail.suggestionsFor('mueller')).toEqual([...eva, ...karl])
    expect(await mail.suggestionsFor('müller')).toEqual([...eva, ...karl])
    expect(await mail.suggestionsFor('muller')).toEqual(karl)
    expect(await mail.suggestionsFor('privat')).toEqual(karl.slice(1))
    expect(await mail.suggestionsFor('info@')).toEqual(['Zoe Beispiel | info@example.com'])
    expect(await mail.suggestionsFor('vorst')).toEqual(['Vorstand | Verteilerliste'])
    expect(await mail.suggestionsFor('xyz')).toEqual([])
    expect(await mail.suggestionsFor('unsendbar')).toEqual([])
    expect(await mail.suggestionsFor('e')).toHaveLength(8)
    await mail.screenshotEditor('adressbuch-vorschlaege')
  })

  it('tragen bei schnellem Tippen mit Enter den Kontakt ein, nicht das Getippte', async () => {
    await forward()

    await type(`ka${KEY_ENTER}ev${KEY_ENTER}neu@example.com${KEY_ENTER}`)

    expect(await recipients()).toEqual([KARL, EVA, 'neu@example.com'])
    expect(await send()).toEqual(['eva@example.com', 'karl@example.com', 'neu@example.com'])
  })

  it('lassen ohne Treffer das Getippte stehen, das sich nicht senden lässt', async () => {
    await forward()

    await type(`xyz${KEY_ENTER}`)

    expect(await recipients()).toEqual(['Ungültige Adresse: xyz'])
    const before = smtp.received.length
    expect(await mail.clickSend()).toContain('«xyz» ist keine gültige Adresse')
    expect(smtp.received).toHaveLength(before)
  })
})

describe('Verteilerlisten', () => {
  it('gehen an ihre Mitglieder und kommen nach dem Zurücklesen richtig an', async () => {
    await forward()
    await type(LISTS.map(({ name }) => name.slice(0, 5) + KEY_ENTER).join(''))
    const shown = LISTS.map(({ name }) => `Verteilerliste: ${name}`)
    expect(await recipients()).toEqual(shown)

    await mail.reloadEditor()

    expect(await recipients()).toEqual(shown)
    expect(await send()).toEqual(LISTS.flatMap(({ members }) => members).sort())
  })

  it('werden auch als fester Empfänger eines Absenders erkannt', async () => {
    await forward()
    await type(`eva${KEY_ENTER}`)

    await mail.chooseSender('verein@example.com')

    expect((await mail.editorHeader())?.bcc).toEqual(['Verteilerliste: Vorstand'])
    expect(await send()).toEqual(['eva@example.com', 'lea@example.com'])
  })
})
