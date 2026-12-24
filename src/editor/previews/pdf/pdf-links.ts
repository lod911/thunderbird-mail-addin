import type { PDFDocumentProxy } from 'pdfjs-dist'

/** Adresse im Netz oder Ziel im selben PDF (Name oder ausgeschriebenes Ziel) */
export type LinkTarget = { url: string } | { dest: string | unknown[] }

export interface PdfLink {
  target: LinkTarget
  /** Flächen in PDF-Punkten; ein umbrochener Link hat eine je Zeile */
  boxes: readonly Box[]
}

type Box = readonly [left: number, bottom: number, right: number, top: number]

/** Was pdf.js über eine Anmerkung liefert, soweit es für Links zählt */
interface Annotation {
  subtype?: string
  url?: string
  dest?: string | unknown[] | null
  rect: number[]
  quadPoints?: ArrayLike<number> | null
}

export function linksFrom(annotations: readonly Annotation[]): PdfLink[] {
  return annotations.flatMap((annotation) => {
    const target = annotation.subtype === 'Link' ? targetOf(annotation) : null
    return target ? [{ target, boxes: boxesOf(annotation) }] : []
  })
}

export function linkAt(links: readonly PdfLink[], x: number, y: number): PdfLink | null {
  const isInside = ([left, bottom, right, top]: Box) =>
    x >= left && x <= right && y >= bottom && y <= top
  // Der letzte liegt zuoberst
  return links.findLast(({ boxes }) => boxes.some(isInside)) ?? null
}

/** Seitenzahl eines Ziels im PDF; `null`, wenn es ins Leere zeigt */
export async function pageOf(
  doc: PDFDocumentProxy,
  dest: string | unknown[],
): Promise<number | null> {
  const [page] = (typeof dest === 'string' ? await doc.getDestination(dest) : dest) ?? []
  if (typeof page === 'number') return page + 1
  if (!page) return null
  return (await doc.getPageIndex(page as Parameters<typeof doc.getPageIndex>[0])) + 1
}

function targetOf({ url, dest }: Annotation): LinkTarget | null {
  // Anderes als Webadressen öffnet Thunderbird nicht (`windows.openDefaultBrowser`)
  if (url) return /^https?:/i.test(url) ? { url } : null
  return dest ? { dest } : null
}

function boxesOf({ rect, quadPoints }: Annotation): Box[] {
  const points = Array.from(quadPoints?.length ? quadPoints : rect)
  const perBox = quadPoints?.length ? 8 : 4
  const boxes: Box[] = []
  for (let at = 0; at < points.length; at += perBox) {
    const box = points.slice(at, at + perBox)
    const xs = box.filter((_, index) => index % 2 === 0)
    const ys = box.filter((_, index) => index % 2 === 1)
    boxes.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)])
  }
  return boxes
}
