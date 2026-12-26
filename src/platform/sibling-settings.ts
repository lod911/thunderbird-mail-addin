// Fragt die anderen Linus-Add-ins nach ihren Einstellungen (siehe `core/settings/siblings`).
// Ein Add-in, das fehlt, abgeschaltet ist oder die Frage nicht kennt, fällt still weg.
import { parseSiblingSettings, type SiblingSettings, siblingsOf } from '../core/settings/siblings'
import { type LinusAbout, parseSiblingAbout } from '../linus-common/about'

async function ask(id: string, request: object): Promise<SiblingSettings | null> {
  try {
    return parseSiblingSettings(id, await messenger.runtime.sendMessage(id, request))
  } catch {
    return null
  }
}

const siblings = () => siblingsOf(messenger.runtime.id)

/** Was das Add-in unter «Über» von sich sagt; `null`: Es fehlt oder beschreibt sich noch nicht */
export async function loadSiblingAbout(id: string): Promise<LinusAbout | null> {
  if (!siblings().some((sibling) => sibling.id === id)) return null
  try {
    return parseSiblingAbout(id, await messenger.runtime.sendMessage(id, { type: 'about' }))
  } catch {
    return null
  }
}

/** Die Einstellungen aller anderen Linus-Add-ins, die antworten, in fester Reihenfolge. */
export async function loadSiblingSettings(): Promise<SiblingSettings[]> {
  const answers = await Promise.all(siblings().map(({ id }) => ask(id, { type: 'settings' })))
  return answers.filter((answer) => answer !== null)
}

/**
 * Ändert ein Feld beim Add-in, dem es gehört. Liefert dessen Stand danach (ein Feld kann andere
 * erscheinen oder verschwinden lassen); `null`, wenn es nicht antwortet.
 */
export async function setSiblingSetting(
  id: string,
  key: string,
  value: string | boolean,
): Promise<SiblingSettings | null> {
  if (!siblings().some((sibling) => sibling.id === id)) return null
  return ask(id, { type: 'setSetting', key, value })
}
