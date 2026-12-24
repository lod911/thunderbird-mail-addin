// Eigener PDF-Betrachter (S8.3)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import protectedPdf from '../../../../tests/fixtures/pdf/geschuetzt.pdf?url'
import specialPdf from '../../../../tests/fixtures/pdf/jpx-und-symbole.pdf?url'
import { closeApp, nextFrame } from '../../../../tests/support/app'
import { attachmentEntry, openWithFiles } from '../../../../tests/support/attachments'
import { makePdf } from '../../../../tests/support/pdf'
import { PRINT_FRAME } from './print-pdf'

const pdfFile = (content: BlobPart, name = 'plan.pdf') =>
  new File([content], name, { type: 'application/pdf' })
const fromFixture = async (url: string) => pdfFile(await (await fetch(url)).arrayBuffer())

const THREE_PAGES = makePdf([
  ['Offerte 2026', 'Zeile zwei'],
  ['Zweite Seite', 'Die Offerte gilt', 'dreissig Tage'],
  ['Schluss'],
])

const pane = () => document.querySelector('.side-pane') as HTMLElement
const find = <T extends Element = HTMLElement>(selector: string): T => {
  const element = pane()?.querySelector<T>(selector)
  if (!element) throw new Error(`Nicht gefunden: ${selector}`)
  return element
}
const button = (label: string) => find<HTMLButtonElement>(`button[aria-label="${label}"]`)
const pageText = (number: number) =>
  vi.waitFor(() => find(`[data-page="${number}"] .pdf-text`).textContent)
const canvasOf = (number: number) =>
  vi.waitFor(() => find<HTMLCanvasElement>(`[data-page="${number}"] canvas`), { timeout: 5000 })

/** Bildpunkt einer Seite, Lage in Bruchteilen */
const pixel = (canvas: HTMLCanvasElement, x: number, y: number) => [
  ...(canvas
    .getContext('2d')
    ?.getImageData(Math.floor(x * canvas.width), Math.floor(y * canvas.height), 1, 1).data ?? []),
]

async function openPdf(file: File, options = {}) {
  const opened = await openWithFiles([file], options)
  await userEvent.click(attachmentEntry(file.name))
  return opened
}
async function openThreePages() {
  const opened = await openPdf(pdfFile(THREE_PAGES))
  await canvasOf(1)
  await pageText(1)
  return opened
}

beforeEach(async () => {
  await page.viewport(1100, 700)
})
afterEach(() => {
  closeApp()
  vi.restoreAllMocks()
})

