// S10.2b im echten Thunderbird: Quick Actions in Konten auf einem IMAP-Server. Geprüft wird immer
// auch, was auf dem Server liegt. Jeder Test hat dort eigene Ordner.
//
// Thunderbird verschiebt im selben Konto zuerst nur in der Anzeige, meldet das als erledigt und
// schickt den Befehl erst danach an den Server.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { type ImapServer, startImapServer } from './imap-server'
import { MailClient } from './mail-client'
import { ACTION_ID, MailList, mailsOf, sourceOf, unread } from './mail-list'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const POLL = { timeout: 20_000 }
const UNCLEAR =
  '«Archiv» hat nicht geklappt. Sieh im alten Ordner und im Zielordner nach, wo die Mails liegen.'

/** So verschieben Server: in einem Befehl, oder kopieren, gelöscht markieren und aufräumen. */
const WITH_MOVE = { capabilities: ['MOVE', 'UIDPLUS'], move: 'UID MOVE' }
const WITH_COPY = { capabilities: ['UIDPLUS'], move: 'UID COPY' }

let tb: RunningThunderbird
let list: MailList

beforeAll(async () => {
  tb = await startThunderbird({})
  const mail = new MailClient(tb.marionette)
  await mail.init()
  // Sonst gilt eine Mail schon als gelesen, weil sie im Lesefenster steht
  await mail.chrome(`Services.prefs.setBoolPref('mailnews.mark_message_read.auto', false);`)
  // Die Rückfrage vor dem Löschen eines Ordners hielte den Test auf
  await mail.chrome(`Services.prefs.setBoolPref('mailnews.confirm.moveFoldersToTrash', false);`)
  await mail.setOffline(false)
  list = new MailList(mail)
  await offer('/fehlt')
  await list.place(ACTION_ID)
})
afterAll(async () => {
  await tb?.stop()
})

const offer = (folderPath: string) =>
  list.offer([
    { id: ACTION_ID, name: 'Archiv', color: '#1a7f37', accountId: list.account, folderPath },
  ])

/** Startet den Server für die Tests eines Blocks und richtet das Konto darauf ein. */
function useServer(capabilities: string[]) {
  let server: ImapServer
  beforeAll(async () => {
    server = await startImapServer(capabilities)
    list.account = await list.addImapAccount(server.port)
  })
  afterEach(async () => {
    server.behave()
    await list.closeSecondWindow()
    await list.dismissNotices()
  })
  afterAll(async () => {
    await server?.stop()
  })

  return {
    disturb: (...args: Parameters<ImapServer['disturb']>) => server.disturb(...args),
    createFolder: (name: string) => server.createFolder(name),
    contents: (name: string) => server.contents(name),
    /** Befehle, die auf dem Server etwas ändern */
    changes: () =>
      server.commands.filter((text) => /^(uid )?(store|copy|move|expunge)/i.test(text)),

    /** Legt Ordner und Ziel auf dem Server an und zeigt den Ordner. */
    async open(folder: string, subjects: string[]): Promise<void> {
      const target = `${folder}-Ziel`
      server.createFolder(folder, mailsOf(...subjects).map(sourceOf))
      server.createFolder(target)
      await list.discover([folder, target])
      await offer(`/${target}`)
      await list.open(folder)
      await expect.poll(() => list.contents(folder), POLL).toHaveLength(subjects.length)
      server.commands.length = 0
    },

    /** Wartet, bis der Server diesen Stand hat. */
    async expectOnServer(folder: string, source: string[], target: string[]): Promise<void> {
      await expect
        .poll(() => [server.contents(folder), server.contents(`${folder}-Ziel`)], POLL)
        .toEqual([source, target])
    },

    /** Lässt einem überzähligen Verschieben Zeit und prüft, dass der Stand bleibt. */
    async expectToStay(folder: string, source: string[], target: string[]): Promise<void> {
      await new Promise((resolve) => setTimeout(resolve, 1500))
      expect([server.contents(folder), server.contents(`${folder}-Ziel`)]).toEqual([source, target])
    },
  }
}

