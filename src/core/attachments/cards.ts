/** Termine und Kontakte (`.ics`, `.vcf`) als einfache Angaben. */
export interface Card {
  title: string
  fields: { label: string; value: string }[]
}

interface ContentLine {
  name: string
  params: Map<string, string>
  value: string
}

/**
 * Entscheid des Users vom 2026-12-22: Kalender- und Kontaktdateien zeigt die Vorschau nur, wenn
 * keine Binärdaten darin stecken, auch nicht als base64 (Fotos, eingebettete Anhänge).
 */
export function hasEncodedData(text: string): boolean {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: genau die werden gesucht
  if (/[\x00-\x08\x0e-\x1f]/.test(text)) return true
  const lines = unfold(text)
  return (
    /[;:]ENCODING="?(B|BASE64)"?[;:]/im.test(lines) ||
    /;(BASE64|B)[;:]/m.test(lines) ||
    /;VALUE="?BINARY"?[;:]/im.test(lines) ||
    /data:[^\s,]*;base64/i.test(lines) ||
    // Lange Folgen ohne Leerzeichen kommen sonst nur in Links vor
    /[A-Za-z\d+/]{100,}/.test(lines.replace(/https?:\/\/\S+/gi, ''))
  )
}

const unfold = (text: string) => text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '')

export function readCalendar(text: string): Card[] {
  return readBlocks(text, ['VEVENT', 'VTODO', 'VJOURNAL', 'VFREEBUSY']).map((lines) => {
    const first = (name: string) => lines.find((line) => line.name === name)
    const all = (name: string) => lines.filter((line) => line.name === name)
    return {
      title: textOf(first('SUMMARY')) || 'Ohne Titel',
      fields: fieldsOf([
        ['Beginn', dateOf(first('DTSTART'))],
        ['Ende', dateOf(first('DTEND'), true)],
        ['Fällig', dateOf(first('DUE'))],
        ['Wiederholung', repeatOf(first('RRULE')?.value)],
        ['Ort', textOf(first('LOCATION'))],
        ['Organisation', personOf(first('ORGANIZER'))],
        ['Teilnehmende', all('ATTENDEE').map(personOf).join('\n')],
        ['Status', STATUS[first('STATUS')?.value.toUpperCase() ?? ''] ?? ''],
        ['Link', textOf(first('URL'))],
        ['Beschreibung', textOf(first('DESCRIPTION'))],
      ]),
    }
  })
}

export function readContacts(text: string): Card[] {
  return readBlocks(text, ['VCARD']).map((lines) => {
    const all = (name: string) => lines.filter((line) => line.name === name)
    const first = (name: string) => textOf(all(name)[0])
    const name = first('FN') || partsOf(all('N')[0]).slice(0, 2).reverse().filter(Boolean).join(' ')
    return {
      title: name || first('ORG') || 'Ohne Namen',
      fields: fieldsOf([
        ['Firma', partsOf(all('ORG')[0]).filter(Boolean).join(', ')],
        ['Funktion', first('TITLE') || first('ROLE')],
        ...all('TEL').map((line): Field => [`Telefon${kindOf(line)}`, withoutScheme(line)]),
        ...all('EMAIL').map((line): Field => [`E-Mail${kindOf(line)}`, withoutScheme(line)]),
        ...all('ADR').map((line): Field => [`Adresse${kindOf(line)}`, addressOf(line)]),
        ...all('URL').map((line): Field => ['Webseite', textOf(line)]),
        ['Geburtstag', dateOf(all('BDAY')[0])],
        ['Notiz', first('NOTE')],
      ]),
    }
  })
}

type Field = [label: string, value: string]

const fieldsOf = (fields: Field[]) =>
  fields.filter(([, value]) => value !== '').map(([label, value]) => ({ label, value }))

/** Zeilen je Termin oder Kontakt; Eingeschachteltes wie Erinnerungen fällt weg. */
function readBlocks(text: string, names: readonly string[]): ContentLine[][] {
  const blocks: ContentLine[][] = []
  let current: ContentLine[] | null = null
  let nested = 0
  // Alte Kontakte brechen Zeilen in Quoted-Printable mit «=» am Ende um
  const joined = unfold(text).replace(/^([^:\n]*QUOTED-PRINTABLE[^:\n]*:(?:.*=\n)+)/gim, (value) =>
    value.replaceAll('=\n', ''),
  )
  for (const source of joined.split('\n')) {
    const line = parseLine(source)
    if (!line) continue
    const block = line.value.trim().toUpperCase()
    if (line.name === 'BEGIN') {
      if (current) nested++
      else if (names.includes(block)) current = []
    } else if (line.name === 'END' && current) {
      if (nested > 0) nested--
      else {
        blocks.push(current)
        current = null
      }
    } else if (nested === 0) current?.push(line)
  }
  return blocks
}

function parseLine(source: string): ContentLine | null {
  const match = /^(?:[\w-]+\.)?([\w-]+)((?:;(?:"[^"]*"|[^":])*)?):(.*)$/.exec(source)
  if (!match) return null
  const [, name = '', rest = '', value = ''] = match
  const params = new Map<string, string>()
  for (const [, key = '', quoted, plain = ''] of rest.matchAll(
    /;([\w-]+)(?:=(?:"([^"]*)"|([^;]*)))?/g,
  )) {
    const known = params.get(key.toUpperCase())
    const next = quoted ?? plain
    params.set(key.toUpperCase(), known ? `${known},${next}` : next)
  }
  return { name: name.toUpperCase(), params, value: decodeValue(value, params) }
}

