import type { Recipient } from './recipient'

export type AddressRecipient = Extract<Recipient, { kind: 'address' }>

// Ein Anführungszeichen ohne Gegenstück auf derselben Zeile zählt als gewöhnliches Zeichen; sonst
// verschluckte es alle folgenden Empfänger.
const QUOTED = String.raw`"(?:[^"\\\r\n]|\\[^\r\n])*"`
const TOKEN = new RegExp(String.raw`${QUOTED}|[,;\r\n]|[^",;\r\n]+|"`, 'g')
const PHRASE_PART = new RegExp(`(${QUOTED})|[^"]+|"`, 'g')

/**
 * Zerlegt getippten oder eingefügten Text in Empfänger. Was keine gültige Adresse ist, bleibt als
 * Eintrag mit dem ganzen Text in `email` erhalten.
 */
export function parseRecipients(text: string): AddressRecipient[] {
  const entries = ['']
  for (const [token] of text.matchAll(TOKEN)) {
    if (/^[,;\r\n]$/.test(token)) entries.push('')
    else entries[entries.length - 1] += token
  }
  return entries
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '')
    .map(parseEntry)
}

function parseEntry(entry: string): AddressRecipient {
  const [, phrase = '', bracketed] = /^(.*)<([^<>]*)>$/.exec(entry) ?? []
  const email = withoutMailto((bracketed ?? entry).trim())
  // Zwei Adressen ohne Trennzeichen dazwischen: Die erste ginge sonst im Namen der zweiten unter
  const hasSecondAddress = /[<>]/.test(phrase.replace(PHRASE_PART, dropQuoted))
  if (hasSecondAddress || !isValidEmail(email)) return { kind: 'address', name: '', email: entry }
  return { kind: 'address', name: unquote(phrase.trim()), email }
}

function withoutMailto(text: string): string {
  const [, target] = /^mailto:([^?]*)/i.exec(text) ?? []
  if (target === undefined) return text
  try {
    return decodeURIComponent(target)
  } catch {
    return text
  }
}

const dropQuoted = (part: string, quoted?: string) => (quoted ? '' : part)

function unquote(phrase: string): string {
  return phrase.replace(PHRASE_PART, (part: string, quoted?: string) =>
    quoted ? quoted.slice(1, -1).replace(/\\(.)/g, '$1') : part.replace(/\s+/g, ' '),
  )
}

/** Fängt Tippfehler ab, ohne seltene, aber zulässige Adressen zu verbieten. */
export function isValidEmail(email: string): boolean {
  if (/[\s\p{C}<>()[\]\\,;:"]/u.test(email)) return false
  const [local, domain, ...rest] = email.split('@')
  if (!local || !domain || rest.length > 0) return false
  return (
    local.split('.').every((part) => part !== '') &&
    domain.split('.').every((label) => /^[^-](?:.*[^-])?$/u.test(label))
  )
}

/**
 * Zeichenkette für Thunderbirds compose-API. Verteilerlisten übergibt man dort mit ihrer Kennung,
 * nicht als Text.
 */
export function formatRecipient({ name, email }: AddressRecipient): string {
  const safeName = onSingleLine(name)
  const safeEmail = onSingleLine(email)
  if (safeName === '') return safeEmail
  const phrase = /^[\p{L}\p{M}\p{N}'_-]+(?: [\p{L}\p{M}\p{N}'_-]+)*$/u.test(safeName)
    ? safeName
    : `"${safeName.replace(/["\\]/g, '\\$&')}"`
  return `${phrase} <${safeEmail}>`
}

/** Ein Zeilenumbruch in Name oder Adresse könnte sonst eine eigene Kopfzeile einschleusen. */
function onSingleLine(text: string): string {
  return text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
}

export function isSameRecipient(a: Recipient, b: Recipient): boolean {
  if (a.kind === 'address' && b.kind === 'address') {
    return a.email.toLowerCase() === b.email.toLowerCase()
  }
  return a.kind === 'mailingList' && b.kind === 'mailingList' && a.id === b.id
}
