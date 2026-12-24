/** Eine gespeicherte Mail (`.eml`), so weit die Vorschau sie braucht. */
export interface MailFile {
  from: string
  to: string
  cc: string
  subject: string
  /** Wie im Kopf der Mail; null, wenn es fehlt oder nicht lesbar ist */
  date: Date | null
  /** Der Text; bei `isHtml` noch HTML, das der Betrachter in reinen Text umwandelt */
  body: string
  isHtml: boolean
  attachments: { name: string; size: number }[]
}

interface Part {
  headers: Map<string, string>
  /** Ein Zeichen je Byte */
  content: string
}

interface HeaderValue {
  value: string
  params: Map<string, string>
}

/** Verschachtelte Teile; mehr gibt es in echten Mails nicht */
const MAX_DEPTH = 20

/** Liest Kopf, Text und Namen der Anhänge. Führt nichts aus und lädt nichts nach. */
export function parseMailFile(bytes: Uint8Array): MailFile | null {
  const root = splitPart(withoutLead(toBinary(bytes)))
  if (!root.headers.has('from') && !root.headers.has('subject') && !root.headers.has('date')) {
    return null
  }
  const found: { plain: string[]; html: string[]; attachments: MailFile['attachments'] } = {
    plain: [],
    html: [],
    attachments: [],
  }
  collect(root, found, 0)
  const isHtml = found.plain.join('').trim() === '' && found.html.length > 0
  const header = (name: string) => decodeWords(root.headers.get(name) ?? '')
  const date = new Date(root.headers.get('date') ?? '')
  return {
    from: header('from'),
    to: header('to'),
    cc: header('cc'),
    subject: header('subject'),
    date: Number.isNaN(date.getTime()) ? null : date,
    body: (isHtml ? found.html : found.plain).join('\n\n'),
    isHtml,
    attachments: found.attachments,
  }
}

const CHUNK = 32_768

function toBinary(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += CHUNK) {
    text += String.fromCharCode(...bytes.subarray(at, at + CHUNK))
  }
  return text
}

const toBytes = (binary: string) => Uint8Array.from(binary, (char) => char.charCodeAt(0) & 0xff)

/** Manche Programme setzen eine leere Zeile oder die «From »-Zeile eines Postfachs davor. */
const withoutLead = (text: string) => text.replace(/^\s*(From [^\n]*\n)?/, '')

function splitPart(text: string): Part {
  // Ein Teil ohne eigenen Kopf beginnt gleich mit der leeren Zeile
  const gap = /^\r?\n|\r?\n\r?\n/.exec(text)
  const head = gap ? text.slice(0, gap.index) : text
  const content = gap ? text.slice(gap.index + gap[0].length) : ''
  const headers = new Map<string, string>()
  for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const [, name, value] = /^([\w-]+)\s*:\s*(.*)$/.exec(line) ?? []
    const key = name?.toLowerCase()
    if (key && !headers.has(key)) headers.set(key, value ?? '')
  }
  return { headers, content }
}

function collect(
  { headers, content }: Part,
  found: { plain: string[]; html: string[]; attachments: MailFile['attachments'] },
  depth: number,
): void {
  const type = parseHeader(headers.get('content-type') ?? 'text/plain')
  const disposition = parseHeader(headers.get('content-disposition') ?? '')
  const boundary = type.params.get('boundary')
  if (type.value.startsWith('multipart/') && boundary && depth < MAX_DEPTH) {
    for (const part of splitMultipart(content, boundary)) collect(splitPart(part), found, depth + 1)
    return
  }
  const encoding = (headers.get('content-transfer-encoding') ?? '').trim().toLowerCase()
  const name = disposition.params.get('filename') ?? type.params.get('name')
  const isText = type.value === 'text/plain' || type.value === 'text/html'
  if (isText && !name && disposition.value !== 'attachment') {
    const text = decodeCharset(decodeTransfer(content, encoding), type.params.get('charset'))
    found[type.value === 'text/html' ? 'html' : 'plain'].push(text)
    return
  }
  const attached = type.value === 'message/rfc822' ? splitPart(content).headers.get('subject') : ''
  found.attachments.push({
    name: decodeWords(name ?? attached ?? '') || type.value,
    size: sizeOf(content, encoding),
  })
}

function splitMultipart(content: string, boundary: string): string[] {
  const parts: string[] = []
  let current: string[] | null = null
  for (const line of content.split('\n')) {
    const trimmed = line.trimEnd()
    if (trimmed === `--${boundary}` || trimmed === `--${boundary}--`) {
      if (current) parts.push(current.join('\n').replace(/\r$/, ''))
      current = trimmed.endsWith('--') && trimmed !== `--${boundary}` ? null : []
    } else current?.push(line)
  }
  // Abgeschnittene Mail: Der letzte Teil hat kein Ende
  if (current) parts.push(current.join('\n').replace(/\r$/, ''))
  return parts
}

