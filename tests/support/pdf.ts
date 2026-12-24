/** Link auf Seite 1, auf eine Adresse oder eine Seite; `quads`: Flächen je Zeile statt `rect` */
interface TestLink {
  rect: readonly number[]
  quads?: readonly number[]
  to: string | number
}

/** Kleinstes PDF mit einer Zeile je Eintrag; `lines[i]` steht auf Seite i+1. Nur für Tests. */
export function makePdf(
  pages: readonly string[][],
  {
    width = 595,
    height = 842,
    links = [],
  }: { width?: number; height?: number; links?: readonly TestLink[] } = {},
): string {
  const objects: string[] = []
  const add = (content: string) => objects.push(content)
  const pageIds = pages.map((_, index) => 4 + index * 2)
  add('<< /Type /Catalog /Pages 2 0 R >>')
  add(
    `<< /Type /Pages /Count ${pages.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>`,
  )
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  const annotations = links.map(({ rect, quads, to }) => {
    const target =
      typeof to === 'number'
        ? `/Dest [${pageIds[to - 1]} 0 R /Fit]`
        : `/A << /S /URI /URI (${to}) >>`
    const areas = quads ? `/QuadPoints [${quads.join(' ')}]` : ''
    return `<< /Type /Annot /Subtype /Link /Rect [${rect.join(' ')}] ${areas} ${target} >>`
  })
  for (const [index, lines] of pages.entries()) {
    const annots = index === 0 ? `/Annots [${annotations.join(' ')}]` : ''
    const text = lines.map((line) => `(${line.replace(/[()\\]/g, '\\$&')}) Tj T*`).join('\n')
    const stream = `BT /F1 24 Tf 30 TL 60 ${height - 80} Td\n${text}\nET`
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 3 0 R >> >> ${annots} /Contents ${objects.length + 2} 0 R >>`,
    )
    add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
  }
  let body = '%PDF-1.4\n'
  const offsets = objects.map((content, index) => {
    const offset = body.length
    body += `${index + 1} 0 obj\n${content}\nendobj\n`
    return offset
  })
  const xref = offsets.map((offset) => `${`${offset}`.padStart(10, '0')} 00000 n \n`).join('')
  return `${body}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${body.length}\n%%EOF\n`
}
