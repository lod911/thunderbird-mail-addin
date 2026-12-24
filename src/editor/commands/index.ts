import { CommandRegistry } from '../../core/commands/registry'
import type { App } from '../app'
import { blockAndParagraphCommands } from './blocks'
import { imageEditCommands } from './image-edit'
import { insertCommands } from './insert'
import { mailOptionCommands } from './mail-options'
import { tableCommands } from './tables'
import { textCommands } from './text'
import { viewCommands } from './view'

/** Öffnet die Befehlspalette */
const paletteCommand = {
  id: 'view.palette',
  label: 'Befehlspalette',
  keywords: ['command palette', 'suche', 'befehl'],
  shortcuts: ['Ctrl+Shift+P', 'F1'],
  icon: 'palette',
  group: 'view' as const,
  run: (app: App) => app.update({ palette: !app.view.palette, popover: null }),
}

/** Alle Funktionen des Editors an einem Ort: für Leisten, Kürzel und Palette. */
export function createCommands(): CommandRegistry<App> {
  const registry = new CommandRegistry<App>()
  registry.register(
    ...viewCommands,
    ...mailOptionCommands,
    paletteCommand,
    ...textCommands,
    ...blockAndParagraphCommands,
    ...insertCommands,
    ...imageEditCommands,
    ...tableCommands,
  )
  return registry
}