describe('Lesen', () => {
  it('zeigt die Seiten mit Text, den man markieren und kopieren kann', async () => {
    await openThreePages()

    expect(pane().querySelectorAll('.pdf-page')).toHaveLength(3)
    expect(find('.pdf-number').textContent).toContain('/ 3')
    expect(await pageText(1)).toContain('Offerte 2026')

    // Der unsichtbare Text liegt genau über dem gezeichneten
    const span = [...pane().querySelectorAll('.pdf-text span')].find(
      (element) => element.textContent === 'Offerte 2026',
    ) as HTMLElement
    const box = span.getBoundingClientRect()
    const sheet = find('[data-page="1"]').getBoundingClientRect()
    expect((box.left - sheet.left) / sheet.width).toBeCloseTo(60 / 595, 1)
    expect((box.top - sheet.top) / sheet.height).toBeCloseTo(62 / 842, 1)

    getSelection()?.selectAllChildren(span)
    expect(getSelection()?.toString()).toBe('Offerte 2026')
  })

  it('blättert mit Knöpfen und Seitenzahl', async () => {
    await openThreePages()
    const number = find<HTMLInputElement>('.pdf-number input')
    expect(button('Vorherige Seite').disabled).toBe(true)

    await userEvent.click(button('Nächste Seite'))
    await vi.waitFor(() => expect(number.value).toBe('2'))
    expect(await pageText(2)).toContain('Zweite Seite')

    await userEvent.fill(number, '3')
    await userEvent.keyboard('{Enter}')
    await vi.waitFor(() => expect(button('Nächste Seite').disabled).toBe(true))

    // Unsinn ändert nichts
    await userEvent.fill(number, 'abc')
    await userEvent.keyboard('{Enter}')
    expect(number.value).toBe('3')
  })

  it('vergrössert mit Knopf, Auswahl und Tasten und bleibt dabei auf der Seite', async () => {
    await openThreePages()
    await userEvent.click(button('Nächste Seite'))
    const number = find<HTMLInputElement>('.pdf-number input')
    await vi.waitFor(() => expect(number.value).toBe('2'))
    const width = () => find('[data-page="2"]').getBoundingClientRect().width
    const fit = width()

    await userEvent.selectOptions(find<HTMLSelectElement>('.pdf-zoom'), '200')
    await nextFrame()
    expect(width()).toBeCloseTo((595 * 2 * 96) / 72, -1)
    expect(number.value).toBe('2')

    find<HTMLElement>('.pdf-pages').focus()
    await userEvent.keyboard('{Control>}-{/Control}')
    await vi.waitFor(() => expect(find<HTMLSelectElement>('.pdf-zoom').value).toBe('150'))
    await userEvent.keyboard('{Control>}0{/Control}')
    await vi.waitFor(() => expect(width()).toBeCloseTo(fit, 0))

    await userEvent.selectOptions(find<HTMLSelectElement>('.pdf-zoom'), 'page')
    await nextFrame()
    expect(find('[data-page="2"]').getBoundingClientRect().height).toBeLessThanOrEqual(
      find('.pdf-pages').clientHeight,
    )
  })

  it('dreht die Ansicht samt Text', async () => {
    await openThreePages()
    const before = find('[data-page="1"]').getBoundingClientRect()
    expect(before.height).toBeGreaterThan(before.width)

    await userEvent.click(button('Drehen'))
    await vi.waitFor(() => expect(find('.pdf-text').getAttribute('data-main-rotation')).toBe('90'))
    const after = find('[data-page="1"]').getBoundingClientRect()
    expect(after.width).toBeGreaterThan(after.height)
    const text = find('.pdf-text').getBoundingClientRect()
    expect(text.left).toBeCloseTo(after.left, -1)
    expect(text.top).toBeCloseTo(after.top, -1)
    expect(text.width).toBeCloseTo(after.width, -1)
  })

  it('zeichnet nur Seiten in der Nähe und gibt die übrigen frei', async () => {
    const pages = Array.from({ length: 30 }, (_, index) => [`Blatt ${index + 1}`])
    await openPdf(pdfFile(makePdf(pages)))
    await canvasOf(1)
    expect(pane().querySelectorAll('.pdf-page canvas').length).toBeLessThan(6)

    const number = find<HTMLInputElement>('.pdf-number input')
    await userEvent.fill(number, '30')
    await userEvent.keyboard('{Enter}')
    await canvasOf(30)
    expect(await pageText(30)).toContain('Blatt 30')
    expect(pane().querySelector('[data-page="1"] canvas')).toBeNull()
  })

  it('kann JPEG 2000 und nicht eingebettete Symbole, ohne WebAssembly', async () => {
    await openPdf(await fromFixture(specialPdf))
    const canvas = await canvasOf(1)
    // Bild von x 100 bis 300, y 500 bis 700 (von unten)
    const [red = 0, green = 255] = pixel(canvas, 200 / 595, 1 - 600 / 842)
    expect(red).toBeGreaterThan(150)
    expect(green).toBeLessThan(80)
    // Häkchen aus ZapfDingbats: irgendwo im Feld ist es dunkel
    const context = canvas.getContext('2d') as CanvasRenderingContext2D
    const at = (value: number, whole: number, length: number) =>
      Math.floor((value / whole) * length)
    const { data } = context.getImageData(
      at(100, 595, canvas.width),
      at(842 - 360, 842, canvas.height),
      at(70, 595, canvas.width),
      at(60, 842, canvas.height),
    )
    expect(data.filter((value, index) => index % 4 === 0 && value < 80).length).toBeGreaterThan(50)
  })
})

