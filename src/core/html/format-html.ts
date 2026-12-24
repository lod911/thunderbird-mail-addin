import { isAtomic, isBlock, isBreak, isText } from '../../editor-module/editing/dom'

/**
 * Schreibt HTML lesbar untereinander. Zeilenumbrüche kommen nur dorthin, wo sie nichts
 * bedeuten (zwischen Blöcke); der Inhalt ist danach derselbe.
 */
export function formatHtml(html: string): string {
  const template = document.createElement('template')
  template.innerHTML = html
  return formatChildren(template.content, 0).trim()
}

const indent = (depth: number) => '  '.repeat(depth)

const shellOf = (element: Element): [string, string] => {
  const shell = (element.cloneNode(false) as Element).outerHTML
  const end = `</${element.tagName.toLowerCase()}>`
  return shell.endsWith(end) ? [shell.slice(0, -end.length), end] : [shell, '']
}

/** Nur Blöcke, kein Text dazwischen: Dann ist Leerraum bedeutungslos. */
const hasOnlyBlocks = (parent: ParentNode & Node) =>
  parent.childNodes.length > 0 &&
  [...parent.childNodes].every(
    (node) => isBlock(node) || (isText(node) && /^[ \t\n\r\f]*$/.test(node.data)),
  )

function formatChildren(parent: ParentNode & Node, depth: number): string {
  let result = ''
  let line = ''
  const flush = () => {
    if (line.trim()) result += `${indent(depth)}${line.trim()}\n`
    line = ''
  }
  for (const node of parent.childNodes) {
    if (isBlock(node)) {
      flush()
      result += formatBlock(node, depth)
    } else if (isText(node)) {
      line += escapeText(node.data.replace(/[ \t\n\r\f]+/g, ' '))
    } else if (node instanceof Element) {
      line += node.outerHTML
      if (isBreak(node) && parent instanceof DocumentFragment) flush()
    }
  }
  flush()
  return result
}

function formatBlock(element: Element, depth: number): string {
  const [start, end] = shellOf(element)
  const { outerHTML, innerHTML } = element
  if (element.tagName === 'PRE' || isAtomic(element)) return `${indent(depth)}${outerHTML}\n`
  if (!hasOnlyBlocks(element)) {
    return `${indent(depth)}${start}${innerHTML.replace(/[\t\n\r\f]+/g, ' ')}${end}\n`
  }
  return `${indent(depth)}${start}\n${formatChildren(element, depth + 1)}${indent(depth)}${end}\n`
}

function escapeText(text: string): string {
  const holder = document.createElement('span')
  holder.append(text)
  return holder.innerHTML
}

/** Gegenstück: nimmt den Leerraum zwischen Blöcken wieder weg. */
export function parseFormattedHtml(html: string): string {
  const template = document.createElement('template')
  template.innerHTML = html
  const clean = (parent: ParentNode & Node) => {
    if (parent instanceof Element && parent.tagName === 'PRE') return
    const blocks = [...parent.childNodes].some((node) => isBlock(node))
    for (const node of [...parent.childNodes]) {
      if (isText(node)) {
        const isGap = /^[ \t\n\r\f]*$/.test(node.data)
        const besideBlock =
          (!node.previousSibling || isBlock(node.previousSibling)) &&
          (!node.nextSibling || isBlock(node.nextSibling))
        if (isGap && blocks && besideBlock) node.remove()
        else if (/\n/.test(node.data)) {
          // Zeilenumbrüche und Einrückung aus dem Quelltext sind nur Leerraum
          let text = node.data.replace(/[ \t\r\f]*\n[ \t\n\r\f]*/g, ' ')
          const edge = (sibling: Node | null) =>
            sibling === null || isBlock(sibling) || isBreak(sibling)
          if (edge(node.previousSibling)) text = text.trimStart()
          if (edge(node.nextSibling)) text = text.trimEnd()
          if (text) node.data = text
          else node.remove()
        }
      } else if (node instanceof Element) clean(node)
    }
  }
  clean(template.content)
  return template.innerHTML
}
