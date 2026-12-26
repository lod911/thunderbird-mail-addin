// «Im Text suchen» (Ctrl+F) im echten Thunderbird: eigener Text und Original-Mail, mit echten
// Tastendrücken im Editor-Fenster.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { KEY_ENTER, MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient

const KEY_CONTROL = '\uE009'
const KEY_ESCAPE = '\uE00C'
const MESSAGE_ID = 'einfache-mail@example.com'

beforeAll(async () => {
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.importMail('einfache-mail.eml', 'Testmails')
})
afterAll(async () => {
  await tb?.stop()
})
afterEach(async () => {
  await mail.closeAll()
})

interface FindState {
  isOpen: boolean
  hasFocus: boolean
  count: string
  current: number
  others: number
  ownHtml: string
  selected: string
}

const findState = () =>
  mail.editorPage<FindState>(`
    const doc = content.document;
    const field = doc.querySelector('.find-bar input');
    const highlights = content.CSS.highlights;
    return {
      isOpen: Boolean(field),
      hasFocus: Boolean(field) && doc.activeElement === field,
      count: doc.querySelector('.find-count') ? doc.querySelector('.find-count').textContent : '',
      current: highlights.get('lm-find-current') ? highlights.get('lm-find-current').size : 0,
      others: highlights.get('lm-find') ? highlights.get('lm-find').size : 0,
      ownHtml: doc.querySelector('.editing-area').innerHTML,
      selected: String(content.getSelection()),
    };
  `)

/** Wartet, bis die Suchleiste den erwarteten Zustand zeigt */
const waitFor = (isReached: (state: FindState) => boolean) =>
  vi.waitFor(
    async () => {
      const state = await findState()
      if (!isReached(state)) throw new Error(`Noch nicht so weit: ${JSON.stringify(state)}`)
      return state
    },
    { timeout: 10_000, interval: 200 },
  )

describe('Im Text suchen', () => {
  it('findet mit Ctrl+F im eigenen Text und in der Original-Mail, ohne die Mail zu ändern', async () => {
    await mail.showMail(MESSAGE_ID)
    await mail.respondFromHeader('Antworten')
    await mail.waitForEditor()
    await mail.typeInEditor('Zum Projekt: passt.')
    const before = (await findState()).ownHtml

    await mail.pressKeysInEditor(['f'], KEY_CONTROL)
    await waitFor((state) => state.hasFocus)
    await mail.pressKeysInEditor([...'projekt'])

    // Einmal im eigenen Text, dazu Betreff und Text der Original-Mail
    const found = await waitFor((state) => / von /.test(state.count))
    const [at = 0, total = 0] = found.count.split(' von ').map(Number)
    expect(total).toBeGreaterThanOrEqual(3)
    // Die Schreibmarke steht hinter dem eigenen Treffer: Es beginnt beim nächsten danach
    expect(at).toBe(2)
    expect(found.current).toBe(1)
    expect(found.others).toBe(total - 1)
    expect(found.ownHtml).toBe(before)

    await mail.pressKeysInEditor([KEY_ENTER])
    await waitFor((state) => state.count === `3 von ${total}`)
    await mail.screenshotEditor('im-text-suchen')

    // Esc schliesst und räumt auf; im eigenen Text geht es gleich weiter
    await mail.pressKeysInEditor([KEY_ESCAPE])
    const closed = await waitFor((state) => !state.isOpen)
    expect(closed.current + closed.others).toBe(0)
    expect(closed.ownHtml).toBe(before)
  })
})
