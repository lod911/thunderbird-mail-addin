import type { PDFDocumentProxy } from 'pdfjs-dist'

/** Name des unsichtbaren Rahmens; das Experiment findet ihn daran */
export const PRINT_FRAME = 'mail-editor-druck'

/** 200 Punkte je Zoll: Text ist scharf, und auch lange PDF passen in den Speicher */
const PRINT_SCALE = 200 / 72

/**
 * Zeichnet alle Seiten in einen unsichtbaren Rahmen, den Thunderbird dann druckt. Liefert, womit
 * man ihn wieder entfernt. Bricht mit `signal` ab.
 */
export async function preparePrint(
  doc: PDFDocumentProxy,
  rotation: number,
  onPage: (page: number) => void,
  signal: AbortSignal,
): Promise<() => void> {
  const frame = document.createElement('iframe')
  frame.name = PRINT_FRAME
  frame.className = 'pdf-print-frame'
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  document.body.append(frame)
  const urls: string[] = []
  const remove = () => {
    frame.remove()
    for (const url of urls) URL.revokeObjectURL(url)
  }
  try {
    const target = frame.contentDocument
    if (!target) throw new Error('Rahmen zum Drucken fehlt')
    for (let number = 1; number <= doc.numPages; number++) {
      onPage(number)
      const page = await doc.getPage(number)
      const options = { rotation: (page.rotate + rotation) % 360 }
      if (number === 1) addPrintStyle(target, page.getViewport({ ...options, scale: 1 }))
      const viewport = page.getViewport({ ...options, scale: PRINT_SCALE })
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(viewport.width)
      canvas.height = Math.floor(viewport.height)
      await page.render({ canvas, viewport, intent: 'print' }).promise
      signal.throwIfAborted()
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.92),
      )
      if (!blob) throw new Error(`Seite ${number} liess sich nicht zeichnen`)
      const url = URL.createObjectURL(blob)
      urls.push(url)
      const image = target.createElement('img')
      image.src = url
      await image.decode()
      signal.throwIfAborted()
      const sheet = target.createElement('div')
      sheet.append(image)
      target.body.append(sheet)
    }
    target.title = document.title
    return remove
  } catch (error) {
    remove()
    throw error
  }
}

/** Ein Blatt je Seite, so gross wie die erste Seite des PDF. */
function addPrintStyle(target: Document, { width, height }: { width: number; height: number }) {
  const style = target.createElement('style')
  style.textContent = `
    @page { size: ${width}pt ${height}pt; margin: 0; }
    html, body { height: 100%; margin: 0; }
    div { display: flex; align-items: center; justify-content: center; height: 100%; break-after: page; break-inside: avoid; }
    div:last-child { break-after: auto; }
    img { max-width: 100%; max-height: 100%; }
  `
  target.head.append(style)
}