describe.each([
  { kind: 'mit MOVE', ...WITH_MOVE },
  { kind: 'ohne MOVE', ...WITH_COPY },
])('Quick Action auf einem IMAP-Server $kind', ({ capabilities, move }) => {
  const server = useServer(capabilities)

  it('verschiebt die Mail gelesen und ohne Kopie, «Rückgängig» holt sie zurück', async () => {
    await server.open('Eine', ['M1', 'M2', 'M3'])
    await list.select(['M2'])

    await list.press()

    await server.expectOnServer('Eine', unread('M1', 'M3'), ['M2'])
    expect(await list.selected()).toEqual(['M3'])
    expect(await list.notices()).toEqual([])

    await list.undo()

    await server.expectOnServer('Eine', ['M1 (ungelesen)', 'M2', 'M3 (ungelesen)'], [])
    expect(await list.notices()).toEqual([])
  })

  it('verschiebt 200 Mails ganz und mit wenigen Befehlen', async () => {
    const subjects = Array.from({ length: 210 }, (_, i) => `V${String(i).padStart(3, '0')}`)
    const chosen = subjects.slice(5, 205)
    const others = subjects.filter((subject) => !chosen.includes(subject))
    await server.open('Viele', subjects)
    await list.select(chosen)

    await list.press({ times: 2 })

    await server.expectOnServer('Viele', unread(...others), chosen)
    // Gelesen, verschieben; ohne MOVE auch gelöscht markieren und aufräumen
    expect(server.changes().length).toBeLessThanOrEqual(4)
    expect(await list.notices()).toEqual([])
  })

  it('sagt es, wenn der Server ablehnt, und lässt die Mails ungelesen am alten Ort', async () => {
    await server.open('Nein', ['N1', 'N2', 'N3'])
    await list.select(['N1', 'N2'])
    server.disturb(move, 'refuse')

    await list.press()

    await expect.poll(() => list.notices(), POLL).toEqual([UNCLEAR])
    await server.expectOnServer('Nein', unread('N1', 'N2', 'N3'), [])
    await expect.poll(() => list.contents('Nein'), POLL).toEqual(unread('N1', 'N2', 'N3'))

    await list.select(['N1', 'N2'])
    await list.press()

    await server.expectOnServer('Nein', unread('N3'), ['N1', 'N2'])
  })

  it('verschiebt trotzdem, wenn die Verbindung vor dem Verschieben abbricht', async () => {
    await server.open('Abbruch', ['A1', 'A2', 'A3'])
    await list.select(['A1'])
    server.disturb(move, 'dropBefore')

    await list.press()

    await server.expectOnServer('Abbruch', unread('A2', 'A3'), ['A1'])
    expect(await list.notices()).toEqual([])
    await list.select(['A2'])
    await list.press()
    await server.expectOnServer('Abbruch', unread('A3'), ['A1', 'A2'])
  })

  it('verschiebt auf einem langsamen Server einmal und sperrt nichts', async () => {
    await server.open('Langsam', ['L1', 'L2', 'L3'])
    await list.select(['L1'])
    server.disturb(move, 2000)

    await list.press()
    await expect.poll(() => list.contents('Langsam'), POLL).toEqual(unread('L2', 'L3'))
    await list.select(['L2'])
    await list.press()

    await server.expectOnServer('Langsam', unread('L3'), ['L1', 'L2'])
    expect(await list.notices()).toEqual([])
  })
})

