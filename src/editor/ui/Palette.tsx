import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { type Command, shortcutsOf } from '../../core/commands/registry'
import { searchCommands } from '../../core/commands/search'
import { formatShortcut } from '../../core/commands/shortcut'
import type { App } from '../app'
import { useDraggable } from './drag-dialog'
import { Icon } from './Icon'

const MAX_RESULTS = 60

interface Entry {
  command: Command<App>
  label: string
  argument?: string
}

/** Treffer: zuerst Befehle mit Parameter («tabelle 4x3»), dann die unscharfe Suche. */
export function paletteEntries(app: App, query: string): Entry[] {
  const commands = app.commands
    .all()
    .filter((command) => command.id !== 'view.palette' && (command.isEnabled?.(app) ?? true))
  const parsed = commands.flatMap((command): Entry[] => {
    const match = query.trim() && command.parseArgument?.(query)
    return match ? [{ command, ...match }] : []
  })
  const isInTable = app.table !== null
  const found = searchCommands(commands, query, {
    recent: app.settings.recentCommands,
    isRelevant: ({ group }) => isInTable && group === 'table',
  })
  return [...parsed, ...found.map((command) => ({ command, label: command.label }))].slice(
    0,
    MAX_RESULTS,
  )
}

/** Befehlspalette: jede Funktion per Tastatur. */
export function Palette({ app }: { app: App }) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const paletteRef = useRef<HTMLDivElement>(null)
  useDraggable(paletteRef)
  const entries = paletteEntries(app, query)
  const { recentCommands } = app.settings

  useLayoutEffect(() => {
    inputRef.current?.focus()
  }, [])
  useEffect(() => {
    listRef.current?.children[index]?.scrollIntoView({ block: 'nearest' })
  }, [index])

  const close = () => {
    app.update({ palette: false })
    app.editor?.focus()
  }
  const run = (entry: Entry | undefined) => {
    if (!entry) return
    close()
    app.run(entry.command.id, entry.argument)
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Klick auf den Hintergrund schliesst, Escape auch
    <div class="palette-backdrop" onMouseDown={close}>
      <div
        ref={paletteRef}
        class="palette"
        role="dialog"
        aria-label="Befehlspalette"
        onMouseDown={(event) => event.stopPropagation()}
      >
        {/* Der Griff zum Verschieben; das Suchfeld behält den Fokus */}
        <div class="grip" data-grip aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={`palette-${index}`}
          aria-label="Befehl suchen"
          placeholder="Was möchtest du tun? z. B. «tabelle 4x3», «farbe rot»"
          value={query}
          onInput={(event) => {
            setQuery(event.currentTarget.value)
            setIndex(0)
          }}
          onKeyDown={(event) => {
            const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[event.key]
            if (step) setIndex(Math.max(0, Math.min(entries.length - 1, index + step)))
            else if (event.key === 'Enter') run(entries[index])
            else if (event.key === 'Escape' || event.key === 'F1') close()
            else return
            event.preventDefault()
            event.stopPropagation()
          }}
        />
        <div ref={listRef} id="palette-list" class="list" role="listbox" aria-label="Befehle">
          {entries.map((entry, i) => {
            const { command, label, argument } = entry
            const [shortcut] = shortcutsOf(command)
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: Die Tastatur bedient das Suchfeld
              <div
                key={`${command.id} ${argument ?? ''}`}
                id={`palette-${i}`}
                role="option"
                tabIndex={-1}
                aria-selected={i === index}
                class={i === index ? 'entry active' : 'entry'}
                data-command={command.id}
                onMouseMove={() => setIndex(i)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => run(entry)}
              >
                <Icon name={command.icon ?? ''} />
                <span class="menu-label">{label}</span>
                {!query && recentCommands.includes(command.id) && <small>zuletzt</small>}
                {shortcut && <kbd>{formatShortcut(shortcut)}</kbd>}
              </div>
            )
          })}
        </div>
        {entries.length === 0 && <p class="empty">Nichts gefunden.</p>}
      </div>
    </div>
  )
}
