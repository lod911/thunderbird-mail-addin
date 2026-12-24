import { normalizeShortcut, type Shortcut } from './shortcut'

/** Eine Funktion des Editors; Basis für Leisten, Tastenkürzel, Rechtsklick und Palette. */
export interface Command<Context> {
  id: string
  label: string
  /** Suchbegriffe für die Palette, Deutsch und Englisch */
  keywords?: readonly string[]
  shortcuts?: readonly Shortcut[]
  /**
   * Kürzel mit Nachrang: gelten nur, wo der Befehl mit demselben Kürzel gerade nicht möglich ist
   * (z. B. Ctrl+Enter: in Tabellen eine neue Zeile, sonst «Senden»).
   */
  secondaryShortcuts?: readonly Shortcut[]
  icon?: string
  /** Wo die Funktion sinnvoll ist; die Palette zeigt Passendes zuerst */
  group?: CommandGroup
  isEnabled?(context: Context): boolean
  isActive?(context: Context): boolean
  run(context: Context, argument?: string): void
  /** Zeigt das Ergebnis nur probeweise (Darüberfahren mit der Maus) */
  preview?(context: Context, argument?: string): void
  /** Versteht Parameter in der Palette, z. B. «tabelle 4x3»; null = passt nicht */
  parseArgument?(text: string): { argument: string; label: string } | null
}

/** Alle Kürzel eines Befehls, das wichtigste zuerst. */
export const shortcutsOf = <Context>(command: Command<Context>): readonly Shortcut[] => [
  ...(command.shortcuts ?? []),
  ...(command.secondaryShortcuts ?? []),
]

export type CommandGroup = 'text' | 'block' | 'insert' | 'table' | 'view' | 'file'

export class CommandRegistry<Context> {
  private readonly byId = new Map<string, Command<Context>>()
  private readonly byShortcut = new Map<Shortcut, Command<Context>>()
  private readonly bySecondary = new Map<Shortcut, Command<Context>>()

  register(...commands: Command<Context>[]): void {
    for (const command of commands) {
      if (this.byId.has(command.id)) throw new Error(`Befehl doppelt: ${command.id}`)
      this.assign(command, command.shortcuts, this.byShortcut)
      this.assign(command, command.secondaryShortcuts, this.bySecondary)
      this.byId.set(command.id, command)
    }
  }

  private assign(
    command: Command<Context>,
    shortcuts: readonly Shortcut[] = [],
    assigned: Map<Shortcut, Command<Context>>,
  ): void {
    for (const shortcut of shortcuts.map(normalizeShortcut)) {
      const other = assigned.get(shortcut)
      if (other) {
        throw new Error(`Kürzel ${shortcut} doppelt belegt: ${other.id} und ${command.id}`)
      }
      assigned.set(shortcut, command)
    }
  }

  get(id: string): Command<Context> {
    const command = this.byId.get(id)
    if (!command) throw new Error(`Unbekannter Befehl: ${id}`)
    return command
  }

  all(): Command<Context>[] {
    return [...this.byId.values()]
  }

  /** Befehle zu diesem Kürzel; der erste mögliche gilt. */
  forShortcut(shortcut: Shortcut): Command<Context>[] {
    return [this.byShortcut.get(shortcut), this.bySecondary.get(shortcut)].filter(
      (command) => command !== undefined,
    )
  }

  /** Führt den Befehl aus, sofern er gerade möglich ist. */
  run(id: string, context: Context, argument?: string): boolean {
    const command = this.get(id)
    if (command.isEnabled && !command.isEnabled(context)) return false
    command.run(context, argument)
    return true
  }
}