describe('Quick Action auf einem IMAP-Server', () => {
  const server = useServer(WITH_MOVE.capabilities)
  const { move } = WITH_MOVE

  it('verliert und verdoppelt nichts, wenn die Verbindung nach dem Verschieben abbricht', async () => {
    await server.open('Danach', ['D1', 'D2'])
    await list.select(['D1'])
    server.disturb(move, 'dropAfter')

    await list.press()

    await server.expectOnServer('Danach', unread('D2'), ['D1'])
    await server.expectToStay('Danach', unread('D2'), ['D1'])
    expect(await list.notices()).toEqual([])
  })

  const savedPaths = async () => (await list.saved()).map(({ folderPath }) => folderPath)

  it('folgt dem Zielordner, wenn der User ihn auf dem Server umbenennt', async () => {
    await server.open('Umbenannt', ['U1', 'U2'])
    await list.select(['U1'])

    await list.renameFolder('Umbenannt-Ziel', 'Kündigungen & Co')

    // In der Schreibweise von IMAP; so heissen Pfade solcher Konten in Thunderbird überall
    const onServer = 'K&APw-ndigungen &- Co'
    await expect.poll(savedPaths, POLL).toEqual([`/${onServer}`])
    await list.press()
    await expect.poll(() => server.contents(onServer), POLL).toEqual(['U1'])
    expect(await list.notices()).toEqual([])
  })

  it('ist grau, wenn der User den Zielordner löscht, und geht wieder, wenn er ihn zurückholt', async () => {
    server.createFolder('Trash')
    await list.discover(['Trash'])
    await server.open('Geloescht', ['G1', 'G2'])
    await list.select(['G1'])
    await list.untilFree()

    const trashed = await list.trashFolder('Geloescht-Ziel')

    await expect
      .poll(() => list.button(), POLL)
      .toEqual({
        title: '«Archiv» geht nicht: Den Zielordner gibt es nicht mehr.',
        disabled: true,
      })
    expect(server.contents('Trash/Geloescht-Ziel')).toEqual([])
    expect(await savedPaths()).toEqual(['/Geloescht-Ziel'])

    await list.moveFolder(trashed, '')

    await list.press()
    await server.expectOnServer('Geloescht', unread('G2'), ['G1'])
  })

  it('verschiebt dieselbe Mail aus zwei Fenstern nur einmal', async () => {
    await server.open('Zwei', ['Z1', 'Z2', 'Z3'])
    await list.select(['Z1'])
    await list.openSecondWindow()
    await list.open('Zwei', { windowIndex: 1 })
    await list.select(['Z1'], 1)
    for (const windowIndex of [0, 1]) await list.untilFree(windowIndex)

    await list.run(
      `for (const win of mainWindows()) win.document.querySelector(
        '#unifiedToolbarContent li[item-id="' + PREFIX + arguments[0] + '"] button').click();`,
      [ACTION_ID],
    )

    await server.expectOnServer('Zwei', unread('Z2', 'Z3'), ['Z1'])
    await server.expectToStay('Zwei', unread('Z2', 'Z3'), ['Z1'])
  })

  it('sagt auch dann, dass der Server ablehnt, wenn das Hintergrundskript inzwischen endet', async () => {
    await server.open('Schlaf', ['S1', 'S2'])
    await list.select(['S1'])
    server.disturb('UID STORE', 2000)
    server.disturb(move, 'refuse')

    await list.press()
    await expect.poll(() => list.contents('Schlaf'), POLL).toEqual(unread('S2'))
    await list.stopBackground()

    await expect.poll(() => list.notices(), POLL).toEqual([UNCLEAR])
    await server.expectOnServer('Schlaf', unread('S1', 'S2'), [])
  })

  it('meldet nichts, wenn der User sofort «Rückgängig» wählt', async () => {
    await server.open('Sofort', ['R1', 'R2'])
    await list.select(['R1'])
    const stepsBefore = await list.undoSteps()

    await list.press()
    await expect.poll(() => list.undoSteps(), { ...POLL, interval: 10 }).toBe(stepsBefore + 1)
    await list.undo()

    await server.expectToStay('Sofort', ['R1', 'R2 (ungelesen)'], [])
    expect(await list.notices()).toEqual([])
  })

  it('meldet nach «Rückgängig» auch dann nichts, wenn der User gleich weiterarbeitet', async () => {
    await server.open('Weiter', ['W1', 'W2', 'W3'])
    await list.select(['W1'])
    server.disturb('UID STORE', 3000)
    const stepsBefore = await list.undoSteps()

    await list.press()
    await expect.poll(() => list.undoSteps(), { ...POLL, interval: 10 }).toBe(stepsBefore + 1)
    await list.undo()
    // Der nächste Vorgang leert «Wiederherstellen»
    await list.select(['W2'])
    await list.press()

    await server.expectOnServer('Weiter', ['W1', 'W3 (ungelesen)'], ['W2'])
    await server.expectToStay('Weiter', ['W1', 'W3 (ungelesen)'], ['W2'])
    expect(await list.notices()).toEqual([])
  })

  it('meldet die Ablehnung auch dann, wenn der User einen späteren Klick rückgängig macht', async () => {
    await server.open('Spaeter', ['B1', 'B2', 'B3'])
    await list.select(['B1'])
    server.disturb('UID STORE', 3000)
    // Thunderbird versucht es nach «Rückgängig» nochmals
    server.disturb(move, 'refuse', 5)
    const stepsBefore = await list.undoSteps()

    await list.press()
    await expect.poll(() => list.undoSteps(), { ...POLL, interval: 10 }).toBe(stepsBefore + 1)
    await list.select(['B2'])
    await list.press()
    await expect.poll(() => list.undoSteps(), { ...POLL, interval: 10 }).toBe(stepsBefore + 2)
    await list.undo()

    await expect.poll(() => list.notices(), POLL).toEqual([UNCLEAR])
    await server.expectOnServer('Spaeter', ['B1 (ungelesen)', 'B2', 'B3 (ungelesen)'], [])
  })

  it('verschiebt auch, wenn sich eine späte Ablehnung nicht beobachten lässt', async () => {
    await server.open('Blind', ['O1', 'O2'])
    await list.select(['O1'])

    await list.withoutFolderListeners(async () => {
      await list.press()
      await server.expectOnServer('Blind', unread('O2'), ['O1'])
    })

    expect(await list.notices()).toEqual([])
  })

  it('zeigt eine späte Ablehnung auch dann, wenn der nächste Klick inzwischen gelang', async () => {
    await server.open('Spaet', ['P1', 'P2', 'P3'])
    await list.select(['P1'])
    server.disturb(move, 'refuse')

    await list.press()
    await expect.poll(() => list.contents('Spaet'), { ...POLL, interval: 10 }).toHaveLength(2)
    await list.select(['P2'])
    await list.press()

    await server.expectOnServer('Spaet', unread('P1', 'P3'), ['P2'])
    await server.expectToStay('Spaet', unread('P1', 'P3'), ['P2'])
    expect(await list.notices()).toEqual([UNCLEAR])
  })
})
