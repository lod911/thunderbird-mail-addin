import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { App } from '../app'
import {
  clearMatches,
  findInText,
  firstMatchFrom,
  MAX_MATCHES,
  paintMatches,
  revealMatch,
  type TextMatch,
  type TextPoint,
} from '../find-in-text'
import { Icon } from './Icon'

/** So lange ruht das Schreiben, bevor die Leiste den geänderten Text neu durchsucht */
const RESEARCH_PAUSE_MS = 200
/** Ein markiertes Wort wird zum Suchwort; ein markierter Absatz nicht */
const MAX_TAKEN = 100

/** Die Bereiche mit Text der Mail, in der Reihenfolge am Bildschirm */
function textRoots(app: App): { roots: Node[]; own: number; scroller: Element | null } {
  const area = app.editor?.root ?? null
  const scroller = area?.closest('.document') ?? null
  const parts = [...(scroller?.querySelectorAll('.editing-area, .original-mail') ?? [])]
  return {
    roots: parts.map((part) => part.shadowRoot ?? part),
    own: area ? parts.indexOf(area) : -1,
    scroller,
  }
}

/** Leiste unter dem Text zum Suchen in der Mail, wie in Thunderbirds Anzeige einer Mail (Ctrl+F). */
export function FindBar({ app }: { app: App }) {
  const request = app.view.find
  const [query, setQuery] = useState('')
  const [matchCase, setMatchCase] = useState(false)
  const [found, setFound] = useState<{ matches: TextMatch[]; index: number }>({
    matches: [],
    index: 0,
  })
  /** Zählt, wie oft sich der Text der Mail geändert hat, während die Leiste offen ist */
  const [textVersion, setTextVersion] = useState(0)
  const field = useRef<HTMLInputElement>(null)
  /** Von hier aus wird gesucht: zuerst die Schreibmarke, danach der aktuelle Treffer */
  const from = useRef<TextPoint | null>(null)
  /** Nur ein neues Suchwort oder ein Schritt rollt den Text, nicht das Schreiben */
  const shouldReveal = useRef(false)

  // Beim Öffnen: die Schreibmarke merken und ein markiertes Wort übernehmen
  useLayoutEffect(() => {
    const { own } = textRoots(app)
    const selection = document.getSelection()
    const area = app.editor?.root
    if (!selection || selection.rangeCount === 0 || !area?.contains(selection.anchorNode)) return
    const range = selection.getRangeAt(0)
    from.current = { root: own, node: range.startContainer, offset: range.startOffset }
    const taken = selection.toString()
    if (taken.trim() !== '' && taken.length <= MAX_TAKEN && !taken.includes('\n')) {
      shouldReveal.current = true
      setQuery(taken)
    }
  }, [])

  // Jedes Ctrl+F holt den Fokus ins Feld und markiert das Suchwort zum Überschreiben
  useEffect(() => {
    field.current?.focus()
    field.current?.select()
  }, [request?.asked])

  // Wer bei offener Leiste weiterschreibt, sucht weiter im neuen Text
  useEffect(() => {
    let timer = 0
    let known = app.editor?.root.textContent ?? ''
    const check = () => {
      const now = app.editor?.root.textContent ?? ''
      if (now === known) return
      known = now
      setTextVersion((version) => version + 1)
    }
    const unsubscribe = app.subscribe(() => {
      clearTimeout(timer)
      timer = window.setTimeout(check, RESEARCH_PAUSE_MS)
    })
    return () => {
      clearTimeout(timer)
      unsubscribe()
    }
  }, [app])

  // textVersion steht für den Text der Mail
  useEffect(() => {
    const matches = findInText(textRoots(app).roots, query, matchCase)
    setFound({ matches, index: firstMatchFrom(matches, from.current) })
  }, [app, query, matchCase, textVersion])

  useEffect(() => {
    const { matches, index } = found
    paintMatches(matches, index)
    const current = matches[index]
    if (!current) return
    from.current = { root: current.root, node: current.startNode, offset: current.startOffset }
    const { scroller } = textRoots(app)
    if (shouldReveal.current && scroller) revealMatch(current, scroller)
    shouldReveal.current = false
  }, [app, found])
  useEffect(() => clearMatches, [])

  const step = (direction: 1 | -1) => {
    shouldReveal.current = true
    setFound(({ matches, index }) => ({
      matches,
      index: matches.length === 0 ? 0 : (index + direction + matches.length) % matches.length,
    }))
  }
  // F3 und Ctrl+G kommen als Befehle, von überall im Fenster
  useEffect(() => {
    if (request && request.steps > 0) step(request.direction)
  }, [request?.steps])

  const close = () => {
    const { own, scroller } = textRoots(app)
    const current = found.matches[found.index]
    const top = scroller?.scrollTop ?? 0
    app.update({ find: null })
    app.editor?.focus()
    // Wie in Thunderbird bleibt der Treffer markiert: Im eigenen Text schreibt man gleich weiter
    if (current?.root === own) {
      document
        .getSelection()
        ?.setBaseAndExtent(
          current.startNode,
          current.startOffset,
          current.endNode,
          current.endOffset,
        )
    }
    // Der Fokus soll den Text nicht von der Fundstelle wegrollen
    if (scroller) scroller.scrollTop = top
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter') step(event.shiftKey ? -1 : 1)
    else if (event.key === 'Escape') close()
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  const { matches, index } = found
  const isMissing = matches.length === 0 && query.trim() !== ''
  const total = matches.length >= MAX_MATCHES ? `über ${MAX_MATCHES}` : String(matches.length)
  const count = isMissing ? 'Nicht gefunden' : matches.length > 0 ? `${index + 1} von ${total}` : ''

  return (
    <search class="find-bar" aria-label="Im Text suchen">
      <Icon name="search" />
      <input
        ref={field}
        type="search"
        class={isMissing ? 'missing' : undefined}
        placeholder="Im Text suchen"
        aria-label="Im Text suchen"
        autocomplete="off"
        spellcheck={false}
        value={query}
        onInput={(event) => {
          shouldReveal.current = true
          setQuery(event.currentTarget.value)
        }}
        onKeyDown={onKeyDown}
      />
      <button
        type="button"
        class="tool"
        data-act="previous"
        title="Vorheriger Treffer (Umschalt+Enter, Umschalt+F3)"
        aria-label="Vorheriger Treffer"
        disabled={matches.length === 0}
        onClick={() => step(-1)}
      >
        <Icon name="up" />
      </button>
      <button
        type="button"
        class="tool"
        data-act="next"
        title="Nächster Treffer (Enter, F3)"
        aria-label="Nächster Treffer"
        disabled={matches.length === 0}
        onClick={() => step(1)}
      >
        <Icon name="down" />
      </button>
      <button
        type="button"
        class={matchCase ? 'tool active' : 'tool'}
        data-act="match-case"
        title="Gross- und Kleinschreibung beachten"
        aria-label="Gross- und Kleinschreibung beachten"
        aria-pressed={matchCase}
        onClick={() => {
          shouldReveal.current = true
          setMatchCase(!matchCase)
        }}
      >
        <span class="tool-text">Aa</span>
      </button>
      <span class="find-count" role="status">
        {count}
      </span>
      <button
        type="button"
        class="tool find-close"
        data-act="close"
        title="Suche schliessen (Esc)"
        aria-label="Suche schliessen"
        onClick={close}
      >
        <Icon name="close" />
      </button>
    </search>
  )
}
