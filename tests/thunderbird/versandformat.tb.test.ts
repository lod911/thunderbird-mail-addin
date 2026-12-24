// S0.8 im echten Thunderbird: Beim Senden erzwingt das Add-in «HTML und Text»,
// ausser «nur Text» ist bewusst gewählt (Prüfpunkt 4). Geprüft am Quelltext der
// Mail im Postausgang («Später senden», kein Netzwerk).
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient

beforeAll(async () => {
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.setWorkMode('sideBySide')
})
afterAll(async () => {
  await tb?.stop()
})
afterEach(async () => {
  await mail.closeAll()
})

const isHtmlAndText = (source: string) =>
  /Content-Type: multipart\/alternative/i.test(source) &&
  /Content-Type: text\/plain/i.test(source) &&
  /Content-Type: text\/html/i.test(source)

describe('Versandformat beim Senden', () => {
  it('sendet eine formatierte Mail als «HTML und Text»', async () => {
    await mail.openCompose('new')
    await mail.insertHtmlInCompose(
      '<p>Hallo <b>fett</b> und <span style="color:#c00">rot</span></p>',
    )

    const source = await mail.sendLater()

    expect(isHtmlAndText(source)).toBe(true)
  })

  it('sendet auch eine Mail ohne Formatierung als «HTML und Text» (statt automatisch nur Text)', async () => {
    await mail.openCompose('new')
    await mail.insertHtmlInCompose('Nur ein schlichter Satz.')

    const source = await mail.sendLater()

    expect(isHtmlAndText(source)).toBe(true)
  })

  it('ändert «nur HTML» auf «HTML und Text»', async () => {
    await mail.openCompose('new')
    await mail.insertHtmlInCompose('<p>Hallo <b>fett</b></p>')
    await mail.setDeliveryFormat('html')

    const source = await mail.sendLater()

    expect(isHtmlAndText(source)).toBe(true)
  })

  it('bettet Bilder aus dem Editor richtig ein, ohne Fremdanhänge (S4.7)', async () => {
    const pixel =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    await mail.openCompose('new')
    await mail.insertHtmlInCompose(`<p>Bild: <img src="data:image/png;base64,${pixel}"></p>`)
    await mail.openEditor('button')
    await mail.typeInEditor(' Siehe oben.')
    expect(await mail.clickApply()).toBeNull()

    const source = await mail.sendLater()

    expect(isHtmlAndText(source)).toBe(true)
    expect(source).toMatch(/Content-Type: multipart\/related/i)
    expect(source).toMatch(/Content-Type: image\/png/i)
    expect(source).toMatch(/src=(3D)?"cid:/i)
    expect(source).not.toMatch(/winmail\.dat|ATT0|application\/octet-stream|data:image/i)
    expect(source).not.toMatch(/Content-Disposition: attachment/i)
  })

  it('respektiert bewusst gewähltes «nur Text»', async () => {
    await mail.openCompose('new')
    await mail.insertHtmlInCompose('<p>Hallo <b>fett</b></p>')
    await mail.setDeliveryFormat('plaintext')

    const source = await mail.sendLater()

    expect(source).not.toMatch(/Content-Type: text\/html/i)
    expect(source).toMatch(/Content-Type: text\/plain/i)
  })
})
