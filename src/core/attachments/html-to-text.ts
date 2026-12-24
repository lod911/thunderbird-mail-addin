const BLOCKS = new Set(
  'ADDRESS ARTICLE ASIDE BLOCKQUOTE CENTER DD DIV DL DT FIELDSET FIGURE FOOTER FORM H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN NAV OL P PRE SECTION TABLE TR UL'.split(
    ' ',
  ),
)
const PARAGRAPHS = new Set('BLOCKQUOTE H1 H2 H3 H4 H5 H6 OL P PRE TABLE UL'.split(' '))
const HIDDEN = 'script, style, head, title, template, noscript, object, svg, [hidden]'

/**
 * Reiner Text aus HTML, mit Absätzen und Zeilen. Der Parser baut ein Dokument ohne Fenster: Darin
 * läuft kein Skript, und es lädt keine Bilder.
 */
export function htmlToText(html: string): string {
  const { body } = new DOMParser().parseFromString(html, 'text/html')
  for (const element of body.querySelectorAll(HIDDEN)) element.remove()
  let text = ''
  const breakLine = (lines: number) => {
    text = text.replace(/[ \t]+$/, '')
    if (text === '') return
    const present = /\n*$/.exec(text)?.[0].length ?? 0
    text += '\n'.repeat(Math.max(0, lines - present))
  }
  const visit = (node: Node, isPre: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.nodeValue ?? ''
      if (isPre) text += value
      else {
        const joined = value.replace(/[ \t\r\n]+/g, ' ')
        text += /(^|\s)$/.test(text) ? joined.replace(/^ /, '') : joined
      }
      return
    }
    const name = node.nodeName
    if (name === 'BR') {
      text = `${text.replace(/ +$/, '')}\n`
      return
    }
    const lines = PARAGRAPHS.has(name) ? 2 : BLOCKS.has(name) ? 1 : 0
    if (lines) breakLine(lines)
    if (name === 'LI') text += '• '
    for (const child of node.childNodes) visit(child, isPre || name === 'PRE')
    if (name === 'TD' || name === 'TH') text += '\t'
    if (lines) breakLine(lines)
  }
  visit(body, false)
  return text.replace(/\n{3,}/g, '\n\n').trim()
}