describe('Suchen', () => {
  it('findet im ganzen PDF, zählt und springt von Stelle zu Stelle', async () => {
    await openThreePages()
    find<HTMLElement>('.pdf-pages').focus()
    await userEvent.keyboard('{Control>}f{/Control}')
    const input = await vi.waitFor(() => find<HTMLInputElement>('.pdf-search input'))
    await vi.waitFor(() => expect(document.activeElement).toBe(input))

    await userEvent.keyboard('offerte')
    const status = () => find('.pdf-search [role="status"]').textContent
    await vi.waitFor(() => expect(status()).toBe('1 von 2'))
    await vi.waitFor(() => expect(CSS.highlights.get('pdf-current')?.size).toBe(1))
    expect([...(CSS.highlights.get('pdf-current') ?? [])].join('')).toBe('Offerte')

    await userEvent.keyboard('{Enter}')
    await vi.waitFor(() => expect(status()).toBe('2 von 2'))
    await vi.waitFor(() => expect(find<HTMLInputElement>('.pdf-number input').value).toBe('2'))
    // Nach der letzten Stelle geht es vorn weiter
    await userEvent.keyboard('{Enter}')
    await vi.waitFor(() => expect(status()).toBe('1 von 2'))

    // Über das Zeilenende hinweg
    await userEvent.fill(input, 'gilt dreissig')
    await vi.waitFor(() => expect(status()).toBe('1 von 1'))
    await userEvent.fill(input, 'gibt es nicht')
    await vi.waitFor(() => expect(status()).toBe('Nichts gefunden'))

    // Escape schliesst zuerst die Suche, dann den Bereich
    await userEvent.keyboard('{Escape}')
    await nextFrame()
    expect(pane().querySelector('.pdf-search')).toBeNull()
    expect(CSS.highlights.get('pdf-match')?.size ?? 0).toBe(0)
    await userEvent.keyboard('{Escape}')
    await nextFrame()
    expect(pane()).toBeNull()
  })
})

describe('Links', () => {
  const LINKS = makePdf([['Webseite', 'Kapitel', 'Mail'], ['Zweite Seite'], ['Schluss']], {
    links: [
      { rect: [55, 755, 300, 785], to: 'https://beispiel.test/seite' },
      { rect: [55, 725, 300, 754], to: 3 },
      { rect: [55, 695, 300, 724], to: 'mailto:ben@beispiel.test' },
      // Umbrochen: hinten auf der einen, vorn auf der nächsten Zeile
      {
        rect: [55, 500, 500, 560],
        quads: [300, 560, 500, 560, 300, 530, 500, 530, 55, 530, 200, 530, 55, 500, 200, 500],
        to: 'https://beispiel.test/umbruch',
      },
    ],
  })
  const sheet = () => find('[data-page="1"]')
  /** Lage in PDF-Punkten (von links unten) → Stelle auf dem Bildschirm */
  const mouse = (type: string, x: number, y: number, init: MouseEventInit = {}) => {
    const box = sheet().getBoundingClientRect()
    const clientX = box.left + (x / 595) * box.width
    const clientY = box.top + (1 - y / 842) * box.height
    const target = document.elementFromPoint(clientX, clientY) ?? sheet()
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY, ...init }))
  }
  const hintAt = async (x: number, y: number) => {
    mouse('mousemove', x, y)
    await nextFrame()
    return sheet().title
  }
  const open = async () => {
    const opened = await openPdf(pdfFile(LINKS))
    await canvasOf(1)
    await vi.waitFor(async () => expect(await hintAt(100, 770)).not.toBe(''))
    return opened
  }

  it('nennt beim Zeigen die Adresse und öffnet sie nur mit Ctrl+Klick', async () => {
    const { services } = await open()
    expect(await hintAt(100, 770)).toBe('https://beispiel.test/seite\nCtrl+Klick öffnet den Link')
    const span = find('[data-page="1"] .pdf-text span')
    expect(getComputedStyle(span).cursor).toBe('pointer')

    mouse('click', 100, 770)
    expect(services.openLink).not.toHaveBeenCalled()
    mouse('click', 100, 770, { ctrlKey: true })
    expect(services.openLink).toHaveBeenCalledExactlyOnceWith('https://beispiel.test/seite')

    expect(await hintAt(450, 300)).toBe('')
    expect(getComputedStyle(span).cursor).toBe('text')
    mouse('click', 450, 300, { ctrlKey: true })
    expect(services.openLink).toHaveBeenCalledOnce()
  })

  it('springt zu einer Seite im selben PDF', async () => {
    const { services } = await open()
    expect(await hintAt(100, 740)).toBe('Ctrl+Klick springt zur verlinkten Seite')
    mouse('click', 100, 740, { ctrlKey: true })
    await vi.waitFor(() => expect(find<HTMLInputElement>('.pdf-number input').value).toBe('3'))
    expect(services.openLink).not.toHaveBeenCalled()
  })

  it('verspricht nichts bei Adressen, die Thunderbird nicht öffnet', async () => {
    const { services } = await open()
    expect(await hintAt(100, 710)).toBe('')
    mouse('click', 100, 710, { ctrlKey: true })
    expect(services.openLink).not.toHaveBeenCalled()
  })

  it('trifft bei einem umbrochenen Link nur dessen Zeilen', async () => {
    await open()
    expect(await hintAt(400, 545)).toContain('/umbruch')
    expect(await hintAt(100, 515)).toContain('/umbruch')
    expect(await hintAt(100, 545)).toBe('')
    expect(await hintAt(400, 515)).toBe('')
  })

  it('findet den Link auch in der gedrehten Ansicht', async () => {
    const { services } = await open()
    await userEvent.click(button('Drehen'))
    await vi.waitFor(async () => {
      const box = sheet().getBoundingClientRect()
      expect(box.width).toBeGreaterThan(box.height)
      // Nach rechts gedreht: oben ist rechts, links ist oben
      const init = {
        bubbles: true,
        ctrlKey: true,
        clientX: box.left + (770 / 842) * box.width,
        clientY: box.top + (100 / 595) * box.height,
      }
      sheet().dispatchEvent(new MouseEvent('click', init))
      expect(services.openLink).toHaveBeenCalledWith('https://beispiel.test/seite')
    })
  })
})

