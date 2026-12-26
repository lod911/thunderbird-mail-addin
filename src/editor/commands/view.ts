import type { Command } from '../../core/commands/registry'
import type { App, ViewMode } from '../app'
import { pickFormat } from '../painter'

const toggleMode = (app: App, mode: ViewMode) =>
  app.update({ mode: app.view.mode === mode ? 'edit' : mode, preview: false, popover: null })

/** Ein Schritt in der offenen Suchleiste */
const findStep = (app: App, direction: 1 | -1) => {
  const { find } = app.view
  if (find) app.update({ find: { ...find, steps: find.steps + 1, direction } })
}

export const viewCommands: Command<App>[] = [
  {
    id: 'edit.undo',
    label: 'Rückgängig',
    keywords: ['undo', 'zurück'],
    shortcuts: ['Ctrl+Z'],
    icon: 'undo',
    group: 'file',
    isEnabled: ({ editor }) => editor?.history.canUndo === true,
    run: ({ editor }) => editor?.undo(),
  },
  {
    id: 'edit.redo',
    label: 'Wiederholen',
    keywords: ['redo', 'vorwärts'],
    shortcuts: ['Ctrl+Y', 'Ctrl+Shift+Z'],
    icon: 'redo',
    group: 'file',
    isEnabled: ({ editor }) => editor?.history.canRedo === true,
    run: ({ editor }) => editor?.redo(),
  },
  {
    id: 'format.painter',
    label: 'Format-Pinsel: Format aufnehmen',
    keywords: ['format painter', 'format übertragen', 'copy format'],
    shortcuts: ['Ctrl+Alt+K'],
    icon: 'painter',
    group: 'text',
    isActive: ({ view }) => view.painter !== null,
    run: (app, argument) => {
      if (app.view.painter && argument !== 'lock') app.update({ painter: null })
      else app.update({ painter: pickFormat(app, argument === 'lock') })
    },
  },
  {
    id: 'view.inspector',
    label: 'Format-Röntgenblick ein/aus',
    keywords: ['inspect', 'reveal formatting', 'formate anzeigen'],
    shortcuts: ['Shift+F1'],
    icon: 'inspector',
    group: 'view',
    isActive: ({ view }) => view.inspector,
    run: (app) => app.update({ inspector: !app.view.inspector }),
  },
  {
    id: 'view.preview',
    label: 'Empfänger-Brille: Vorschau ein/aus',
    keywords: ['preview', 'vorschau', 'gmail', 'outlook', 'handy', 'dunkelmodus', 'dark mode'],
    shortcuts: ['F9'],
    icon: 'preview',
    group: 'view',
    isActive: ({ view }) => view.preview,
    run: (app) => app.update({ preview: !app.view.preview, mode: 'edit', popover: null }),
  },
  {
    id: 'view.find',
    label: 'Im Text suchen',
    keywords: ['find', 'search', 'suche', 'finden', 'wort'],
    shortcuts: ['Ctrl+F'],
    icon: 'search',
    group: 'view',
    isActive: ({ view }) => view.find !== null,
    // Gesucht wird in der Ansicht der Mail, nicht im Quelltext
    isEnabled: ({ view }) => view.mode !== 'html',
    run: (app) => {
      const { find } = app.view
      app.update({
        find: { asked: (find?.asked ?? 0) + 1, steps: find?.steps ?? 0, direction: 1 },
        popover: null,
      })
    },
  },
  {
    id: 'view.findNext',
    label: 'Weitersuchen: nächster Treffer',
    keywords: ['find next', 'weiter'],
    shortcuts: ['F3', 'Ctrl+G'],
    group: 'view',
    isEnabled: ({ view }) => view.find !== null,
    run: (app) => findStep(app, 1),
  },
  {
    id: 'view.findPrevious',
    label: 'Weitersuchen: vorheriger Treffer',
    keywords: ['find previous', 'zurück'],
    shortcuts: ['Shift+F3', 'Ctrl+Shift+G'],
    group: 'view',
    isEnabled: ({ view }) => view.find !== null,
    run: (app) => findStep(app, -1),
  },
  {
    id: 'view.split',
    label: 'HTML neben der Ansicht',
    keywords: ['split view', 'quelltext', 'source'],
    shortcuts: ['Shift+F12'],
    icon: 'splitView',
    group: 'view',
    isActive: ({ view }) => view.mode === 'split',
    run: (app) => toggleMode(app, 'split'),
  },
  {
    id: 'view.html',
    label: 'HTML-Ansicht ein/aus',
    keywords: ['html', 'quelltext', 'source code'],
    shortcuts: ['F12'],
    icon: 'html',
    group: 'view',
    isActive: ({ view }) => view.mode === 'html',
    run: (app) => toggleMode(app, 'html'),
  },
  {
    id: 'view.settings',
    label: 'Einstellungen …',
    keywords: ['settings', 'preferences', 'export', 'import'],
    icon: 'settings',
    group: 'view',
    run: (app) => app.update({ dialog: { kind: 'settings' }, popover: null }),
  },
  {
    id: 'view.shortcuts',
    label: 'Tastenkürzel anzeigen',
    keywords: ['keyboard shortcuts', 'hilfe', 'help'],
    group: 'view',
    run: (app) => app.update({ dialog: { kind: 'shortcuts' }, popover: null }),
  },
  {
    id: 'view.recovery',
    label: 'Gesicherte Texte wiederherstellen …',
    keywords: ['recover', 'zwischenstand', 'absturz', 'restore', 'nicht übernommen'],
    group: 'file',
    isEnabled: ({ snapshots }) => snapshots.length > 0,
    run: (app) => app.update({ dialog: { kind: 'recovery' }, popover: null }),
  },
  {
    id: 'file.signature',
    label: 'Signatur bearbeiten …',
    keywords: ['signature', 'absender', 'identität'],
    icon: 'signature',
    group: 'file',
    isEnabled: ({ purpose }) => purpose !== 'signature',
    run: ({ services }) => services.openSignatureEditor(),
  },
  {
    id: 'file.apply',
    label: 'Übernehmen',
    keywords: ['apply', 'fertig', 'speichern', 'save'],
    shortcuts: ['Ctrl+S'],
    icon: 'done',
    group: 'file',
    // Beim Senden aus dem Editor darf Ctrl+S die Mail nicht verschicken
    isEnabled: ({ purpose }) => purpose !== 'send',
    run: (app) => void app.apply(),
  },
  {
    id: 'file.send',
    label: 'Senden',
    keywords: ['send', 'abschicken', 'verschicken'],
    // In Tabellen fügt Ctrl+Enter seit je eine Zeile ein; das darf nie eine Mail verschicken
    // Alt+S wie in Outlook
    secondaryShortcuts: ['Ctrl+Enter', 'Alt+S'],
    icon: 'done',
    group: 'file',
    isEnabled: ({ purpose }) => purpose === 'send',
    run: (app) => void app.apply(),
  },
  {
    id: 'file.sendLater',
    label: 'Später senden (Postausgang)',
    keywords: ['send later', 'outbox', 'warteschlange'],
    secondaryShortcuts: ['Ctrl+Shift+Enter'],
    icon: 'outbox',
    group: 'file',
    isEnabled: ({ purpose }) => purpose === 'send',
    run: (app) => void app.apply({ time: 'later' }),
  },
  {
    id: 'file.saveDraft',
    label: 'Als Entwurf speichern',
    keywords: ['draft', 'save', 'entwurf'],
    secondaryShortcuts: ['Ctrl+S'],
    icon: 'save',
    group: 'file',
    isEnabled: ({ purpose }) => purpose === 'send',
    run: (app) => void app.saveDraft(),
  },
  {
    id: 'file.cancel',
    label: 'Abbrechen und schliessen',
    keywords: ['cancel', 'close', 'verwerfen'],
    // Gilt erst, wenn nichts anderes Esc braucht (Menü, Suchleiste, Vorschaubereich, Auswahl)
    shortcuts: ['Escape'],
    group: 'file',
    run: (app) => app.requestClose(),
  },
]
