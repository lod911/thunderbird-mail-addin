// S7.13 und S8.1 im echten Thunderbird: Ein Klick zeigt den Anhang rechts neben der Mail, ein
// Doppelklick öffnet eine Kopie im Standardprogramm (hier nur vermerkt, damit der Test auf diesem
// Rechner nichts startet), Programme gar nicht. Die Mail bleibt unverändert.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient

const DRY_RUN = 'extensions.mail-addin.attachmentDryRun'
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64',
)
const FILES = [
  { name: 'plan.pdf', content: Buffer.from('%PDF-1.4\n%Beispiel\n') },
  { name: 'foto.png', content: PNG },
  { name: 'notiz.txt', content: Buffer.from('Hallo Notiz') },
  { name: 'setup.exe', content: Buffer.from('MZ') },
]

beforeAll(async () => {
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  // Ohne Standardkonto leitet Thunderbird selbst nichts als Anhang weiter
  await mail.addDefaultAccount()
  await mail.importMail('mit-anhaengen.eml', 'Testmails')
  await mail.setWorkMode('editorOnly')
  await mail.chrome(`Services.prefs.setBoolPref('${DRY_RUN}', true)`)
})
afterAll(async () => {
  await tb?.stop()
})
afterEach(async () => {
  await mail.chrome(`Services.prefs.clearUserPref('${DRY_RUN}.last')`)
  await mail.closeAll()
})

/** Was nach dem Doppelklick geschah: Tabs und Nachrichtenfenster, Vermerk, Meldung im Editor */
async function open(name: string) {
  await mail.chrome(`Services.prefs.clearUserPref('${DRY_RUN}.last')`)
  await mail.openAttachmentInEditor(name)
  const outside = await mail.chrome<{ tabs: number; messageWindows: number; launched: string }>(`
    const main = Services.wm.getMostRecentWindow('mail:3pane');
    return {
      tabs: main.document.getElementById('tabmail').tabInfo.length,
      messageWindows: [...Services.wm.getEnumerator('mail:messageWindow')].length,
      launched: Services.prefs.getStringPref('${DRY_RUN}.last', ''),
    };
  `)
  const message = await mail.editorPage<string>(
    `return content.document.querySelector('.status-bar .message')?.textContent ?? '';`,
  )
  return { ...outside, message }
}

/** Klick auf den Anhang; liefert den Vorschaubereich */
const show = (name: string) =>
  mail.editorPage<{ label: string; image: string; width: number; text: string }>(`
    const doc = content.document;
    const entry = [...doc.querySelectorAll('.attachment-open')].find((button) =>
      button.querySelector('.attachment-name').textContent === ${JSON.stringify(name)});
    entry.click();
    await new Promise((r) => setTimeout(r, 1000));
    const pane = doc.querySelector('.side-pane');
    const image = pane?.querySelector('.preview-image img');
    return {
      label: pane?.getAttribute('aria-label') ?? '',
      image: image?.getAttribute('src') ?? '',
      width: image?.naturalWidth ?? 0,
      text: pane?.textContent ?? '',
    };
  `)

describe('Eigene Anhänge einer neuen Antwort', () => {
  it('zeigt mit einem Klick, öffnet mit Doppelklick und lässt die Mail, wie sie war', async () => {
    await mail.showMail('mit-anhaengen@example.com')
    await mail.respondFromHeader('Antworten')
    expect(await mail.waitForEditor()).toBe(1)
    await mail.chooseAttachments(FILES)
    const attached = await mail.composeAttachments()
    expect(attached).toEqual(FILES.map(({ name }) => name))

    const picture = await show('foto.png')
    expect(picture.label).toBe('Vorschau: foto.png')
    expect(picture.image).toMatch(/^blob:moz-extension:/)
    expect(picture.width).toBe(1)
    expect((await show('setup.exe')).text).toContain('Programm oder Skript')

    // Auch PDF und Bilder: kein Tab, kein eigenes Fenster, immer das Programm
    for (const name of ['plan.pdf', 'foto.png', 'notiz.txt']) {
      const opened = await open(name)
      expect(opened.launched).toContain('mail-editor-anhaenge')
      expect(opened.launched.endsWith(name)).toBe(true)
      expect(opened).toMatchObject({ tabs: 1, messageWindows: 0 })
      expect(opened.message).toContain(`«${name}» geht im passenden Programm auf.`)
      if (name !== 'notiz.txt') continue
      const copy = await mail.chrome<string>(
        'return new TextDecoder().decode(await IOUtils.read(arguments[0]));',
        [opened.launched],
      )
      expect(copy).toBe('Hallo Notiz')
    }

    const program = await open('setup.exe')
    expect(program.launched).toBe('')
    expect(program.message).toContain('Zur Sicherheit öffnet der Editor es nicht')

    // Unverändert und noch offen
    expect(await mail.editorWindowCount()).toBe(1)
    expect(await mail.composeAttachments()).toEqual(attached)
    expect(await mail.composeWindows()).toEqual({ open: 1, visible: 0 })
  })
})

describe('Anhänge, die aus einer anderen Mail stammen', () => {
  it('öffnet den Anhang einer Weiterleitung', async () => {
    await mail.showMail('mit-anhaengen@example.com')
    await mail.respondFromHeader('Weiterleiten')
    expect(await mail.waitForEditor()).toBe(1)

    expect((await open('offerte.pdf')).launched).toMatch(/\/offerte\.pdf$/)
  })

  it('öffnet eine als Anhang weitergeleitete Mail im Programm für .eml', async () => {
    await mail.showMail('mit-anhaengen@example.com')
    await mail.chrome(`
      Services.wm.getMostRecentWindow('mail:3pane').goDoCommand('cmd_forwardAttachment');
    `)
    expect(await mail.waitForEditor()).toBe(1)
    const [name] = (await mail.editorAttachments()).map((entry) => entry.split(' | ')[0] ?? '')
    expect(name).toMatch(/\.eml$/)

    const opened = await open(name as string)
    expect(opened.launched).toMatch(/\.eml$/)
    expect(opened).toMatchObject({ tabs: 1, messageWindows: 0 })
  })
})
