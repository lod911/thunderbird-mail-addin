// Vorschau für Text, CSV, Mail, ZIP, Kalender und Kontakt (S8.4)
import { zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { closeApp, nextFrame } from '../../../tests/support/app'
import { attachmentEntry, openWithFiles } from '../../../tests/support/attachments'

const pane = () => document.querySelector('.side-pane') as HTMLElement
const find = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const element = pane()?.querySelector<T>(selector)
  if (!element) throw new Error(`Nicht gefunden: ${selector}`)
  return element
}

/** Öffnet die Vorschau und wartet auf den Betrachter. */
async function show(content: BlobPart, name: string, selector = '.preview-note, .preview-text') {
  const opened = await openWithFiles([new File([content], name)])
  await userEvent.click(attachmentEntry(name))
  await vi.waitFor(() => {
    expect(pane()?.querySelector(selector)).not.toBeNull()
    expect(pane().textContent).not.toContain('Wird geladen')
  })
  return opened
}

beforeEach(async () => {
  await page.viewport(1100, 700)
})
afterEach(closeApp)

describe('Text', () => {
  it('zeigt Text mit erkanntem Zeichensatz; HTML darin bleibt Text', async () => {
    const latin = new Uint8Array([0x47, 0x72, 0xfc, 0x73, 0x73, 0x65, 0x20])
    await show(new Blob([latin, '<img src=x>']), 'notiz.txt')
    expect(find('.preview-text').textContent).toBe('Grüsse <img src=x>')
    expect(pane().querySelector('.preview-text img')).toBeNull()
    expect(pane().textContent).toContain('Windows-1252')
  })

  it('kürzt sehr lange Dateien und sagt es', async () => {
    await show('Zeile\n'.repeat(250_000), 'lang.log')
    expect(find('.preview-text').textContent).toHaveLength(1_000_000)
    expect(pane().textContent).toContain('Gekürzt')
    expect(pane().textContent).toContain('1.0 MB von 1.5 MB')
  })

  it('zeigt Binärdaten nicht, auch wenn die Endung Text verspricht', async () => {
    await show(new Uint8Array([0x4d, 0x5a, 0, 1, 2, 3, 0, 0]), 'daten.txt')
    expect(find('.preview-note').textContent).toContain('Binärdaten')
  })
})

describe('CSV', () => {
  const CSV = 'Artikel;Preis;Notiz\r\nStift;1,20;"rot; blau"\r\nHeft;3,50\r\nBuch;12;neu\r\n'
  const options = { selector: '.csv-table' }

  it('zeigt eine Tabelle mit Kopfzeile und meldet abweichende Zeilen', async () => {
    await show(CSV, 'preise.csv', options.selector)
    const rows = [...pane().querySelectorAll('tbody tr')].map((row) =>
      [...row.querySelectorAll('td')].map((cell) => cell.textContent),
    )
    expect(rows).toEqual([
      ['Stift', '1,20', 'rot; blau'],
      ['Heft', '3,50'],
      ['Buch', '12', 'neu'],
    ])
    expect(find('.csv-delimiter').textContent).toContain('Erkannt: Semikolon')
    expect(find('.csv-place').textContent).toBe('3 Zeilen, 3 Spalten')
    expect(find('.csv-uneven').textContent).toContain('1 Zeile hat nicht 3 Spalten')
    expect(find('.csv-uneven button').textContent).toBe('Zeile 3 (2)')
    // Die Kopfzeile bleibt beim Blättern stehen
    expect(getComputedStyle(find('thead th')).position).toBe('sticky')
  })

  it('schaltet auf Text mit einer Farbe je Spalte um und nennt die Spalte beim Zeigen', async () => {
    await show(CSV, 'preise.csv', options.selector)
    await userEvent.click(find('[data-csv="text"]'))
    await nextFrame()

    expect([...find('.csv-text').children].map((row) => row.textContent)).toEqual([
      'Artikel;Preis;Notiz',
      'Stift;1,20;"rot; blau"',
      'Heft;3,50',
      'Buch;12;neu',
    ])
    const colorAt = (line: number, column: number) =>
      getComputedStyle(find(`[data-line="${line}"] [data-column="${column}"]`)).color
    expect(colorAt(1, 1)).toBe(colorAt(4, 1))
    expect(new Set([colorAt(1, 0), colorAt(1, 1), colorAt(1, 2)]).size).toBe(3)

    await userEvent.hover(find('[data-line="4"] [data-column="1"]'))
    expect(find('.csv-place').textContent).toBe('Spalte 2 «Preis», Zeile 4')

    await userEvent.click(find('[data-csv="table"]'))
    await nextFrame()
    await userEvent.hover(find('[data-line="2"] [data-column="2"]'))
    expect(find('.csv-place').textContent).toBe('Spalte 3 «Notiz», Zeile 2')
  })

  it('nimmt auf Wunsch ein anderes Trennzeichen', async () => {
    await show(CSV, 'preise.csv', options.selector)
    await userEvent.selectOptions(find('.csv-delimiter'), 'Komma')
    await nextFrame()
    expect(find('tbody tr td').textContent).toBe('Stift;1')
  })

  it('zeigt lange Dateien in Schritten und springt zu gemeldeten Zeilen', async () => {
    const lines = Array.from({ length: 1200 }, (_, index) => `${index},b`)
    lines[1000] = 'allein'
    await show(`x,y\n${lines.join('\n')}`, 'lang.csv', options.selector)
    expect(pane().querySelectorAll('tbody tr')).toHaveLength(500)

    await userEvent.click(find('.csv-uneven button'))
    await vi.waitFor(() => {
      const row = find('[data-line="1002"]').getBoundingClientRect()
      const body = find('.csv-body').getBoundingClientRect()
      expect(row.top).toBeGreaterThan(body.top)
      expect(row.bottom).toBeLessThan(body.bottom)
    })
  })
})

