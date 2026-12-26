// S9.2, S9.3 im echten Thunderbird: Die Laschen der Einstellungen laden unter der wirklichen CSP.
import fs from 'node:fs'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient

const VERSION = JSON.parse(fs.readFileSync('package.json', 'utf8')).version as string
const RELEASES = 'https://api.github.com/repos/lod911/thunderbird-mail-addin/releases'

beforeAll(async () => {
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.addDefaultAccount()
  await mail.setWorkMode('editorOnly')
  await mail.clickNewButton()
  expect(await mail.waitForEditor()).toBe(1)
  await mail.openSettings()
})
afterAll(async () => {
  await tb?.stop()
})

/** Öffnet unter «Über» eine der drei Laschen und liefert ihren Text, sobald `selector` darin steht. */
const showTab = (id: string, selector: string) =>
  mail.editorPage<string>(`
    const doc = content.document;
    doc.getElementById('settings-tab-about').click();
    for (let i = 0; i < 100; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const inner = doc.getElementById('about-tab-${id}');
      if (inner && inner.getAttribute('aria-selected') !== 'true') inner.click();
      const panel = doc.getElementById('about-panel');
      if (inner && panel && panel.querySelector('${selector}')) return panel.textContent;
    }
    throw new Error('Abschnitt bleibt leer');
  `)

it('zeigt den Change-Log bis zur installierten Version', async () => {
  const text = await showTab('changelog', '.clog')
  expect(text).toContain(`Installiert: Version ${VERSION}`)
  expect(text).toContain('Erste vollständige Version')
  await mail.screenshotEditor('einstellungen-change-log')
})

it('zeigt die verwendeten Bibliotheken', async () => {
  const text = await showTab('libraries', '.libs a')
  expect(text).toContain('pdfjs-dist')
  expect(text).toContain('vitest')
  await mail.screenshotEditor('einstellungen-libraries')
})

it('zeigt Urhebervermerk und Lizenz aus dem Paket', async () => {
  const text = await showTab('about', '.legal')
  expect(text).toContain(`Version ${VERSION}`)
  expect(text).toContain('Copyright (C) 2026 Li.O.')
  expect(text).toContain('GNU GENERAL PUBLIC LICENSE')
  await mail.screenshotEditor('einstellungen-ueber')
})

// Die zwei letzten brauchen das Internet, darum nur auf Wunsch wie update-lokal
it.skipIf(!process.env.TB_UPDATE_LOCAL)('liest den veröffentlichten Change-Log', async () => {
  await showTab('changelog', '.clog')
  await expect
    .poll(() => mail.editorText('#settings-panel [role="status"]'), { timeout: 15_000 })
    .toBe('Du hast die neueste Version.')
})

it.skipIf(!process.env.TB_UPDATE_LOCAL)('erreicht im Netz nur die eigenen Releases', async () => {
  const result = await mail.editorPage<{ own: number; other: string }>(`
    const own = (await content.fetch('${RELEASES}')).status;
    const other = await content.fetch('https://api.github.com/repos/mozilla/pdf.js/releases')
      .then((response) => 'erlaubt: ' + response.status, () => 'gesperrt');
    return { own, other };
  `)
  expect(result).toEqual({ own: 200, other: 'gesperrt' })
})
