// Was Linus-Mail den anderen Linus-Add-ins für ihr Befehlsmenü (Ctrl+Shift+P) anbietet. Hier wird
// ein solcher Befehl angemeldet: Eintrag in `SHARED_COMMANDS`, Kennung in `SharedCommandId`; was er
// tut, verlangt TypeScript danach in `platform/calendar-bridge.ts`. Angeboten wird nur, was ohne
// ein offenes Editor-Fenster geht. Die Befehle des Editors selbst stehen in `registry.ts`.
import type { LinusCommand } from '../../linus-common/commands'

export type SharedCommandId = 'new-mail'

export const SHARED_COMMANDS: readonly (LinusCommand & { id: SharedCommandId })[] = [
  {
    id: 'new-mail',
    title: 'Neue Mail im Linus-Editor',
    keywords: ['mail', 'schreiben', 'verfassen', 'neu', 'new', 'compose', 'write'],
  },
]

export const isSharedCommand = (id: unknown): id is SharedCommandId =>
  SHARED_COMMANDS.some((command) => command.id === id)
