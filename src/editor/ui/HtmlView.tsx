import { useEffect, useRef } from 'preact/hooks'
import { formatHtml, parseFormattedHtml } from '../../core/html/format-html'
import type { App } from '../app'

const TYPING_PAUSE_MS = 400

/**
 * HTML des eigenen Texts. Änderungen wirken nach einer kurzen Pause auf die Ansicht (ein
 * Rückgängig-Schritt pro Pause), Änderungen in der Ansicht erscheinen sofort hier.
 */
export function HtmlView({ app }: { app: App }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const timer = useRef(0)
  const shown = useRef('')

  const apply = () => {
    clearTimeout(timer.current)
    timer.current = 0
    const area = ref.current
    if (!area || !app.editor) return
    const html = parseFormattedHtml(area.value)
    shown.current = html
    if (html !== app.editor.html) app.replaceContent(html, 'html')
    // So, wie der Browser es versteht: verhindert Pingpong mit der Ansicht
    shown.current = app.editor.html
  }

  useEffect(() => {
    const update = () => {
      const html = app.editor?.html ?? ''
      const area = ref.current
      // Während hier getippt wird, gehört der Text der Eingabe
      if (!area || timer.current || html === shown.current) return
      shown.current = html
      area.value = formatHtml(html)
    }
    update()
    const unsubscribe = app.subscribe(update)
    const flush = () => {
      if (timer.current) apply()
    }
    app.flushInput = flush
    return () => {
      unsubscribe()
      flush()
      app.flushInput = null
    }
  }, [app])

  return (
    <section class="html-view" aria-label="HTML-Ansicht">
      <textarea
        ref={ref}
        spellcheck={false}
        aria-label="HTML des eigenen Texts"
        onInput={() => {
          clearTimeout(timer.current)
          timer.current = window.setTimeout(apply, TYPING_PAUSE_MS)
        }}
        onBlur={() => timer.current && apply()}
        onKeyDown={(event) => {
          // Tab rückt ein; Escape gibt den Fokus wieder frei
          if (event.key === 'Tab' && !event.shiftKey) {
            event.preventDefault()
            const { selectionStart, selectionEnd } = event.currentTarget
            event.currentTarget.setRangeText('  ', selectionStart, selectionEnd, 'end')
          } else if (event.key === 'Escape') {
            // Sonst gälte Esc auch noch als «Abbrechen»
            event.preventDefault()
            app.run('view.html')
          }
        }}
      />
    </section>
  )
}
