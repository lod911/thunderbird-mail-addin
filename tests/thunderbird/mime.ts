// Zerlegt eine gesendete Mail so weit, dass Anhänge mit ihrem Inhalt vergleichbar sind.

export interface MimePart {
  headers: Map<string, string>
  /** Dateiname; null bei Text und eingebetteten Teilen ohne Namen */
  fileName: string | null
  isInline: boolean
  content: Buffer
}

/** Alle Teile der Mail ohne ihre Behälter (multipart/…). `source` enthält ein Zeichen pro Byte. */
export function mimeParts(source: string): MimePart[] {
  const end = source.indexOf('\r\n\r\n')
  const headers = parseHeaders(source.slice(0, end))
  const body = source.slice(end + 4)
  const type = headers.get('content-type') ?? ''
  const boundary = /^multipart\/.*boundary="?([^";]+)"?/i.exec(type)?.[1]
  if (boundary) {
    const [, ...sections] = `\r\n${body}`.split(`\r\n--${boundary}`)
    return sections
      .filter((section) => !section.startsWith('--'))
      .flatMap((section) => mimeParts(section.replace(/^[ \t]*\r\n/, '')))
  }
  const disposition = headers.get('content-disposition') ?? ''
  return [
    {
      headers,
      fileName: fileNameIn(disposition),
      isInline: /^inline/i.test(disposition),
      content: decode(body, headers.get('content-transfer-encoding') ?? '7bit'),
    },
  ]
}

function parseHeaders(head: string): Map<string, string> {
  const lines = head.replace(/\r\n[ \t]+/g, ' ').split('\r\n')
  return new Map(
    lines.map((line) => {
      const colon = line.indexOf(':')
      return [line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim()]
    }),
  )
}

/** Auch lange und nicht englische Namen, die nach RFC 2231 verschlüsselt und zerteilt sind. */
function fileNameIn(disposition: string): string | null {
  const pieces = [...disposition.matchAll(/filename(?:\*\d+)?(\*?)=(?:"([^"]*)"|([^;\s]*))/gi)]
  if (pieces.length === 0) return null
  return pieces
    .map(([, encoded, quoted, plain = '']) => {
      const text = quoted ?? plain
      return encoded ? decodeURIComponent(text.replace(/^UTF-8''/i, '')) : text
    })
    .join('')
}

function decode(body: string, encoding: string): Buffer {
  if (/base64/i.test(encoding)) return Buffer.from(body, 'base64')
  if (/quoted-printable/i.test(encoding)) {
    const text = body
      .replace(/=\r\n/g, '')
      .replace(/=([\dA-F]{2})/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
    return Buffer.from(text, 'latin1')
  }
  return Buffer.from(body, 'latin1')
}
