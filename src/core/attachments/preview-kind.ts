/** Welcher Betrachter einen Anhang zeigt. */
export type PreviewKind = 'image' | 'pdf' | 'text' | 'csv' | 'mail' | 'zip' | 'calendar' | 'contact'

/** Steht gleich in `experiment/attachment-viewer.js`, das keine Module laden kann. */
export const PROGRAM_NAME =
  /\.(exe|com|bat|cmd|scr|pif|msi|msp|mst|msc|cpl|dll|jar|js|jse|vbs|vbe|wsf|wsh|ws|ps1|psm1|psd1|hta|lnk|reg|inf|scf|url|appref-ms|application|gadget|xll|sh|bash|command|run|bin|app|dmg|pkg|appimage|desktop|deb|rpm|py|pyw|pl|rb)$/i

/** Programme und Skripte: Der Editor zeigt und öffnet sie nicht. */
export const isProgram = (name: string) => PROGRAM_NAME.test(name)

const BY_EXTENSION: Record<PreviewKind, string> = {
  image: 'png jpg jpeg jfif gif webp bmp avif svg ico',
  pdf: 'pdf',
  text: 'txt text log md markdown json jsonl xml yaml yml toml ini cfg conf properties env sql css scss ts tsx jsx c h cpp hpp cs java go rs kt swift php lua r tex bib srt vtt diff patch gpx kml geojson asc sig',
  csv: 'csv tsv tab',
  mail: 'eml',
  zip: 'zip',
  calendar: 'ics ical ifb vcs',
  contact: 'vcf vcard',
}

/** Nur für Dateien ohne Endung. HTML, Audio, Video und Office fehlen mit Absicht (zu unsicher). */
const BY_TYPE: readonly [RegExp, PreviewKind][] = [
  [/^image\/(png|jpeg|gif|webp|bmp|avif|svg\+xml|x-icon|vnd\.microsoft\.icon)$/, 'image'],
  [/^application\/pdf$/, 'pdf'],
  [/^text\/plain$/, 'text'],
  [/^text\/(csv|tab-separated-values)$/, 'csv'],
  [/^message\/rfc822$/, 'mail'],
  [/^application\/(zip|x-zip-compressed)$/, 'zip'],
  [/^text\/calendar$/, 'calendar'],
  [/^text\/(x-)?vcard$/, 'contact'],
]

const kinds = new Map(
  Object.entries(BY_EXTENSION).flatMap(([kind, list]) =>
    list.split(' ').map((extension) => [extension, kind as PreviewKind] as const),
  ),
)

/** Kurze Endung am Schluss des Namens, klein geschrieben */
const extensionOf = (name: string) => /\.([a-z\d-]{1,12})$/i.exec(name)?.[1]?.toLowerCase()

/**
 * Art der Vorschau; null, wenn es keine gibt. Es gilt die Endung, wie beim Öffnen unter Windows:
 * Den Typ behauptet der Absender, und er stimmt oft nicht.
 */
export function previewKind(name: string, type: string): PreviewKind | null {
  const extension = extensionOf(name)
  if (extension) return kinds.get(extension) ?? null
  const plainType = type.split(';')[0]?.trim().toLowerCase() ?? ''
  return BY_TYPE.find(([pattern]) => pattern.test(plainType))?.[1] ?? null
}