describe('Mail', () => {
  it('zeigt Kopf, reinen Text und Anhänge; Skript und Zählpixel bleiben wirkungslos', async () => {
    const ran = vi.fn()
    Object.assign(window, { ran })
    const pixel = `${location.origin}/pixel-${Date.now()}.png`
    const eml = [
      'From: Anna <anna@example.com>',
      'To: ben@example.com',
      'Subject: Offerte',
      'Date: Tue, 22 Dec 2026 08:30:00 +0100',
      'Content-Type: multipart/mixed; boundary=x',
      '',
      '--x',
      'Content-Type: text/html',
      '',
      `<p>Guten Tag</p><script>ran()</script><img src="${pixel}" onerror="ran()">`,
      '--x',
      'Content-Disposition: attachment; filename=setup.exe',
      '',
      'MZ',
      '--x--',
    ].join('\r\n')
    await show(eml, 'mail.eml', '.preview-mail')

    expect(find('.preview-fields').textContent).toContain('Anna <anna@example.com>')
    expect(find('.preview-mail').textContent).toBe('Guten Tag')
    expect(find('.preview-list').textContent).toContain('setup.exe')
    expect(find('.preview-danger').textContent).toBe('Programm')
    expect(pane().querySelector('.preview-body img, .preview-body iframe')).toBeNull()
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(ran).not.toHaveBeenCalled()
    expect(performance.getEntriesByName(pixel)).toEqual([])
  })
})

describe('ZIP', () => {
  it('listet den Inhalt, ohne etwas zu entpacken', async () => {
    const files = { 'Bilder/': new Uint8Array(), 'Bilder/a.png': new Uint8Array(2000) }
    const zip = zipSync({ ...files, 'start.bat': new Uint8Array(3) })
    await show(new Uint8Array(zip), 'paket.zip', '.zip-table')
    const names = [...pane().querySelectorAll('.zip-table tr')].map((row) => row.textContent)
    expect(names).toEqual(['Bilder/a.png2 KB', 'start.batProgramm1 KB'])
    expect(pane().textContent).toContain('2 Dateien, entpackt 2 KB')
  })

  it('meldet ein beschädigtes ZIP', async () => {
    await show('PK kaputt', 'paket.zip')
    expect(find('.preview-note').textContent).toContain('beschädigt')
  })
})

describe('Kalender und Kontakt', () => {
  it('zeigt einen Termin und einen Kontakt als Text', async () => {
    await show(
      'BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:Sitzung <b>\nDTSTART:20261224T140000\nLOCATION:Bern\nEND:VEVENT\nEND:VCALENDAR',
      'termin.ics',
      '.preview-card',
    )
    expect(find('.preview-card h2').textContent).toBe('Sitzung <b>')
    expect(find('.preview-fields').textContent).toBe('Beginn24.12.2026 14:00OrtBern')

    await show('BEGIN:VCARD\nFN:Anna Muster\nTEL:031\nEND:VCARD', 'anna.vcf', '.preview-card')
    expect(find('.preview-card').textContent).toBe('Anna MusterTelefon031')
  })

  it('zeigt sie nicht, wenn base64 darin steckt', async () => {
    await show('BEGIN:VCARD\nFN:Anna\nPHOTO;ENCODING=b:QUJD\nEND:VCARD', 'anna.vcf')
    expect(find('.preview-note').textContent).toContain('eingebettete Daten')
    expect(pane().textContent).not.toContain('QUJD')
  })
})

describe('Ohne Vorschau', () => {
  it('gilt für Office, HTML, Audio und Video', async () => {
    const names = ['a.docx', 'b.xlsx', 'c.pptx', 'd.html', 'e.mp3', 'f.mp4']
    await openWithFiles(names.map((name) => new File(['x'], name)))
    for (const name of names) {
      await userEvent.click(attachmentEntry(name))
      await vi.waitFor(() => {
        expect(pane().getAttribute('aria-label')).toContain(name)
        expect(pane().textContent).toContain('keine Vorschau')
      })
    }
  })
})
