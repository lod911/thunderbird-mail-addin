/**
 * Ein Stück «&…-» der Schreibweise, in der IMAP-Server Ordnernamen führen (RFC 3501, 5.1.3): Base64
 * mit «,» statt «/», darin UTF-16. `null`: Das ist keine solche Stelle.
 */
function decodePart(part: string): string | null {
  let bytes: string
  try {
    bytes = atob(part.replaceAll(',', '/'))
  } catch {
    return null
  }
  if (bytes.length === 0 || bytes.length % 2 !== 0) return null
  let text = ''
  for (let at = 0; at < bytes.length; at += 2) {
    text += String.fromCharCode(bytes.charCodeAt(at) * 256 + bytes.charCodeAt(at + 1))
  }
  return text
}

/**
 * Der lesbare Name eines Ordners, den Thunderbird nicht mehr kennt, aus seinem Pfad. Sonst nennt
 * Thunderbird den Namen selbst; aus dem Pfad ist er nur geraten.
 */
export function folderNameOf(path: string): string {
  const last = path.slice(path.lastIndexOf('/') + 1)
  return last.replace(/&([A-Za-z0-9+,]*)-/g, (found, part: string) =>
    part === '' ? '&' : (decodePart(part) ?? found),
  )
}
