/** Tastenkürzel in der Schreibweise «Ctrl+Shift+P» */
export type Shortcut = string

export interface KeyPress {
  key: string
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  metaKey: boolean
}

const KEY_NAMES: Record<string, string> = { ' ': 'Space', '+': 'Plus' }

/** Tastendruck als Kürzel; reine Zusatztasten ergeben null. */
export function shortcutFromKey(event: KeyPress): Shortcut | null {
  if (['Control', 'Shift', 'Alt', 'AltGraph', 'Meta'].includes(event.key)) return null
  const key = KEY_NAMES[event.key] ?? (event.key.length === 1 ? event.key.toUpperCase() : event.key)
  const parts = [
    event.ctrlKey && 'Ctrl',
    event.altKey && 'Alt',
    event.shiftKey && 'Shift',
    event.metaKey && 'Meta',
    key,
  ]
  return parts.filter(Boolean).join('+')
}

/** Einheitliche Reihenfolge der Zusatztasten, damit Kürzel vergleichbar sind. */
export function normalizeShortcut(shortcut: Shortcut): Shortcut {
  const parts = shortcut.split('+').map((part) => part.trim())
  const key = parts.at(-1) ?? ''
  const has = (name: string) => parts.slice(0, -1).some((part) => part.toLowerCase() === name)
  return [
    has('ctrl') && 'Ctrl',
    has('alt') && 'Alt',
    has('shift') && 'Shift',
    has('meta') && 'Meta',
    key.length === 1 ? key.toUpperCase() : key,
  ]
    .filter(Boolean)
    .join('+')
}

/** Anzeige für Tooltips auf Deutsch, z. B. «Ctrl+Umschalt+P». */
export function formatShortcut(shortcut: Shortcut): string {
  return shortcut
    .split('+')
    .map(
      (part) =>
        ({ Shift: 'Umschalt', Space: 'Leertaste', Delete: 'Entf', Escape: 'Esc' })[part] ?? part,
    )
    .join('+')
}
