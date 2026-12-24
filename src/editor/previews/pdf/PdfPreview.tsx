import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { TargetedKeyboardEvent } from 'preact'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { TextMatch } from '../../../core/attachments/text-search'
import { Icon } from '../../ui/Icon'
import type { PreviewProps } from '../viewers'
import { PdfPage, type Size } from './PdfPage'
import { openPdf } from './pdf-library'
import { type LinkTarget, pageOf } from './pdf-links'
import { usePdfSearch } from './pdf-search'
import { PRINT_FRAME, preparePrint } from './print-pdf'
import './pdf.css'

type State =
  | { kind: 'loading' }
  | { kind: 'password'; isWrong: boolean }
  | { kind: 'broken' }
  | { kind: 'ready'; doc: PDFDocumentProxy; size: Size }

/** `code` von pdf.js: Das eingegebene Passwort stimmt nicht */
const INCORRECT_PASSWORD = 2

/** Eigener PDF-Betrachter (S8.3): lesen, suchen, kopieren, drehen, drucken. */
export default function PdfPreview({ file, app }: PreviewProps) {
  const [password, setPassword] = useState<string>()
  const [state, setState] = useState<State>({ kind: 'loading' })

  useEffect(() => {
    let isCurrent = true
    let task: ReturnType<typeof openPdf> | null = null
    const open = async () => {
      const data = await file.arrayBuffer()
      if (!isCurrent) return
      task = openPdf(data, password)
      const doc = await task.promise
      const { width, height } = (await doc.getPage(1)).getViewport({ scale: 1 })
      if (isCurrent) setState({ kind: 'ready', doc, size: { width, height } })
    }
    open().catch((error: { name?: string; code?: number }) => {
      if (!isCurrent) return
      if (error.name === 'PasswordException') {
        setState({ kind: 'password', isWrong: error.code === INCORRECT_PASSWORD })
        return
      }
      console.error('[Mail-Editor] PDF nicht lesbar', error)
      setState({ kind: 'broken' })
    })
    return () => {
      isCurrent = false
      void task?.destroy()
    }
  }, [file, password])

  switch (state.kind) {
    case 'loading':
      return (
        <p class="preview-note" role="status">
          PDF wird geöffnet …
        </p>
      )
    case 'broken':
      return (
        <p class="preview-note">
          Dieses PDF ist beschädigt oder unvollständig und lässt sich hier nicht anzeigen. Mit
          «Öffnen» versuchst du es im Programm von Windows.
        </p>
      )
    case 'password':
      return <PasswordForm isWrong={state.isWrong} onSubmit={setPassword} />
    case 'ready':
      return <PdfView app={app} doc={state.doc} firstSize={state.size} />
  }
}

function PasswordForm(props: { isWrong: boolean; onSubmit(password: string): void }) {
  return (
    <form
      class="preview-note pdf-password"
      onSubmit={(event) => {
        event.preventDefault()
        const input = event.currentTarget.querySelector('input')
        if (input?.value) props.onSubmit(input.value)
      }}
    >
      <label>
        Dieses PDF ist mit einem Passwort geschützt.
        <input type="password" autocomplete="off" aria-invalid={props.isWrong} />
      </label>
      {props.isWrong && <p role="alert">Das Passwort stimmt nicht.</p>}
      <button type="submit" class="tool primary-tool">
        Anzeigen
      </button>
    </form>
  )
}

/** 100 % entspricht der wirklichen Grösse: 96 Bildschirmpunkte je Zoll, 72 PDF-Punkte je Zoll */
const FULL_SIZE = 96 / 72
const ZOOM_STEPS = [25, 50, 75, 100, 125, 150, 200, 300, 400]
/** Abstand um die Seiten, wie in pdf.css */
const GAP = 12

type Zoom = 'width' | 'page' | number

interface PdfViewProps {
  app: PreviewProps['app']
  doc: PDFDocumentProxy
  firstSize: Size
}

