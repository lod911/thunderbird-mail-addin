import { type PageViewport, type PDFDocumentProxy, type RenderTask, TextLayer } from 'pdfjs-dist'
import type { RefObject, TargetedMouseEvent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import type { TextMatch } from '../../../core/attachments/text-search'
import { type LinkTarget, linkAt, linksFrom, type PdfLink } from './pdf-links'

export interface Size {
  width: number
  height: number
}

/** Mehr Bildpunkte je Seite brächten nur Speicherverbrauch */
const MAX_PIXELS = 16_000_000
/** Beim Zoomen und Ziehen erst neu zeichnen, wenn es ruhig wird */
const SETTLE_MS = 120

interface PdfPageProps {
  doc: PDFDocumentProxy
  number: number
  /** Grösse bei 100 % in PDF-Punkten, ohne die Drehung des Users */
  size: Size
  scale: number
  rotation: number
  scroller: RefObject<HTMLDivElement | null>
  onSize(number: number, size: Size): void
  matches: readonly TextMatch[]
  /** Die Fundstelle, bei der man gerade ist, falls sie auf dieser Seite liegt */
  current: TextMatch | null
  /** Ctrl+Klick auf einen Link */
  onLink(target: LinkTarget): void
}

/** Eine Seite: Bild und darüber unsichtbarer Text zum Markieren. Gezeichnet nur in Sichtnähe. */
export function PdfPage(props: PdfPageProps) {
  const { doc, number, size, scale, rotation, scroller, onSize, matches, current, onLink } = props
  const pageRef = useRef<HTMLDivElement>(null)
  const canvasHost = useRef<HTMLDivElement>(null)
  const textHost = useRef<HTMLDivElement>(null)
  const [isNear, setNear] = useState(false)
  const [text, setText] = useState<TextLayer | null>(null)
  const linkLayer = useRef<{ links: PdfLink[]; viewport: PageViewport } | null>(null)
  const [hovered, setHovered] = useState<PdfLink | null>(null)

  useEffect(() => {
    if (!pageRef.current) return
    const observer = new IntersectionObserver(
      ([entry]) => setNear(entry?.isIntersecting ?? false),
      { root: scroller.current, rootMargin: '60% 0px' },
    )
    observer.observe(pageRef.current)
    return () => observer.disconnect()
  }, [scroller])

  useEffect(() => {
    const canvases = canvasHost.current
    const texts = textHost.current
    if (!isNear || !canvases || !texts) return
    let isCurrent = true
    let task: RenderTask | null = null
    const draw = async () => {
      const page = await doc.getPage(number)
      if (!isCurrent) return
      const { width, height } = page.getViewport({ scale: 1 })
      onSize(number, { width, height })
      const viewport = page.getViewport({ scale, rotation: (page.rotate + rotation) % 360 })
      const ratio = Math.min(
        window.devicePixelRatio,
        Math.sqrt(MAX_PIXELS / (viewport.width * viewport.height)),
      )
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.floor(viewport.width * ratio))
      canvas.height = Math.max(1, Math.floor(viewport.height * ratio))
      task = page.render({ canvas, viewport, transform: [ratio, 0, 0, ratio, 0, 0] })
      await task.promise
      if (!isCurrent) return
      // Erst jetzt tauschen: Bis dahin steht das bisherige Bild da, nur gestreckt
      canvases.replaceChildren(canvas)
      const container = document.createElement('div')
      container.className = 'pdf-text'
      const layer = new TextLayer({
        textContentSource: await page.getTextContent(),
        container,
        viewport,
      })
      await layer.render()
      if (!isCurrent) return
      const end = document.createElement('div')
      end.className = 'pdf-text-end'
      container.append(end)
      texts.replaceChildren(container)
      setText(layer)
      const links = linksFrom(await page.getAnnotations())
      if (isCurrent) linkLayer.current = { links, viewport }
    }
    const timer = setTimeout(
      () => {
        draw().catch((error: unknown) => {
          if (isCurrent) console.error(`[Mail-Editor] PDF-Seite ${number} nicht gezeichnet`, error)
        })
      },
      canvases.hasChildNodes() ? SETTLE_MS : 0,
    )
    return () => {
      isCurrent = false
      clearTimeout(timer)
      task?.cancel()
      linkLayer.current = null
      setHovered(null)
    }
  }, [doc, number, isNear, scale, rotation, onSize])

  // Weit weg: Speicher freigeben
  useEffect(() => {
    if (isNear) return
    canvasHost.current?.replaceChildren()
    textHost.current?.replaceChildren()
    setText(null)
  }, [isNear])

  useEffect(() => {
    if (!text) return
    const cleanups = matches.map((match) =>
      highlight(match === current ? 'pdf-current' : 'pdf-match', rangeOf(text, match)),
    )
    return () => {
      for (const cleanup of cleanups) cleanup()
    }
  }, [text, matches, current])

  useEffect(() => {
    if (text && current) scrollIntoView(rangeOf(text, current), scroller.current)
  }, [text, current, scroller])

  // Eigene Flächen über dem Text würden das Markieren stören, darum zählt die Lage der Maus
  const linkUnder = (event: TargetedMouseEvent<HTMLDivElement>): PdfLink | null => {
    if (!linkLayer.current) return null
    const { links, viewport } = linkLayer.current
    const box = event.currentTarget.getBoundingClientRect()
    const [x, y] = viewport.convertToPdfPoint(
      ((event.clientX - box.left) / box.width) * viewport.width,
      ((event.clientY - box.top) / box.height) * viewport.height,
    )
    return linkAt(links, x, y)
  }

  const isTurned = rotation % 180 !== 0
  const width = Math.floor((isTurned ? size.height : size.width) * scale)
  const height = Math.floor((isTurned ? size.width : size.height) * scale)
  return (
    // biome-ignore lint/a11y/useSemanticElements: eine PDF-Seite ist kein <fieldset>
    // biome-ignore lint/a11y/useKeyWithClickEvents: Links öffnen nur mit Ctrl+Klick
    <div
      ref={pageRef}
      class={hovered ? 'pdf-page on-link' : 'pdf-page'}
      title={hovered ? hintFor(hovered.target) : undefined}
      onMouseMove={(event) => setHovered(linkUnder(event))}
      onMouseLeave={() => setHovered(null)}
      onClick={(event) => {
        const link = event.ctrlKey ? linkUnder(event) : null
        if (!link) return
        event.preventDefault()
        onLink(link.target)
      }}
      data-page={number}
      aria-label={`Seite ${number}`}
      role="group"
      style={{ width: `${width}px`, height: `${height}px`, '--total-scale-factor': scale }}
    >
      <div ref={canvasHost} class="pdf-canvas" />
      <div
        ref={textHost}
        // Sonst springt die Markierung ans Seitenende, sobald man zwischen die Zeilen kommt
        onPointerDown={(event) => event.currentTarget.classList.add('selecting')}
        onPointerUp={(event) => event.currentTarget.classList.remove('selecting')}
      />
    </div>
  )
}

