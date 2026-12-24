// S8.4 im echten Thunderbird: Die Betrachter für Text, CSV, Mail, ZIP, Kalender und Kontakt laden
// aus dem Paket nach und zeigen den Inhalt, unter der wirklichen CSP.
import { zipSync } from 'fflate'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient

const CSV = [
  'Artikel;Beschreibung;Menge;Preis;Lieferdatum',
  ...Array.from(
    { length: 40 },
    (_, row) => `A-${100 + row};"Stift, Farbe ${row}; fein";${row * 3};${row},50;24.12.2026`,
  ),
  'A-999;Ohne Preis',
].join('\r\n')

const FILES = [
  { name: 'preise.csv', content: Buffer.from(CSV) },
  { name: 'notiz.txt', content: Buffer.from('Grüsse aus Bern\nZweite Zeile') },
  {
    name: 'anfrage.eml',
    content: Buffer.from(
      'From: Anna <anna@example.com>\r\nTo: ben@example.com\r\nSubject: Anfrage\r\nContent-Type: text/html\r\n\r\n<p>Guten Tag</p><script>x</script>',
    ),
  },
  {
    name: 'paket.zip',
    content: Buffer.from(zipSync({ 'Pläne/haus.pdf': new Uint8Array(5000) })),
  },
  {
    name: 'sitzung.ics',
    content: Buffer.from(
      'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Sitzung\r\nDTSTART:20261224T140000\r\nLOCATION:Bern\r\nEND:VEVENT\r\nEND:VCALENDAR',
    ),
  },
  {
    name: 'anna.vcf',
    content: Buffer.from('BEGIN:VCARD\r\nFN:Anna Muster\r\nTEL:031 000 00 00\r\nEND:VCARD'),
  },
]

beforeAll(async () => {
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.addDefaultAccount()
  await mail.importMail('mit-anhaengen.eml', 'Testmails')
  // «Nur Editor» ist der Standard; so läuft der Test auch mit `build:no-experiment`
  await mail.showMail('mit-anhaengen@example.com')
  await mail.pressCtrlInMain('r')
  expect(await mail.waitForEditor()).toBe(1)
  await mail.chooseAttachments(FILES)
})
afterAll(async () => {
  await tb?.stop()
})

/** Klickt den Anhang an und liefert den Text des Bereichs, sobald `selector` darin steht. */
const show = (name: string, selector: string) =>
  mail.editorPage<string>(`
    const doc = content.document;
    [...doc.querySelectorAll('.attachment-open')].find((button) =>
      button.querySelector('.attachment-name').textContent === ${JSON.stringify(name)}).click();
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const found = doc.querySelector('.side-pane ' + ${JSON.stringify(selector)});
      if (found) return found.textContent;
    }
    throw new Error('Keine Vorschau: ' + doc.querySelector('.side-pane')?.textContent);
  `)

it('zeigt jeden Dateityp mit dem passenden Betrachter', async () => {
  expect(await show('notiz.txt', '.preview-text')).toBe('Grüsse aus Bern\nZweite Zeile')
  expect(await show('anfrage.eml', '.preview-mail')).toBe('Guten Tag')
  expect(await show('paket.zip', '.zip-table')).toContain('Pläne/haus.pdf')
  await mail.screenshotEditor('vorschau-zip')
  expect(await show('sitzung.ics', '.preview-card')).toContain('24.12.2026 14:00')
  expect(await show('anna.vcf', '.preview-card')).toContain('Anna Muster')
  expect(await show('preise.csv', '.csv-table')).toContain('Stift, Farbe 1; fein')
  await mail.screenshotEditor('vorschau-csv-tabelle')
})

it('färbt CSV auf Wunsch spaltenweise ein', async () => {
  const text = await mail.editorPage<string>(`
    const doc = content.document;
    doc.querySelector('.side-pane [data-csv="text"]').click();
    await new Promise((r) => setTimeout(r, 300));
    return doc.querySelector('.csv-text').children[1].textContent;
  `)
  expect(text).toBe('A-100;"Stift, Farbe 0; fein";0;0,50;24.12.2026')
  await mail.screenshotEditor('vorschau-csv-farbig')
})
