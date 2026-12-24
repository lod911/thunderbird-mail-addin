import { type AddressRecipient, isValidEmail } from './parse-recipients'

interface VCardLine {
  name: string
  parameters: string
  value: string
}

/** Alle Adressen eines Kontakts, die bevorzugte zuerst. */
export function recipientsOfVCard(vCard: string): AddressRecipient[] {
  const lines = parseLines(vCard)
  const name = nameOf(lines)
  return lines
    .filter((line) => line.name === 'EMAIL')
    .map(({ parameters, value }) => ({
      email: plainText(value),
      preference: Number(/;PREF="?(\d+)/i.exec(parameters)?.[1] ?? Number.POSITIVE_INFINITY),
    }))
    .filter(({ email }) => isValidEmail(email))
    .sort((a, b) => (a.preference === b.preference ? 0 : a.preference - b.preference))
    .map(({ email }) => ({ kind: 'address', name, email }))
}

function parseLines(vCard: string): VCardLine[] {
  // Lange Zeilen gehen auf der nächsten weiter, die mit einem Leerzeichen beginnt
  const lines = vCard.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)
  return lines.flatMap((line) => {
    const match = /^(?:[\w-]+\.)?([\w-]+)((?:;(?:"[^"]*"|[^":])*)?):(.*)$/.exec(line)
    if (!match) return []
    const [, name = '', parameters = '', value = ''] = match
    return [{ name: name.toUpperCase(), parameters, value }]
  })
}

function nameOf(lines: VCardLine[]): string {
  const rawValue = (name: string) => lines.find((line) => line.name === name)?.value ?? ''
  const [family = '', given = ''] = rawValue('N').split(/(?<!\\);/)
  return plainText(rawValue('FN')) || `${plainText(given)} ${plainText(family)}`.trim()
}

/** Löst geschützte Zeichen auf, «\n» wird zum Leerzeichen. */
const plainText = (value: string) =>
  value
    .replace(/\\(.)/g, (_, char: string) => (/n/i.test(char) ? ' ' : char))
    .replace(/\s+/g, ' ')
    .trim()
