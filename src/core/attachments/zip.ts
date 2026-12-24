export interface ZipEntry {
  name: string
  /** Bytes nach dem Entpacken */
  size: number
  isFolder: boolean
  isEncrypted: boolean
}

export interface ZipListing {
  entries: ZipEntry[]
  /** Dateien und Ordner insgesamt; mehr als `entries`, wenn die Liste gekürzt ist */
  count: number
}

const END = 0x06054b50
const END_64 = 0x06064b50
const END_64_LOCATOR = 0x07064b50
const CENTRAL = 0x02014b50
const END_SIZE = 22
const MAX_COMMENT = 65_535
/** Ein Verzeichnis kann beliebig gross behauptet sein */
const MAX_DIRECTORY = 20_000_000
const MAX_ENTRIES = 5000

/** Zeichensatz alter ZIP-Programme (Codepage 437), obere Hälfte */
const CP437 =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0'

/**
 * Liest nur das Verzeichnis am Ende der Datei; entpackt nichts. null, wenn es kein lesbares ZIP ist.
 */
export async function listZip(file: Blob): Promise<ZipListing | null> {
  const tailStart = Math.max(0, file.size - END_SIZE - MAX_COMMENT)
  const tail = await viewOf(file, tailStart, file.size)
  const end = findEnd(tail)
  if (end < 0) return null
  let count = tail.getUint16(end + 10, true)
  let size = tail.getUint32(end + 12, true)
  let offset = tail.getUint32(end + 16, true)
  if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) {
    const large = await readEnd64(file, tail, end)
    if (!large) return null
    ;({ count, size, offset } = large)
  }
  if (offset + size > file.size) return null
  const directory = await viewOf(file, offset, offset + Math.min(size, MAX_DIRECTORY))
  return { entries: readDirectory(directory), count }
}

const viewOf = async (file: Blob, start: number, end: number) =>
  new DataView(await file.slice(start, end).arrayBuffer())

function findEnd(tail: DataView): number {
  for (let at = tail.byteLength - END_SIZE; at >= 0; at--) {
    if (tail.getUint32(at, true) === END) return at
  }
  return -1
}

async function readEnd64(file: Blob, tail: DataView, end: number) {
  const locator = end - 20
  if (locator < 0 || tail.getUint32(locator, true) !== END_64_LOCATOR) return null
  const at = Number(tail.getBigUint64(locator + 8, true))
  const record = await viewOf(file, at, at + 56)
  if (record.byteLength < 56 || record.getUint32(0, true) !== END_64) return null
  return {
    count: Number(record.getBigUint64(32, true)),
    size: Number(record.getBigUint64(40, true)),
    offset: Number(record.getBigUint64(48, true)),
  }
}

function readDirectory(directory: DataView): ZipEntry[] {
  const entries: ZipEntry[] = []
  let at = 0
  while (at + 46 <= directory.byteLength && entries.length < MAX_ENTRIES) {
    if (directory.getUint32(at, true) !== CENTRAL) break
    const flags = directory.getUint16(at + 8, true)
    const nameLength = directory.getUint16(at + 28, true)
    const extraLength = directory.getUint16(at + 30, true)
    const commentLength = directory.getUint16(at + 32, true)
    const extraStart = at + 46 + nameLength
    if (extraStart + extraLength > directory.byteLength) break
    const bytes = new Uint8Array(directory.buffer, directory.byteOffset + at + 46, nameLength)
    const name = decodeName(bytes)
    let size = directory.getUint32(at + 24, true)
    if (size === 0xffffffff) size = readSize64(directory, extraStart, extraLength) ?? size
    entries.push({
      name,
      size,
      isFolder: /[/\\]$/.test(name),
      isEncrypted: (flags & 1) !== 0,
    })
    at = extraStart + extraLength + commentLength
  }
  return entries
}

/** Zusatzfeld 1 trägt die Grösse über 4 GB, sie steht darin zuvorderst. */
function readSize64(directory: DataView, start: number, length: number): number | null {
  let at = start
  while (at + 4 <= start + length) {
    const size = directory.getUint16(at + 2, true)
    if (directory.getUint16(at, true) === 1 && size >= 8 && at + 12 <= start + length) {
      return Number(directory.getBigUint64(at + 4, true))
    }
    at += 4 + size
  }
  return null
}

/** Viele Programme schreiben UTF-8, ohne es zu sagen; alte schreiben Codepage 437. */
function decodeName(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return Array.from(bytes, (byte) =>
      byte < 128 ? String.fromCharCode(byte) : CP437[byte - 128],
    ).join('')
  }
}