function decodeValue(value: string, params: ReadonlyMap<string, string>): string {
  if (!/quoted-printable/i.test(params.get('ENCODING') ?? '') && !params.has('QUOTED-PRINTABLE')) {
    return value
  }
  const bytes = value
    .split(/=([\da-f]{2})/i)
    .flatMap((piece, index) =>
      index % 2 === 1 ? [Number.parseInt(piece, 16)] : [...new TextEncoder().encode(piece)],
    )
  try {
    return new TextDecoder(params.get('CHARSET') || 'utf-8').decode(new Uint8Array(bytes))
  } catch {
    return new TextDecoder().decode(new Uint8Array(bytes))
  }
}

const unescapeText = (value: string) =>
  value.replace(/\\([nN,;\\:])/g, (_, char: string) => (/n/i.test(char) ? '\n' : char)).trim()

const textOf = (line: ContentLine | undefined) => (line ? unescapeText(line.value) : '')

/** Durch Strichpunkt getrennte Teile, etwa Nachname;Vorname */
const partsOf = (line: ContentLine | undefined) =>
  line ? line.value.split(/(?<!\\);/).map(unescapeText) : []

const withoutScheme = (line: ContentLine) => textOf(line).replace(/^(tel|mailto):/i, '')

function addressOf(line: ContentLine): string {
  const [box = '', extra = '', street = '', city = '', region = '', code = '', country = ''] =
    partsOf(line)
  return [box, extra, street, `${code} ${city}`.trim(), region, country].filter(Boolean).join('\n')
}

const KINDS: Record<string, string> = {
  HOME: 'privat',
  WORK: 'Geschäft',
  CELL: 'mobil',
  FAX: 'Fax',
}

/** « (Geschäft, mobil)» aus `TYPE=WORK,CELL` oder, wie früher, `;WORK;CELL` */
function kindOf({ params }: ContentLine): string {
  const types = [...(params.get('TYPE') ?? '').split(','), ...params.keys()]
  const kinds = types.flatMap((type) => KINDS[type.trim().toUpperCase()] ?? [])
  return kinds.length > 0 ? ` (${[...new Set(kinds)].join(', ')})` : ''
}

function personOf(line: ContentLine | undefined): string {
  if (!line) return ''
  const email = line.value.replace(/^mailto:/i, '').trim()
  const name = line.params.get('CN')?.trim()
  return name && name !== email ? `${name} <${email}>` : email
}

const STATUS: Record<string, string> = {
  CONFIRMED: 'Bestätigt',
  TENTATIVE: 'Provisorisch',
  CANCELLED: 'Abgesagt',
}

const two = (value: number) => `${value}`.padStart(2, '0')

/**
 * Datum in Schweizer Schreibweise. UTC wird zur Zeit dieses Computers; eine andere Zeitzone steht
 * dabei, denn umrechnen liesse sie sich nur mit ihren Regeln. `isEnd`: Das Ende eines ganztägigen
 * Termins nennt die Datei als den Tag danach.
 */
function dateOf(line: ContentLine | undefined, isEnd = false): string {
  if (!line) return ''
  const value = line.value.trim()
  const match = /^(\d{4})-?(\d\d)-?(\d\d)(?:T(\d\d):?(\d\d)(?::?\d\d)?(?:\.\d+)?(Z)?)?/.exec(value)
  if (!match) return unescapeText(value)
  const [, year, month, day, hour, minute, isUtc] = match
  const numbers = [Number(year), Number(month) - 1, Number(day)] as const
  if (hour === undefined) {
    const date = new Date(numbers[0], numbers[1], numbers[2] - (isEnd ? 1 : 0))
    return `${two(date.getDate())}.${two(date.getMonth() + 1)}.${date.getFullYear()}`
  }
  const time = [Number(hour), Number(minute)] as const
  const date = isUtc ? new Date(Date.UTC(...numbers, ...time)) : new Date(...numbers, ...time)
  const zone = line.params.get('TZID')
  return (
    `${two(date.getDate())}.${two(date.getMonth() + 1)}.${date.getFullYear()} ` +
    `${two(date.getHours())}:${two(date.getMinutes())}${zone && !isUtc ? ` (${zone})` : ''}`
  )
}

const FREQUENCIES: Record<string, [one: string, many: string]> = {
  DAILY: ['täglich', 'Tage'],
  WEEKLY: ['wöchentlich', 'Wochen'],
  MONTHLY: ['monatlich', 'Monate'],
  YEARLY: ['jährlich', 'Jahre'],
}

function repeatOf(rule: string | undefined): string {
  if (!rule) return ''
  const parts = new Map(
    rule.split(';').map((part) => {
      const [key = '', value = ''] = part.split('=')
      return [key.toUpperCase(), value] as const
    }),
  )
  const frequency = FREQUENCIES[parts.get('FREQ')?.toUpperCase() ?? '']
  if (!frequency) return rule
  const interval = Number(parts.get('INTERVAL') ?? 1)
  const every = interval > 1 ? `alle ${interval} ${frequency[1]}` : frequency[0]
  const count = parts.get('COUNT')
  const until = parts.get('UNTIL')
  if (count) return `${every}, ${count}-mal`
  if (!until) return every
  return `${every}, bis ${dateOf({ name: 'UNTIL', params: new Map(), value: until })}`
}