describe('Geschützt oder defekt', () => {
  it('fragt nach dem Passwort und sagt, wenn es nicht stimmt', async () => {
    await openPdf(await fromFixture(protectedPdf))
    const input = await vi.waitFor(() => find<HTMLInputElement>('.pdf-password input'))

    await userEvent.fill(input, 'falsch')
    await userEvent.keyboard('{Enter}')
    await vi.waitFor(() => expect(pane().textContent).toContain('Passwort stimmt nicht'))

    await userEvent.fill(find<HTMLInputElement>('.pdf-password input'), 'geheim')
    await userEvent.keyboard('{Enter}')
    await canvasOf(1)
    expect((await pageText(1))?.replaceAll(' ', '')).toContain('VertraulichBeispiel')
  })

  it('meldet ein defektes PDF; öffnen lässt es sich trotzdem', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await openPdf(pdfFile('%PDF-1.4\n%Beispiel\n'))
    await vi.waitFor(() => expect(pane().textContent).toContain('beschädigt'))
    expect(find('.open-external')).not.toBeNull()
  })
})

describe('Drucken und Speichern', () => {
  it('druckt alle Seiten über einen eigenen Rahmen', async () => {
    const opened = await openWithFiles([pdfFile(THREE_PAGES)])
    const printed: { pages: number; size: string }[] = []
    opened.services.printFrame = vi.fn(async (name: string) => {
      const frame = document.querySelector<HTMLIFrameElement>(`iframe[name="${name}"]`)
      const images = [...(frame?.contentDocument?.images ?? [])]
      printed.push({
        pages: images.filter(({ complete, naturalWidth }) => complete && naturalWidth > 0).length,
        size: frame?.contentDocument?.querySelector('style')?.textContent ?? '',
      })
    })
    await userEvent.click(attachmentEntry('plan.pdf'))
    await canvasOf(1)

    await userEvent.click(button('Drucken'))
    await vi.waitFor(() => expect(printed).toHaveLength(1), { timeout: 10_000 })
    expect(printed[0]?.pages).toBe(3)
    expect(printed[0]?.size).toContain('size: 595pt 842pt')

    // Mit dem Bereich verschwindet auch der Rahmen
    await userEvent.click(find('.close-pane'))
    await nextFrame()
    expect(document.querySelector(`iframe[name="${PRINT_FRAME}"]`)).toBeNull()
  })

  it('bietet Drucken und Speichern nur an, wo Thunderbird es kann', async () => {
    await openThreePages()
    expect(pane().querySelector('.pdf-print')).toBeNull()
    expect(pane().querySelector('.save-attachment')).toBeNull()
  })

  it('speichert eine Kopie und sagt es', async () => {
    const opened = await openWithFiles([pdfFile(THREE_PAGES)])
    opened.services.saveAttachment = vi.fn(async () => true)
    await userEvent.click(attachmentEntry('plan.pdf'))

    await userEvent.click(find('.save-attachment'))
    await vi.waitFor(() =>
      expect(opened.app.view.message?.text).toBe('«plan.pdf» ist gespeichert.'),
    )
    expect(vi.mocked(opened.services.saveAttachment).mock.calls[0]?.[0].name).toBe('plan.pdf')
  })
})
