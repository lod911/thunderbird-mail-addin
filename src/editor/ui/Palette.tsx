import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { type Command, shortcutsOf } from '../../core/commands/registry'
import { searchCommands } from '../../core/commands/search'
import { formatShortcut } from '../../core/commands/shortcut'
import { addonOf, LINUS_MAIL_ID } from '../../linus-common/addons'
import {
  blockedLast,
  byTitle,
  MENU_RECENT_TITLE,
  type MenuGroupKind,
  menuGroups,
} from '../../linus-common/commands'
import { FolderIcon } from '../../linus-common/FolderIcon'
import { useMenuChoice } from '../../linus-common/menu-choice'
import { type QuickActionCommand, quickActionTitle } from '../../linus-common/quick-action-commands'
import type { App } from '../app'
import { useDraggable } from './drag-dialog'
import { Icon } from './Icon'

const MAX_RESULTS = 60

interface Entry {
  command: Command<App>
  label: string
  argument?: string
  /** Name des anderen Linus-Add-ins, dem der Befehl gehört */
  origin?: string
  /** Dessen Tastenkürzel, nur zur Anzeige */
  keys?: string
  quickAction?: QuickActionCommand
}

/** «tabelle 4x3» steht neben dem Befehl ohne Angabe */
const keyOf = ({ command, argument }: Entry): string => `${command.id} ${argument ?? ''}`
const isBlocked = ({ quickAction }: Entry): boolean => quickAction?.blocked === true

/** Die Quick Actions gehören zu den eigenen Befehlen, wirken aber im Hauptfenster. */
function quickActionEntries(app: App): Entry[] {
  const menu = app.quickActionMenu
  if (!menu) return []
  return byTitle(menu.actions, ({ name }) => name).map((quickAction) => {
    const label = quickActionTitle(quickAction)
    return {
      command: {
        id: `quick-action:${quickAction.id}`,
        label,
        keywords: quickAction.keywords ?? [],
        run: () => app.runQuickAction(menu, quickAction.id),
      },
      label,
      quickAction,
    }
  })
}

/** Die Befehle der anderen Linus-Add-ins als Einträge; ausgeführt werden sie dort. */
function siblingEntries(app: App): Entry[] {
  return app.siblingCommands.flatMap((group) =>
    group.commands.map((command) => ({
      command: {
        id: `sibling:${group.addonId}:${command.id}`,
        label: command.title,
        // Auch der Name des Add-ins findet seine Befehle
        keywords: [group.name, ...(command.keywords ?? [])],
        run: () => app.runSiblingCommand(group, command.id),
      },
      label: command.title,
      origin: group.name,
      ...(command.keys && { keys: command.keys }),
    })),
  )
}

/** Eine Gruppe des Befehlsmenüs, wie es ohne Suchwort steht */
interface EntryGroup {
  kind: MenuGroupKind
  title: string
  entries: Entry[]
}

const OWN_NAME = addonOf(LINUS_MAIL_ID)?.name ?? 'Linus-Editor'
const GROUP_TITLES: Record<Exclude<MenuGroupKind, 'sibling'>, string> = {
  recent: MENU_RECENT_TITLE,
  target: 'Tabelle',
  own: OWN_NAME,
}

const ownCommands = (app: App): Command<App>[] =>
  app.commands
    .all()
    .filter((command) => command.id !== 'view.palette' && (command.isEnabled?.(app) ?? true))

/**
 * Ohne Suchwort, in jedem Linus-Add-in gleich: zuerst «Zuletzt verwendet», dann die Befehle zur
 * Tabelle, solange der Cursor in einer steht, dann die übrigen eigenen, dann die anderen
 * Linus-Add-ins nach ihrem Namen. In jeder Gruppe alphabetisch.
 */
export function paletteGroups(app: App): EntryGroup[] {
  const isInTable = app.table !== null
  const own = ownCommands(app).map((command): Entry => ({ command, label: command.label }))
  return menuGroups([...own, ...quickActionEntries(app), ...siblingEntries(app)], {
    keyOf: (entry) => entry.command.id,
    titleOf: (entry) => entry.label,
    addonOf: (entry) => entry.origin ?? null,
    isForTarget: (entry) => isInTable && entry.command.group === 'table',
    recent: app.settings.recentCommands,
  }).map(({ kind, name, entries }) => ({
    kind,
    title: kind === 'sibling' ? name : GROUP_TITLES[kind],
    entries,
  }))
}

/**
 * Ohne Suchwort: die Befehle in der Reihenfolge ihrer Gruppen (`paletteGroups`). Mit Suchwort:
 * zuerst Befehle mit Parameter («tabelle 4x3»), dann der beste Treffer, Gesperrtes zuletzt.
 */
