import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { EMOJI_GROUPS, type Emoji, searchEmojis } from '../../editor-module/blocks/emojis'
import type { App } from '../app'

/** Emoji-Auswahl mit Suche. Enter nimmt den ersten Treffer. */
export function EmojiPicker({ app }: { app: App }) {
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => inputRef.current?.focus(), [])

  const pick = (char: string) => {
    app.update({ popover: null })
    app.editor?.focus()
    app.run('insert.emoji', char)
  }
  const grid = (emojis: readonly Emoji[]) => (
    <div class="emojis">
      {emojis.map(({ char, words }) => (
        <button
          key={char}
          type="button"
          title={words}
          aria-label={words}
          onClick={() => pick(char)}
        >
          {char}
        </button>
      ))}
    </div>
  )
  const found = searchEmojis(query)
  const { recentEmojis } = app.settings

  return (
    <div class="emoji-picker">
      <input
        ref={inputRef}
        type="search"
        placeholder="Emoji suchen, z. B. «daumen»"
        aria-label="Emoji suchen"
        value={query}
        onInput={(event) => setQuery(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return
          event.preventDefault()
          const [first] = found
          if (first) pick(first.char)
        }}
      />
      <div class="emoji-list">
        {query.trim() ? (
          found.length > 0 ? (
            grid(found)
          ) : (
            <p class="empty">Nichts gefunden.</p>
          )
        ) : (
          <>
            {recentEmojis.length > 0 && (
              <>
                <div class="menu-title">Zuletzt verwendet</div>
                {grid(recentEmojis.map((char) => ({ char, words: char })))}
              </>
            )}
            {EMOJI_GROUPS.map(({ name, emojis }) => (
              <div key={name}>
                <div class="menu-title">{name}</div>
                {grid(emojis)}
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  )
}
