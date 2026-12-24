// S8.3 im echten Thunderbird: eigener PDF-Betrachter unter der wirklichen CSP, Vorladen im
// Hintergrund, Druckvorschau im Fenster des Editors und Speichern einer Kopie.
import { readFile, stat } from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { makePdf } from '../support/pdf'
import { MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient

const DRY_RUN = 'extensions.mail-addin.attachmentDryRun'
const PLAN = makePdf([['Offerte 2026'], ['Zweite Seite'], ['Schluss']], {
  links: [
    { rect: [55, 755, 300, 785], to: 'https://beispiel.test/seite' },
    { rect: [55, 700, 300, 740], to: 3 },
  ],
})

beforeAll(async () => {
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.addDefaultAccount()
  await mail.importMail('mit-anhaengen.eml', 'Testmails')
  await mail.setWorkMode('editorOnly')
  await mail.showMail('mit-anhaengen@example.com')
  await mail.respondFromHeader('Antworten')
  expect(await mail.waitForEditor()).toBe(1)
})
afterAll(async () => {
  await tb?.stop()
})

/** Ist der Betrachter geladen? Sein Stylesheet hängt dann im Kopf der Seite. */
const isViewerLoaded = () =>
  mail.editorPage<boolean>(
    `return content.document.querySelector('link[href*="PdfPreview"]') !== null;`,
  )

/** Klickt den Anhang an und wartet, bis die erste Seite gezeichnet ist. */
const show = (name: string) =>
  mail.editorPage<{ text: string; pages: number; pixel: number[] }>(`
    const doc = content.document;
    [...doc.querySelectorAll('.attachment-open')].find((button) =>
      button.querySelector('.attachment-name').textContent === ${JSON.stringify(name)}).click();
    for (let i = 0; i < 80; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const pane = doc.querySelector('.side-pane');
      const canvas = pane?.querySelector('[data-page="1"] canvas');
      const text = pane?.querySelector('[data-page="1"] .pdf-text');
      if (!pane?.getAttribute('aria-label').includes(${JSON.stringify(name)}) || !canvas || !text) continue;
      // Mitte des Bilds in jpx-und-symbole.pdf
      const x = Math.floor((200 / 595) * canvas.width);
      const y = Math.floor((1 - 600 / 842) * canvas.height);
      return {
        text: text.textContent,
        pages: pane.querySelectorAll('.pdf-page').length,
        pixel: [...canvas.getContext('2d').getImageData(x, y, 1, 1).data],
      };
    }
    throw new Error('PDF nicht gezeichnet: ' + doc.querySelector('.side-pane')?.textContent);
  `)

describe('PDF im Vorschaubereich', () => {
  it('lädt den Betrachter erst mit dem ersten PDF, dann aber schon vor dem Klick', async () => {
    expect(await isViewerLoaded()).toBe(false)
    // Das Startpaket enthält pdf.js nicht
    expect((await stat('dist/editor.js')).size).toBeLessThan(330_000)
    expect(await readFile('dist/editor.js', 'utf8')).not.toContain('PDFWorker')

    await mail.chooseAttachments([
      { name: 'plan.pdf', content: Buffer.from(PLAN) },
      { name: 'scan.pdf', content: await readFile('tests/fixtures/pdf/jpx-und-symbole.pdf') },
    ])
    await expect.poll(isViewerLoaded, { timeout: 10_000 }).toBe(true)
  })

  it('zeigt Seiten und Text, auch JPEG 2000 ohne WebAssembly, und öffnet keinen Tab', async () => {
    const plan = await show('plan.pdf')
    expect(plan).toMatchObject({ text: 'Offerte 2026', pages: 3 })
    await mail.screenshotEditor('pdf-vorschau')

    const scan = await show('scan.pdf')
    expect(scan.pixel[0]).toBeGreaterThan(150)
    expect(scan.pixel[1]).toBeLessThan(80)

    const tabs = await mail.chrome<number>(
      `return Services.wm.getMostRecentWindow('mail:3pane').document.getElementById('tabmail').tabInfo.length;`,
    )
    expect(tabs).toBe(1)
  })

  // Die Webadresse nur zeigen: Ein Klick öffnete den wirklichen Browser
  it('nennt beim Zeigen das Ziel eines Links und springt mit Ctrl+Klick im PDF', async () => {
    await show('plan.pdf')
    const result = await mail.editorPage<{ web: string; inner: string; page: string }>(`
      const doc = content.document;
      const sheet = doc.querySelector('[data-page="1"]');
      const mouse = (type, y, ctrlKey = false) => {
        const box = sheet.getBoundingClientRect();
        sheet.dispatchEvent(new content.MouseEvent(type, {
          bubbles: true, cancelable: true, ctrlKey,
          clientX: box.left + (100 / 595) * box.width,
          clientY: box.top + (1 - y / 842) * box.height,
        }));
      };
      const wait = () => new Promise((r) => setTimeout(r, 100));
      for (let i = 0; i < 50 && !sheet.title; i++) { mouse('mousemove', 770); await wait(); }
      const web = sheet.title;
      mouse('mousemove', 720);
      await wait();
      const inner = sheet.title;
      mouse('click', 720, true);
      const number = doc.querySelector('.pdf-number input');
      for (let i = 0; i < 50 && number.value !== '3'; i++) await wait();
      const page = number.value;
      // Für die nächsten Tests wieder an den Anfang
      doc.querySelector('.pdf-pages').scrollTop = 0;
      return { web, inner, page };
    `)
    expect(result).toEqual({
      web: 'https://beispiel.test/seite\nCtrl+Klick öffnet den Link',
      inner: 'Ctrl+Klick springt zur verlinkten Seite',
      page: '3',
    })
  })

  it('zeigt beim Drucken die Druckvorschau im Fenster des Editors', async () => {
    await show('plan.pdf')
    await mail.editorPage(`content.document.querySelector('.pdf-print').click();`)

    const sheets = () =>
      mail.chrome<string>(`
        const doc = editorWindows()[0].document;
        const settings = doc.querySelector('.printSettingsBrowser');
        const count = settings?.contentDocument?.querySelector('#sheet-count');
        return count && !count.hasAttribute('loading') ? count.textContent.trim() : '';
      `)
    await expect.poll(sheets, { timeout: 20_000, interval: 300 }).toMatch(/\b3\b/)
    await mail.screenshotEditor('pdf-drucken')
    const size = await mail.chrome<{ preview: number[]; stack: number[] }>(`
      const doc = editorWindows()[0].document;
      const sizeOf = (selector) => {
        const { width, height } = doc.querySelector(selector).getBoundingClientRect();
        return [Math.round(width), Math.round(height)];
      };
      return { preview: sizeOf('.printPreviewBrowser'), stack: sizeOf('.previewStack') };
    `)
    expect(size.preview).toEqual(size.stack)

    // Abbrechen: Der Editor ist wieder bedienbar
    await mail.chrome(`
      const doc = editorWindows()[0].document;
      doc.querySelector('.printSettingsBrowser').contentDocument.querySelector('button[name="cancel"]').click();
      for (let i = 0; i < 50 && doc.querySelector('.printSettingsBrowser'); i++) {
        await new Promise((r) => setTimeout(r, 100));
      }
      if (doc.querySelector('.printSettingsBrowser')) throw new Error('Druckvorschau noch offen');
    `)
    expect((await show('plan.pdf')).pages).toBe(3)
  })

  it('speichert eine Kopie', async () => {
    await mail.chrome(`Services.prefs.setBoolPref('${DRY_RUN}', true)`)
    await mail.editorPage(`content.document.querySelector('.save-attachment').click();`)
    const saved = () =>
      mail.chrome<string>(`
        const path = Services.prefs.getStringPref('${DRY_RUN}.last', '');
        return path && new TextDecoder('latin1').decode(await IOUtils.read(path));
      `)
    await expect.poll(saved, { timeout: 5000 }).toBe(PLAN)
  })
})
