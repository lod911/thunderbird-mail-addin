/** Kopfdaten der Original-Mail, so wie Thunderbird sie liefert («Name <adresse>»). */
export interface MailHeader {
  author: string
  date: Date | null
  to: readonly string[]
  cc: readonly string[]
  subject: string
}

const MARKER_CLASS = 'reply-header'

/** Adresse immer vollständig; ohne Namen steht sie allein. */
export function formatAddress(address: string): string {
  const match = /^\s*"?(.*?)"?\s*<([^<>]+)>\s*$/.exec(address)
  if (!match) return address.trim()
  const [, name = '', mail = ''] = match
  const clean = name.replaceAll('\\"', '"').trim()
  return clean && clean.toLowerCase() !== mail.toLowerCase() ? `${clean} <${mail}>` : mail
}

export function formatDateTime(date: Date): string {
  const two = (value: number) => String(value).padStart(2, '0')
  return (
    `${two(date.getDate())}.${two(date.getMonth() + 1)}.${date.getFullYear()} ` +
    `${two(date.getHours())}:${two(date.getMinutes())}`
  )
}

/**
 * Antwortkopf im Outlook-Stil. Die Klasse `moz-cite-prefix` bleibt, damit Thunderbird und
 * das Laden in den Editor die Original-Mail weiterhin erkennen.
 */
export function buildReplyHeader(header: MailHeader, font: string, doc: Document): HTMLElement {
  const element = doc.createElement('div')
  element.className = `moz-cite-prefix ${MARKER_CLASS}`
  element.setAttribute(
    'style',
    `border-top: 1px solid #b5c4df; margin: 16px 0px 12px; padding: 8px 0px 0px; font-family: ${font}; font-size: 10pt; line-height: 1.4; color: #1f2328;`,
  )
  const lines: [string, string][] = [
    ['Von', formatAddress(header.author)],
    ['Gesendet', header.date ? formatDateTime(header.date) : ''],
    ['An', header.to.map(formatAddress).join('; ')],
    ['Cc', header.cc.map(formatAddress).join('; ')],
    ['Betreff', header.subject],
  ]
  for (const [label, value] of lines) {
    if (!value) continue
    if (element.hasChildNodes()) element.append(doc.createElement('br'))
    const name = doc.createElement('strong')
    name.append(`${label}:`)
    element.append(name, ` ${value}`)
  }
  return element
}

/** Leerzeile zwischen Kopftabelle und Text, auch mit Zeilenumbruch im Quelltext davor */
const isBlankLine = (node: Node) =>
  node instanceof HTMLBRElement || (node instanceof Text && node.data.trim() === '')

/**
 * Ersetzt Thunderbirds Zitatkopf («Am … schrieb …») bzw. die Kopftabelle einer
 * Weiterleitung. Der Text der Original-Mail selbst bleibt unangetastet.
 */
export function replaceReplyHeader(originalMail: string, header: MailHeader, font: string): string {
  const doc = new DOMParser().parseFromString(originalMail, 'text/html')
  const { body } = doc
  if (body.querySelector(`.${MARKER_CLASS}`)) return originalMail
  const replacement = buildReplyHeader(header, font, doc)

  const container = [...body.children].find((child) => child.matches('.moz-forward-container'))
  if (container) {
    const table = container.querySelector(':scope > .moz-email-headers-table')
    if (!table) return originalMail
    // Alles bis zur Kopftabelle: Leerzeilen und «-------- Weitergeleitete Nachricht --------»
    while (container.firstChild && container.firstChild !== table) container.firstChild.remove()
    for (let next = table.nextSibling; next && isBlankLine(next); next = table.nextSibling) {
      next.remove()
    }
    table.replaceWith(replacement)
    return body.innerHTML
  }
  const prefix = [...body.children].find((child) => child.matches('.moz-cite-prefix'))
  if (!prefix) return originalMail
  prefix.replaceWith(replacement)
  return body.innerHTML
}
