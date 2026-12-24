import { type DecodedText, decodeText } from '../../core/attachments/decode-text'

/** Mehr liest niemand in einer Vorschau, und der Editor bleibt flüssig */
export const TEXT_LIMIT = 1_000_000

export interface FileText extends DecodedText {
  /** Nur der Anfang der Datei */
  isCut: boolean
}

/** Anfang der Datei als Text; null, wenn sie Binärdaten enthält. */
export async function readText(file: File): Promise<FileText | null> {
  const isCut = file.size > TEXT_LIMIT
  const bytes = new Uint8Array(await file.slice(0, TEXT_LIMIT).arrayBuffer())
  const decoded = decodeText(bytes, isCut)
  return decoded && { ...decoded, isCut }
}
