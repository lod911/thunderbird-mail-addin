import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  highlightParts,
  rankSuggestions,
  recipientKey,
} from '../../core/recipients/rank-suggestions'
import type { Recipient } from '../../core/recipients/recipient'
import './recipient-suggest.css'
import type { RecipientEntry, RecipientEntryProps, RecipientSearch } from './recipient-entry'

/** Wartezeit nach der letzten Taste, damit schnelles Tippen das Adressbuch nicht mehrfach absucht */
const SEARCH_DELAY_MS = 120

const FULL_ADDRESS = /[^\s@<>]@[^\s@<>]+\.[^\s@<>]+/

const LIST_GAP = 2
const WINDOW_MARGIN = 8
const MAX_LIST_HEIGHT = 300

/**
 * Setzt die Liste ans Textfeld, ganz im Fenster: unten, ausser oben ist mehr Platz und unten zu
 * wenig. Fest im Fenster statt im Empfängerfeld, das bei vielen Einträgen scrollt und sie abschnitte.
 */
function placeList(list: HTMLElement, input: HTMLElement): void {
  const { left, top, bottom } = input.getBoundingClientRect()
  list.style.maxHeight = `${MAX_LIST_HEIGHT}px`
  const wanted = list.offsetHeight
  const below = innerHeight - bottom - LIST_GAP - WINDOW_MARGIN
  const above = top - LIST_GAP - WINDOW_MARGIN
  const isBelow = below >= wanted || below >= above
  const height = Math.min(wanted, isBelow ? below : above)
  list.style.maxHeight = `${height}px`
  list.style.top = `${isBelow ? bottom + LIST_GAP : top - LIST_GAP - height}px`
  const furthestLeft = innerWidth - WINDOW_MARGIN - list.offsetWidth
  list.style.left = `${Math.max(WINDOW_MARGIN, Math.min(left, furthestLeft))}px`
}

function Highlighted({ query, text }: { query: string; text: string }) {
  return highlightParts(query, text).map((part, i) =>
    part.isMatch ? <mark key={i}>{part.text}</mark> : part.text,
  )
}

/**
 * Textfeld für Empfänger mit Vorschlägen aus dem Adressbuch, einsetzbar im Kopfbereich.
 * `prepare` läuft beim Betreten des Felds, damit schon die erste Suche schnell antwortet.
 */