/** Zeigt die wirkliche Adresse: Der Text im PDF kann etwas anderes vorgeben. */
function hintFor(target: LinkTarget): string {
  return 'url' in target
    ? `${target.url}\nCtrl+Klick öffnet den Link`
    : 'Ctrl+Klick springt zur verlinkten Seite'
}

function rangeOf({ textDivs }: TextLayer, { start, end }: TextMatch): Range {
  const range = new Range()
  const place = ({ item, offset }: TextMatch['start'], set: 'setStart' | 'setEnd') => {
    const node = textDivs[item]?.firstChild
    if (node) range[set](node, Math.min(offset, node.textContent?.length ?? 0))
  }
  place(start, 'setStart')
  place(end, 'setEnd')
  return range
}

/** Hebt eine Stelle hervor, ohne den Text der Seite zu verändern. */
function highlight(name: string, range: Range): () => void {
  const known = CSS.highlights.get(name)
  const ranges = known ?? new Highlight()
  if (!known) CSS.highlights.set(name, ranges)
  ranges.add(range)
  return () => ranges.delete(range)
}

function scrollIntoView(range: Range, scroller: HTMLElement | null): void {
  if (!scroller) return
  const target = range.getBoundingClientRect()
  const view = scroller.getBoundingClientRect()
  if (target.top < view.top || target.bottom > view.bottom) {
    scroller.scrollTop += target.top - view.top - view.height / 3
  }
  if (target.left < view.left || target.right > view.right) {
    scroller.scrollLeft += target.left - view.left - view.width / 3
  }
}
