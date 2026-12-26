// Das Befehls-Gespräch zwischen den Linus-Add-ins liegt im gemeinsamen Baustein
// (`src/linus-common`): Jedes Add-in nennt die Befehle, die sich von aussen ausführen lassen,
// damit jedes Befehlsmenü (Ctrl+Shift+P) die Befehle aller installierten Add-ins zeigt.
//
// Frage:   { type: 'commands' }            Antwort: { name, commands }
// Frage:   { type: 'runCommand', id }      Antwort: { ok }
//
// Was Linus-Mail den anderen anbietet, steht in `shared.ts`.
export {
  byTitle,
  type LinusCommand as SiblingCommand,
  parseSiblingCommands,
  type SiblingCommands,
} from '../../linus-common/commands'