export function createSuggestInput(search: RecipientSearch, prepare?: () => void): RecipientEntry {
  return function RecipientSuggestInput(props: RecipientEntryProps) {
    const { id, value, existing } = props
    const [found, setFound] = useState<Recipient[]>([])
    /**
     * Zuletzt getippter Text; null = Liste geschlossen. Setzt der Kopfbereich einen anderen Text ein
     * (Feld geleert, Empfänger zum Bearbeiten zurückgeholt), stimmt er nicht mehr mit `value` überein.
     */
    const [typed, setTyped] = useState<string | null>(null)
    /** Mit Pfeil oder Maus gewählter Vorschlag; bleibt gewählt, wenn die Suche nachliefert */
    const [chosen, setChosen] = useState<string | null>(null)
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
    const latestSearch = useRef({ text: '', isAnswered: true })
    /** Enter oder Tab, gedrückt vor der Antwort der Suche */
    const early = useRef<{ text: string; event: KeyboardEvent } | null>(null)
    const latestProps = useRef(props)
    latestProps.current = props
    const listRef = useRef<HTMLDivElement>(null)

    // Immer nach dem aktuellen Text geordnet: Bis die Suche antwortet, zeigt die Liste so nur,
    // was noch passt, und Enter übernimmt nie einen Treffer der vorherigen Eingabe
    const isTyping = typed !== null && typed === value
    const items = useMemo(
      () => (isTyping ? rankSuggestions(value, found, existing) : []),
      [isTyping, value, found, existing],
    )
    const isOpen = items.length > 0
    const chosenIndex = items.findIndex((item) => recipientKey(item) === chosen)
    const index = chosenIndex === -1 && !FULL_ADDRESS.test(value) ? 0 : chosenIndex

    useEffect(() => () => clearTimeout(timer.current), [])
    useEffect(() => {
      if (isOpen) listRef.current?.children[index]?.scrollIntoView({ block: 'nearest' })
    }, [index, isOpen])
    useLayoutEffect(() => {
      if (!isOpen) return
      const place = (event?: Event) => {
        const list = listRef.current
        const input = list?.parentElement?.querySelector('input')
        if (list && input && event?.target !== list) placeList(list, input)
      }
      place()
      addEventListener('resize', place)
      // Auch das Blättern in den eingetragenen Empfängern verschiebt das Textfeld
      addEventListener('scroll', place, true)
      return () => {
        removeEventListener('resize', place)
        removeEventListener('scroll', place, true)
      }
    }, [isOpen, items])

    const runSearch = async (text: string) => {
      const current = { text, isAnswered: false }
      latestSearch.current = current
      let result: Recipient[] = []
      try {
        result = await search(text)
      } catch (error) {
        console.warn('Suche im Adressbuch fehlgeschlagen', error)
      }
      if (current !== latestSearch.current) return
      current.isAnswered = true
      setFound(result)
      finishEarly(result)
    }
    const close = () => {
      clearTimeout(timer.current)
      setTyped(null)
      setChosen(null)
    }
    const pick = (recipient: Recipient) => {
      close()
      latestProps.current.onPick(recipient)
    }
    /** Ist zum aktuellen Text noch offen, was das Adressbuch dazu kennt? */
    const isUndecided = () => {
      const { text, isAnswered } = latestSearch.current
      return isTyping && value.trim() !== '' && !(text === value && isAnswered)
    }
    const decideLater = (event: KeyboardEvent) => {
      early.current = { text: value, event }
      clearTimeout(timer.current)
      const { text, isAnswered } = latestSearch.current
      if (text !== value || isAnswered) void runSearch(value)
    }
    const finishEarly = (result: Recipient[]) => {
      const waiting = early.current
      early.current = null
      const { value, existing, onKeyDown } = latestProps.current
      if (!waiting || waiting.text !== value) return
      const [best] = rankSuggestions(value, result, existing)
      if (best) return pick(best)
      close()
      onKeyDown(waiting.event)
    }
    const choose = (next: number) => {
      const item = items[(next + items.length) % items.length]
      if (item) setChosen(recipientKey(item))
    }

    /** Liefert true, wenn die Liste die Taste verbraucht hat. */
    const handleKey = (event: KeyboardEvent): boolean => {
      const hasModifier = event.ctrlKey || event.altKey || event.metaKey || event.shiftKey
      if (event.isComposing || hasModifier) return false
      if (!isOpen) {
        const isConfirming = event.key === 'Enter' || event.key === 'Tab'
        if (!isConfirming || FULL_ADDRESS.test(value) || !isUndecided()) return false
        decideLater(event)
        return true
      }
      const marked = items[index]
      if (event.key === 'ArrowDown') choose(index + 1)
      else if (event.key === 'ArrowUp') choose(index === -1 ? -1 : index - 1)
      else if (event.key === 'Escape') close()
      else if ((event.key === 'Enter' || event.key === 'Tab') && marked) pick(marked)
      else return false
      return true
    }

    const listId = `${id}-suggestions`
    const optionId = (i: number) => `${id}-suggestion-${i}`

    return (
      <div class="recipient-suggest">
        <input
          ref={props.inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-label={props.label}
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={isOpen ? listId : undefined}
          aria-activedescendant={isOpen && index !== -1 ? optionId(index) : undefined}
          autocomplete="off"
          spellcheck={false}
          value={value}
          onInput={(event) => {
            const text = event.currentTarget.value
            clearTimeout(timer.current)
            early.current = null
            setTyped(text)
            setChosen(null)
            if (text.trim()) timer.current = setTimeout(runSearch, SEARCH_DELAY_MS, text)
            props.onInput(text)
          }}
          onKeyDown={(event) => {
            if (!handleKey(event)) return props.onKeyDown(event)
            // Vor der Antwort der Suche geht Tab wie gewohnt weiter; eingetragen wird danach
            if (event.key !== 'Tab' || !early.current) event.preventDefault()
            // Escape schlösse sonst auch das Editor-Fenster
            event.stopPropagation()
          }}
          onPaste={props.onPaste}
          onFocus={prepare}
          onBlur={(event) => {
            close()
            if (early.current?.text !== value) props.onBlur(event)
          }}
        />
        {isOpen && (
          <div
            ref={listRef}
            id={listId}
            class="suggestions"
            role="listbox"
            aria-label={`Vorschläge für ${props.label}`}
          >
            {items.map((item, i) => (
              // biome-ignore lint/a11y/useKeyWithClickEvents: Die Tastatur bedient das Textfeld
              <div
                key={recipientKey(item)}
                id={optionId(i)}
                role="option"
                tabIndex={-1}
                aria-selected={i === index}
                class={i === index ? 'suggestion active' : 'suggestion'}
                onMouseMove={() => setChosen(recipientKey(item))}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(item)}
              >
                <span class="name">
                  <Highlighted
                    query={value}
                    text={item.name || (item.kind === 'address' ? item.email : '')}
                  />
                </span>
                {item.kind === 'mailingList' && <span class="list-tag">Verteilerliste</span>}
                {item.kind === 'address' && item.name && (
                  <span class="email">
                    <Highlighted query={value} text={item.email} />
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    )
  }
}
