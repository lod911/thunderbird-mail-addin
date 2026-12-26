// Fragt die anderen Linus-Add-ins nach ihren Befehlen und lässt sie dort ausführen (siehe
// `core/commands/siblings`). Ein Add-in, das fehlt oder die Frage nicht kennt, fällt still weg.
import { parseSiblingCommands, type SiblingCommands } from '../core/commands/siblings'
import { siblingsOf } from '../core/settings/siblings'

const siblings = () => siblingsOf(messenger.runtime.id)

/** Die Befehle aller anderen Linus-Add-ins, die antworten, in fester Reihenfolge. */
export async function loadSiblingCommands(): Promise<SiblingCommands[]> {
  const answers = await Promise.all(
    siblings().map(({ id }) =>
      messenger.runtime
        .sendMessage(id, { type: 'commands' })
        .then((answer: unknown) => parseSiblingCommands(id, answer))
        .catch(() => null),
    ),
  )
  return answers.filter((answer) => answer !== null)
}

/** Lässt das Add-in seinen Befehl ausführen; false, wenn es das nicht getan hat. */
export async function runSiblingCommand(addonId: string, id: string): Promise<boolean> {
  if (!siblings().some((sibling) => sibling.id === addonId)) return false
  try {
    const answer = (await messenger.runtime.sendMessage(addonId, { type: 'runCommand', id })) as
      | { ok?: unknown }
      | undefined
    return answer?.ok === true
  } catch {
    return false
  }
}
