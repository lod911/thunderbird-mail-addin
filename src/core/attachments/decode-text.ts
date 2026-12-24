export interface DecodedText {
  text: string
  /** Zum Anzeigen, etwa «UTF-8» */
  encoding: string
}

/** Steuerzeichen, die in Text nichts zu suchen haben; Tabulator, Zeilenende, ESC (Protokolle) schon */
const isControl = (byte: number) => byte < 32 && ![9, 10, 11, 12, 13, 27].includes(byte)
const SAMPLE_BYTES = 64_000

/**
 * Text aus Bytes: UTF-8, UTF-16 (auch ohne Kennzeichnung) oder Windows-1252. null, wenn es
 * Binärdaten sind. `isCut`: Der Rest der Datei fehlt, das letzte Zeichen kann angeschnitten sein.
 */
export function decodeText(bytes: Uint8Array, isCut = false): DecodedText | null {
  const [first, second, third] = bytes
  if (first === 0xef && second === 0xbb && third === 0xbf) return decode(bytes, 'utf-8', 'UTF-8')
  if (first === 0xff && second === 0xfe) return decode(bytes, 'utf-16le', 'UTF-16')
  if (first === 0xfe && second === 0xff) return decode(bytes, 'utf-16be', 'UTF-16')
  const sample = bytes.subarray(0, SAMPLE_BYTES)
  const wide = guessUtf16(sample)
  if (wide) return decode(bytes, wide, 'UTF-16')
  if (sample.includes(0)) return null
  const controls = sample.reduce((count, byte) => count + (isControl(byte) ? 1 : 0), 0)
  if (controls > sample.length / 100) return null
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true })
    return { text: decoder.decode(bytes, { stream: isCut }), encoding: 'UTF-8' }
  } catch {
    return decode(bytes, 'windows-1252', 'Windows-1252')
  }
}

const decode = (bytes: Uint8Array, label: string, encoding: string): DecodedText => ({
  text: new TextDecoder(label).decode(bytes),
  encoding,
})

/** Westlicher Text in UTF-16 hat in jedem Paar ein Nullbyte, immer an derselben Stelle. */
function guessUtf16(sample: Uint8Array): string | null {
  const pairs = Math.floor(sample.length / 2)
  if (pairs < 2) return null
  const zeros = [0, 0]
  for (let i = 0; i < pairs * 2; i++) {
    if (sample[i] === 0) zeros[i % 2] = (zeros[i % 2] ?? 0) + 1
  }
  const [even = 0, odd = 0] = zeros
  if (odd > pairs * 0.7 && even < pairs * 0.05) return 'utf-16le'
  if (even > pairs * 0.7 && odd < pairs * 0.05) return 'utf-16be'
  return null
}