/** `text/plain; charset="utf-8"`, auch mit Angaben nach RFC 2231 (`filename*0*=utf-8''…`). */
function parseHeader(header: string): HeaderValue {
  const params = new Map<string, string>()
  const pieces = new Map<string, string[]>()
  const pattern = /;\s*([^\s=;*]+)(?:\*(\d+))?(\*)?\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]*))/g
  for (const [, rawName = '', index, isEncoded, quoted, plain = ''] of header.matchAll(pattern)) {
    const name = rawName.toLowerCase()
    const value = quoted === undefined ? plain.trim() : quoted.replace(/\\(.)/g, '$1')
    if (index === undefined && !isEncoded) {
      if (!params.has(name)) params.set(name, value)
      continue
    }
    const list = pieces.get(name) ?? []
    list[Number(index ?? 0)] = value
    pieces.set(name, list)
  }
  for (const [name, list] of pieces) {
    const joined = list.join('')
    const [, charset, encoded] = /^([^']*)'[^']*'([\s\S]*)$/.exec(joined) ?? []
    params.set(name, encoded === undefined ? joined : decodePercent(encoded, charset))
  }
  return { value: (header.split(';')[0] ?? '').trim().toLowerCase(), params }
}

const decodePercent = (text: string, charset?: string) =>
  decodeCharset(
    text.replace(/%([\da-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))),
    charset,
  )

/** `=?utf-8?Q?Gr=C3=BCsse?=` nach RFC 2047; ohne das steht im Kopf oft trotzdem UTF-8. */
export function decodeWords(header: string): string {
  const joined = header.replace(/(\?=)\s+(=\?)/g, '$1$2')
  // Benachbarte Stücke gleicher Art zusammen: Ein Zeichen kann auf zwei verteilt sein
  const pattern = /(?:=\?[^?\s]+\?[bq]\?[^?]*\?=)+/gi
  let result = ''
  let at = 0
  for (const { 0: match, index } of joined.matchAll(pattern)) {
    result += decodeCharset(joined.slice(at, index)) + decodeWordRun(match)
    at = index + match.length
  }
  return (result + decodeCharset(joined.slice(at))).trim()
}

function decodeWordRun(run: string): string {
  let text = ''
  let pending = { charset: '', binary: '' }
  const flush = () => {
    text += decodeCharset(pending.binary, pending.charset)
  }
  for (const [, label = '', kind = '', data = ''] of run.matchAll(
    /=\?([^?]+)\?([bq])\?([^?]*)\?=/gi,
  )) {
    const charset = label.replace(/\*.*$/, '').toLowerCase()
    const binary =
      kind.toLowerCase() === 'b'
        ? decodeBase64(data)
        : decodeQuotedPrintable(data.replaceAll('_', ' '))
    if (charset === pending.charset) pending.binary += binary
    else {
      flush()
      pending = { charset, binary }
    }
  }
  flush()
  return text
}

function decodeTransfer(content: string, encoding: string): string {
  if (encoding === 'base64') return decodeBase64(content)
  if (encoding === 'quoted-printable') return decodeQuotedPrintable(content)
  return content
}

function decodeBase64(text: string): string {
  const clean = text.replace(/[^A-Za-z\d+/]/g, '')
  try {
    // Ein einzelnes Zeichen am Ende gehört zu nichts
    return atob(clean.length % 4 === 1 ? clean.slice(0, -1) : clean)
  } catch {
    return ''
  }
}

const decodeQuotedPrintable = (text: string) =>
  text
    .replace(/[ \t]*=\r?\n/g, (soft) => soft.replace(/=\r?\n$/, ''))
    .replace(/=([\da-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))

/** Text aus Bytes (ein Zeichen je Byte). Ohne Angabe UTF-8, wenn es passt, sonst Windows-1252. */
function decodeCharset(binary: string, charset?: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: reines ASCII ist in jedem Zeichensatz gleich
  if (/^[\x00-\x7f]*$/.test(binary) && !/utf-?16|2022|utf-?7/i.test(charset ?? '')) return binary
  const bytes = toBytes(binary)
  if (charset) {
    try {
      return new TextDecoder(charset.trim()).decode(bytes)
    } catch {
      // Unbekannter Name: wie ohne Angabe
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

function sizeOf(content: string, encoding: string): number {
  if (encoding !== 'base64') return content.length
  const clean = content.replace(/[^A-Za-z\d+/]/g, '')
  return Math.floor((clean.length * 3) / 4)
}
