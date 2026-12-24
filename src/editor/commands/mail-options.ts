import type { Command } from '../../core/commands/registry'
import { PRIORITIES } from '../../core/content/mail-options'
import type { App } from '../app'

/** Nur wenn der Editor selbst sendet; währenddessen stünde eine Änderung nicht mehr in der Mail. */
const isEnabled = ({ purpose, view }: App) => purpose === 'send' && !view.busy

/** Seltene Angaben zur Mail: Menü «Optionen» im Kopfbereich und Befehlspalette. */
export const mailOptionCommands: Command<App>[] = [
  ...PRIORITIES.map(
    ({ id, label }): Command<App> => ({
      id: `mail.priority.${id}`,
      label: `Priorität: ${label}`,
      keywords: ['priority', 'wichtig', 'dringend', 'important', 'urgent'],
      group: 'file',
      isEnabled,
      isActive: ({ mailHeader }) => mailHeader?.fields.priority === id,
      run: ({ mailHeader }) => mailHeader?.change({ priority: id }),
    }),
  ),
  {
    id: 'mail.returnReceipt',
    label: 'Lesebestätigung anfordern ein/aus',
    keywords: ['return receipt', 'read receipt', 'empfangsbestätigung'],
    group: 'file',
    isEnabled,
    isActive: ({ mailHeader }) => mailHeader?.fields.returnReceipt === true,
    run: ({ mailHeader }) =>
      mailHeader?.change({ returnReceipt: !mailHeader.fields.returnReceipt }),
  },
  {
    id: 'mail.thunderbirdWindow',
    label: 'Im Thunderbird-Fenster weiterschreiben',
    keywords: ['verfassen-fenster', 'compose window', 'verschlüsseln', 'unterschreiben', 'encrypt'],
    group: 'file',
    isEnabled,
    run: (app) => {
      app.flushInput?.()
      void app.continueInCompose()
    },
  },
]
