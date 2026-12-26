// Wünsche aus 2.2.5 im echten Thunderbird, mit echten Tastendrücken: Tab führt aus dem
// Kopfbereich in den Text, Empfänger zeigen Name und Adresse, «1. » beginnt eine Liste.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient

const KEY_TAB = '\uE004'
const KEY_CONTROL = '\uE009'
const MESSAGE_ID = 'einfache-mail@example.com'

beforeAll(async () => {
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.importMail('einfache-mail.eml', 'Testmails')
  await mail.setWorkMode('editorOnly')
})
afterAll(async () => {
  await tb?.stop()
})
afterEach(async () => {
  await mail.closeAll()
})

interface State {
  focus: string
  chips: string[]
  own: string
  listStart: string | null
}

const state = () =>
  mail.editorPage<State>(`
    const doc = content.document;
    const active = doc.activeElement;
    const list = doc.querySelector('.editing-area ol');
    return {
      focus: active.labels && active.labels.length ? active.labels[0].textContent : active.className,
      chips: [...doc.querySelectorAll('.recipient-label')].map((label) => label.textContent),
      own: doc.querySelector('.editing-area').innerHTML,
      listStart: list ? list.getAttribute('start') : null,
    };
  `)

const waitFor = (isReached: (current: State) => boolean) =>
  vi.waitFor(
    async () => {
      const current = await state()
      if (!isReached(current)) throw new Error(`Noch nicht so weit: ${JSON.stringify(current)}`)
      return current
    },
    { timeout: 10_000, interval: 200 },
  )

describe('Wünsche aus 2.2.5', () => {
  it('Tab geht von «An» über den Betreff in den Text; der Empfänger zeigt Name und Adresse', async () => {
    await mail.showMail(MESSAGE_ID)
    await mail.respondFromHeader('Weiterleiten')
    await mail.waitForEditor()

    await mail.typeInHeader('An', 'Cora Beispiel <cora@example.com>')
    await mail.pressKeysInEditor([KEY_TAB])
    const inSubject = await waitFor((current) => current.focus === 'Betreff')
    expect(inSubject.chips).toContain('Cora Beispiel <cora@example.com>')

    await mail.pressKeysInEditor([KEY_TAB])
    await waitFor((current) => current.focus.includes('editing-area'))
    // Getipptes landet im Text
    await mail.pressKeysInEditor([...'Hallo'])
    await waitFor((current) => current.own.includes('Hallo'))
  })

  it('«3. » beginnt eine Liste bei 3, Ctrl+Z gibt den Text zurück, «->» wird zum Pfeil', async () => {
    await mail.showMail(MESSAGE_ID)
    await mail.respondFromHeader('Antworten')
    await mail.waitForEditor()

    await mail.typeInEditor('3. ')
    const listed = await waitFor((current) => current.own.includes('<ol'))
    expect(listed.listStart).toBe('3')

    await mail.pressKeysInEditor(['z'], KEY_CONTROL)
    const undone = await waitFor((current) => !current.own.includes('<ol'))
    expect(undone.own.replace(/&nbsp;/g, ' ')).toContain('3. ')

    await mail.pressKeysInEditor([...'a -> b'])
    const arrow = await waitFor((current) => current.own.includes('→'))
    expect(arrow.own.replace(/&nbsp;/g, ' ')).toContain('3. a → b')
    await mail.screenshotEditor('wuensche-2.2.5')
  })
})
