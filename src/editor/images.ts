import { formatBytes } from '../core/content/send-check'
import { insertFragment } from '../editor-module/editing/clipboard'
import { deleteRange } from '../editor-module/editing/delete-range'
import { isSamePoint, toRange } from '../editor-module/editing/selection'
import type { App } from './app'
import { attachFiles } from './attach-files'

/** Anzeigebreite eines frisch eingefügten Bilds in der Mail */
const DEFAULT_WIDTH = 600
const JPEG_QUALITY = 0.86

export interface PreparedImage {
  url: string
  width: number
  height: number
  bytes: number
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error ?? new Error('Bild nicht lesbar'))
    reader.readAsDataURL(blob)
  })
}

/**
 * Bereitet ein Bild für die Mail auf: höchstens `maxWidth` breit und in einem Format, das
 * jeder Client kennt. Kleine PNG/JPEG/GIF bleiben unverändert.
 */
export async function prepareImage(file: Blob, maxWidth: number): Promise<PreparedImage> {
  const bitmap = await createImageBitmap(file)
  const { width, height } = bitmap
  const isKnown = /^image\/(png|jpeg|gif)$/.test(file.type)
  const isTooWide = maxWidth > 0 && width > maxWidth
  if (isKnown && !isTooWide) {
    return { url: await readAsDataUrl(file), width, height, bytes: file.size }
  }
  const scale = isTooWide ? maxWidth / width : 1
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Zeichenfläche nicht verfügbar')
  context.imageSmoothingQuality = 'high'
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const isPhoto = file.type === 'image/jpeg'
  const toBlob = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, JPEG_QUALITY))
  // PNG behält Durchsichtigkeit und scharfe Kanten (Bildschirmfotos)
  const blob = (await toBlob(isPhoto ? 'image/jpeg' : 'image/png')) ?? file
  return {
    url: await readAsDataUrl(blob),
    width: canvas.width,
    height: canvas.height,
    bytes: blob.size,
  }
}

/** Fügt Bilddateien an der Cursorstelle ein. Sendet der Editor selbst, wird alles andere Anhang. */
export async function insertImages(app: App, files: readonly File[]): Promise<void> {
  const { editor, settings } = app
  if (!editor) return
  for (const file of files) {
    const isOther = file.type !== '' && !file.type.startsWith('image/')
    if (isOther && attachInstead(app, file)) continue
    try {
      const image = await prepareImage(file, settings.imageMaxWidth)
      editor.run('insertImage', (edit) => {
        if (edit.selection && !isSamePoint(edit.selection.anchor, edit.selection.focus)) {
          deleteRange(edit, toRange(edit.selection))
        }
        const element = document.createElement('img')
        element.src = image.url
        element.alt = file.name.replace(/\.\w+$/, '')
        element.style.width = `${Math.min(image.width, DEFAULT_WIDTH)}px`
        const fragment = document.createDocumentFragment()
        fragment.append(element)
        insertFragment(edit, fragment)
      })
      if (image.bytes < file.size * 0.9) {
        app.showMessage(`Bild verkleinert: ${formatBytes(file.size)} → ${formatBytes(image.bytes)}`)
      }
    } catch (error) {
      if (attachInstead(app, file)) continue
      console.error('[Mail-Editor] Bild konnte nicht eingefügt werden', error)
      app.showMessage(`«${file.name}» ist kein Bild, das sich einfügen lässt.`, true)
    }
  }
}

function attachInstead(app: App, file: File): boolean {
  if (!app.attachments) return false
  if (attachFiles(app, [file])) {
    app.showMessage(`«${file.name}» lässt sich nicht im Text zeigen und wird darum angehängt.`)
  }
  return true
}

/** Markiertes Bild: Die Markierung umfasst genau ein <img>. */
export function selectedImage(app: App): HTMLImageElement | null {
  const range = app.editor?.range
  if (!range) return null
  const { start, end } = range
  if (start.node !== end.node || end.offset !== start.offset + 1) return null
  const node = start.node.childNodes[start.offset]
  return node instanceof HTMLImageElement ? node : null
}

export function selectImage(image: HTMLImageElement): void {
  const range = new Range()
  range.selectNode(image)
  const selection = document.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}