export function paletteEntries(app: App, query: string): Entry[] {
  if (!query.trim()) return paletteGroups(app).flatMap((group) => group.entries)
  const commands = ownCommands(app)
  const parsed = commands.flatMap((command): Entry[] => {
    const match = command.parseArgument?.(query)
    return match ? [{ command, ...match }] : []
  })
  const isInTable = app.table !== null
  const others = new Map(
    [...quickActionEntries(app), ...siblingEntries(app)].map((entry) => [entry.command, entry]),
  )
  const found = searchCommands([...commands, ...others.keys()], query, {
    recent: app.settings.recentCommands,
    isRelevant: ({ group }) => isInTable && group === 'table',
  }).map((command): Entry => others.get(command) ?? { command, label: command.label })
  return blockedLast([...parsed, ...found], isBlocked).slice(0, MAX_RESULTS)
}

/** Befehlspalette: jede Funktion per Tastatur. */
export function Palette({ app }: { app: App }) {
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const paletteRef = useRef<HTMLDivElement>(null)
  useDraggable(paletteRef)
  // Ohne Suchwort in Gruppen, mit Suchwort der beste Treffer zuerst
  const groups = query.trim() ? null : paletteGroups(app)
  const entries = groups ? groups.flatMap((group) => group.entries) : paletteEntries(app, query)
  const places = new Map(entries.map((entry, i) => [entry, i]))
  const choice = useMenuChoice(entries, { keyOf, isBlocked })
  // Keine Vorauswahl (Q18): `index` ist -1, bis der User eine Zeile gewählt hat
  const { index, hold } = choice

  useLayoutEffect(() => {
    inputRef.current?.focus()
  }, [])
  // Vor dem ersten Zeichnen: Sonst blitzten die Quick Actions vom letzten Öffnen auf
  useLayoutEffect(() => app.refreshPalette(hold), [app])
  // Ohne gewählte Zeile steht die Liste nach dem Tippen wieder am Anfang, beim besten Treffer
  useEffect(() => {
    const line = index < 0 ? null : listRef.current?.querySelector(`#palette-${index}`)
    if (line) line.scrollIntoView({ block: 'nearest' })
    else listRef.current?.scrollTo({ top: 0 })
  }, [index, query])

  const close = () => {
    app.update({ palette: false })
    app.editor?.focus()
  }
  const run = (entry: Entry | undefined) => {
    if (!entry || isBlocked(entry)) return
    close()
    if (entry.origin || entry.quickAction) {
      app.rememberCommand(entry.command.id)
      entry.command.run(app)
    } else app.run(entry.command.id, entry.argument)
  }
  const line = (entry: Entry) => {
    const { command, label, origin, keys, quickAction } = entry
    const i = places.get(entry) ?? 0
    const [shortcut] = shortcutsOf(command)
    return (
      <div
        key={keyOf(entry)}
        id={`palette-${i}`}
        role="option"
        tabIndex={-1}
        aria-selected={i === index}
        aria-disabled={quickAction?.blocked}
        class={i === index ? 'entry active' : 'entry'}
        data-command={command.id}
        title={quickAction?.hint}
        onMouseDown={(event) => event.preventDefault()}
        {...choice.rowEvents(() => run(entry))}
      >
        {quickAction ? (
          <FolderIcon color={quickAction.color} />
        ) : (
          <Icon name={command.icon ?? ''} />
        )}
        <span class="menu-label">{label}</span>
        {quickAction && <small class="detail">{quickAction.detail}</small>}
        {origin && <small class="origin">{origin}</small>}
        {shortcut && <kbd>{formatShortcut(shortcut)}</kbd>}
        {keys && <kbd>{keys}</kbd>}
      </div>
    )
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
          aria-activedescendant={index < 0 ? undefined : `palette-${index}`}
          aria-label="Befehl suchen"
          placeholder="Was möchtest du tun? z. B. «tabelle 4x3», «farbe rot»"
          value={query}
          onInput={(event) => {
            setQuery(event.currentTarget.value)
            choice.reset()
          }}
          onKeyDown={(event) => {
            const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[event.key]
            if (step) choice.step(step)
            // Ohne gewählte Zeile tut Enter nichts
            else if (event.key === 'Enter') run(entries[index])
            else if (event.key === 'Escape' || event.key === 'F1') close()
            else return
            event.preventDefault()
            event.stopPropagation()
          }}
        />
        <div ref={listRef} id="palette-list" class="list" role="listbox" aria-label="Befehle">
          {groups
            ? groups.flatMap((group) => [
                <div key={`group ${group.kind} ${group.title}`} class="group" role="presentation">
                  {group.title}
                </div>,
                ...group.entries.map(line),
              ])
            : entries.map(line)}
        </div>
        {entries.length === 0 && <p class="empty">Nichts gefunden.</p>}
      </div>
    </div>
  )
}