function PdfView({ app, doc, firstSize }: PdfViewProps) {
  const scroller = useRef<HTMLDivElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const [box, setBox] = useState<Size | null>(null)
  const [zoom, setZoom] = useState<Zoom>('width')
  const [rotation, setRotation] = useState(0)
  const [page, setPage] = useState(1)
  // Bis eine Seite gezeichnet ist, gilt die Grösse der ersten
  const [sizes, setSizes] = useState<ReadonlyMap<number, Size>>(new Map())
  const [isSearching, setSearching] = useState(false)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const found = usePdfSearch(doc, isSearching ? query : '')
  const current = found.matches[index]

  const rememberSize = useCallback((number: number, size: Size) => {
    setSizes((known) => {
      const old = known.get(number)
      if (old?.width === size.width && old.height === size.height) return known
      return new Map(known).set(number, size)
    })
  }, [])
  const sizeOf = (number: number) => sizes.get(number) ?? firstSize
  const scaleOf = (number: number): number => {
    if (typeof zoom === 'number') return (zoom / 100) * FULL_SIZE
    const size = sizeOf(number)
    const [width, height] =
      rotation % 180 === 0 ? [size.width, size.height] : [size.height, size.width]
    const fitWidth = ((box?.width ?? 0) - 2 * GAP) / width
    if (zoom === 'width') return Math.max(0.05, fitWidth)
    return Math.max(0.05, Math.min(fitWidth, ((box?.height ?? 0) - 2 * GAP) / height))
  }
  const percent = Math.round((scaleOf(page) / FULL_SIZE) * 100)

  useLayoutEffect(() => {
    const element = scroller.current
    if (!element) return
    const measure = () => setBox({ width: element.clientWidth, height: element.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const pageElement = (number: number) =>
    scroller.current?.querySelector<HTMLElement>(`[data-page="${number}"]`)
  const goTo = (number: number) => {
    const element = pageElement(Math.max(1, Math.min(doc.numPages, number)))
    if (element && scroller.current) scroller.current.scrollTop = element.offsetTop - GAP
  }
  const followLink = async (target: LinkTarget) => {
    if ('url' in target) {
      app.services.openLink(target.url)
      return
    }
    try {
      const number = await pageOf(doc, target.dest)
      if (number) goTo(number)
    } catch (error) {
      console.error('[Mail-Editor] Ziel im PDF nicht gefunden', error)
    }
  }
  /** Seite, die am meisten zu sehen ist, und wie weit man in ihr ist */
  const place = useRef({ page: 1, offset: 0, isKnown: false })
  const onScroll = () => {
    const element = scroller.current
    if (!element) return
    const middle = element.scrollTop + element.clientHeight / 2
    const pages = [...element.querySelectorAll<HTMLElement>('.pdf-page')]
    const shown = pages.findLast(({ offsetTop }) => offsetTop <= middle) ?? pages[0]
    if (!shown) return
    const number = Number(shown.dataset.page)
    place.current = {
      isKnown: true,
      page: number,
      offset: (element.scrollTop - shown.offsetTop) / Math.max(1, shown.offsetHeight),
    }
    setPage(number)
  }
  // Nach Zoom, Drehen und Ziehen am Bereich dieselbe Stelle zeigen
  const layout = `${zoom} ${rotation} ${box?.width} ${zoom === 'page' ? box?.height : ''}`
  useLayoutEffect(() => {
    const { page: number, offset, isKnown } = place.current
    const element = pageElement(number)
    if (!isKnown || !element || !scroller.current) return
    scroller.current.scrollTop = element.offsetTop + offset * element.offsetHeight
  }, [layout])

  const step = (direction: 1 | -1) => {
    const next =
      direction === 1
        ? ZOOM_STEPS.find((value) => value > percent)
        : ZOOM_STEPS.findLast((value) => value < percent)
    if (next) setZoom(next)
  }

  // ---- Suchen ----

  // Neue Suche: bei der ersten Stelle ab hier beginnen
  useEffect(() => {
    const next = found.matches.findIndex((match) => match.page >= place.current.page)
    setIndex(Math.max(0, next))
  }, [found.query])
  useEffect(() => {
    if (current && !pageElement(current.page)?.querySelector('canvas')) goTo(current.page)
  }, [current])
  const move = (by: number) => {
    const { length } = found.matches
    if (length > 0) setIndex((index + by + length) % length)
  }
  const openSearch = () => {
    setSearching(true)
    // Das Feld ist beim ersten Mal noch nicht da
    setTimeout(() => searchInput.current?.select())
  }
  const closeSearch = () => {
    setSearching(false)
    scroller.current?.focus()
  }

  // ---- Drucken ----

  const [printing, setPrinting] = useState<number | null>(null)
  const printJob = useRef<{ abort: AbortController; remove?: () => void } | null>(null)
  const endPrint = () => {
    printJob.current?.abort.abort()
    printJob.current?.remove?.()
    printJob.current = null
  }
  useEffect(() => endPrint, [])
  const print = async () => {
    endPrint()
    const job: NonNullable<typeof printJob.current> = { abort: new AbortController() }
    printJob.current = job
    try {
      job.remove = await preparePrint(doc, rotation, setPrinting, job.abort.signal)
      await app.services.printFrame?.(PRINT_FRAME)
    } catch (error) {
      if (job.abort.signal.aborted) return
      console.error('[Mail-Editor] PDF nicht gedruckt', error)
      app.showMessage('Das PDF liess sich nicht drucken. Öffne es im Programm von Windows.', true)
    } finally {
      if (printJob.current === job) setPrinting(null)
    }
  }

  const onKeyDown = (event: TargetedKeyboardEvent<HTMLDivElement>) => {
    const { key } = event
    if (key === 'Escape' && isSearching) closeSearch()
    else if (!event.ctrlKey || event.altKey) return
    else if (key === 'f') openSearch()
    else if (key === '+' || key === '=') step(1)
    else if (key === '-') step(-1)
    else if (key === '0') setZoom('width')
    else if (key === 'p' && app.services.printFrame) void print()
    else return
    event.preventDefault()
    // Sonst nähme es der Editor als Kürzel für den Mailtext oder der Bereich als «Schliessen»
    event.stopPropagation()
  }

  const matchesByPage = new Map<number, TextMatch[]>()
  for (const { page: number, match } of found.matches) {
    const list = matchesByPage.get(number)
    if (list) list.push(match)
    else matchesByPage.set(number, [match])
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Kürzel gelten im ganzen Betrachter
    <div class="pdf" onKeyDown={onKeyDown}>
      <div class="preview-tools">
        <button
          type="button"
          class="tool"
          title="Vorherige Seite"
          aria-label="Vorherige Seite"
          disabled={page <= 1}
          onClick={() => goTo(page - 1)}
        >
          <Icon name="up" />
        </button>
        <button
          type="button"
          class="tool"
          title="Nächste Seite"
          aria-label="Nächste Seite"
          disabled={page >= doc.numPages}
          onClick={() => goTo(page + 1)}
        >
          <Icon name="down" />
        </button>
        <label class="pdf-number">
          <input
            type="text"
            inputMode="numeric"
            aria-label="Seite"
            value={page}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => {
              const wanted = Number.parseInt(event.currentTarget.value, 10)
              if (Number.isNaN(wanted)) event.currentTarget.value = `${page}`
              else goTo(wanted)
            }}
          />
          / {doc.numPages}
        </label>
        <span class="pdf-gap" />
        <button
          type="button"
          class="tool"
          title="Verkleinern (Ctrl+Minus)"
          aria-label="Verkleinern"
          disabled={percent <= (ZOOM_STEPS[0] ?? 0)}
          onClick={() => step(-1)}
        >
          <Icon name="minus" />
        </button>
        <select
          class="pdf-zoom"
          aria-label="Zoom"
          value={`${zoom}`}
          onChange={({ currentTarget: { value } }) =>
            setZoom(value === 'width' || value === 'page' ? value : Number(value))
          }
        >
          <option value="width">Seitenbreite</option>
          <option value="page">Ganze Seite</option>
          {ZOOM_STEPS.map((value) => (
            <option key={value} value={value}>
              {value} %
            </option>
          ))}
        </select>
        <button
          type="button"
          class="tool"
          title="Vergrössern (Ctrl+Plus)"
          aria-label="Vergrössern"
          disabled={percent >= (ZOOM_STEPS.at(-1) ?? 0)}
          onClick={() => step(1)}
        >
          <Icon name="plus" />
        </button>
        <span class="pdf-gap" />
        <button
          type="button"
          class={isSearching ? 'tool active' : 'tool'}
          title="Suchen (Ctrl+F)"
          aria-label="Suchen"
          aria-pressed={isSearching}
          onClick={() => (isSearching ? closeSearch() : openSearch())}
        >
          <Icon name="search" />
        </button>
        <button
          type="button"
          class="tool"
          title="Nach rechts drehen (nur die Ansicht)"
          aria-label="Drehen"
          onClick={() => setRotation((rotation + 90) % 360)}
        >
          <Icon name="rotateRight" />
        </button>
        {app.services.printFrame && (
          <button
            type="button"
            class="tool pdf-print"
            title="Drucken (Ctrl+P)"
            aria-label="Drucken"
            disabled={printing !== null}
            onClick={() => void print()}
          >
            <Icon name="print" />
          </button>
        )}
      </div>
      {isSearching && (
        <div class="preview-tools pdf-search">
          <input
            ref={searchInput}
            type="search"
            aria-label="Im PDF suchen"
            placeholder="Im PDF suchen"
            value={query}
            onInput={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              move(event.shiftKey ? -1 : 1)
            }}
          />
          <button
            type="button"
            class="tool"
            title="Vorherige Stelle (Umschalt+Enter)"
            aria-label="Vorherige Stelle"
            disabled={found.matches.length === 0}
            onClick={() => move(-1)}
          >
            <Icon name="up" />
          </button>
          <button
            type="button"
            class="tool"
            title="Nächste Stelle (Enter)"
            aria-label="Nächste Stelle"
            disabled={found.matches.length === 0}
            onClick={() => move(1)}
          >
            <Icon name="down" />
          </button>
          <span class="preview-info" role="status">
            {found.matches.length > 0 && `${index + 1} von ${found.matches.length}`}
            {found.query && found.isDone && found.matches.length === 0 && 'Nichts gefunden'}
            {!found.isDone && ' …'}
          </span>
        </div>
      )}
      {printing !== null && (
        <div class="preview-tools pdf-printing" role="status">
          Seite {printing} von {doc.numPages} wird vorbereitet …
          <button
            type="button"
            class="tool"
            onClick={() => {
              endPrint()
              setPrinting(null)
            }}
          >
            Abbrechen
          </button>
        </div>
      )}
      <div
        ref={scroller}
        class="pdf-pages"
        role="document"
        aria-label="Seiten"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: mit den Pfeiltasten blättern
        tabIndex={0}
        onScroll={onScroll}
        onWheel={(event) => {
          if (!event.ctrlKey) return
          event.preventDefault()
          step(event.deltaY < 0 ? 1 : -1)
        }}
      >
        {box &&
          Array.from({ length: doc.numPages }, (_, at) => at + 1).map((number) => (
            <PdfPage
              key={number}
              doc={doc}
              number={number}
              size={sizeOf(number)}
              scale={scaleOf(number)}
              rotation={rotation}
              scroller={scroller}
              onSize={rememberSize}
              matches={matchesByPage.get(number) ?? NO_MATCHES}
              current={current?.page === number ? current.match : null}
              onLink={followLink}
            />
          ))}
      </div>
    </div>
  )
}

const NO_MATCHES: readonly TextMatch[] = []
