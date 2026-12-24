import type { Command } from '../../core/commands/registry'
import {
  CALLOUTS,
  calloutStyles,
  createCallout,
  createCodeBlock,
  createLabelledRule,
  createQuoteBlock,
  createRule,
  QUOTE_COLORS,
  RULES,
  type RuleStyle,
} from '../../editor-module/blocks/blocks'
import { codeText, highlightCode } from '../../editor-module/blocks/highlight'
import { CODE_LANGUAGES } from '../../editor-module/blocks/syntax'
import {
  ensurePlaceholder,
  firstCaretPoint,
  isBlank,
} from '../../editor-module/editing/delete-range'
import { isBlock, parentOf } from '../../editor-module/editing/dom'
import type { Edit } from '../../editor-module/editing/edit'
import type { Editor } from '../../editor-module/editor'
import {
  type Alignment,
  alignBlocks,
  applyParagraphStyle,
  insertBlock,
  PARAGRAPH_STYLES,
  type ParagraphStyle,
  paragraphStyleOf,
  setLineHeight,
  setParagraphSpacing,
} from '../../editor-module/format/blocks'
import {
  itemOf,
  type ListKind,
  listKindOf,
  toggleCheckMark,
  toggleList,
} from '../../editor-module/format/lists'
import type { App } from '../app'

const STYLE_NAMES: Record<string, { label: string; keywords: string[]; shortcut?: string }> = {
  standard: {
    label: 'Standard',
    keywords: ['normal', 'paragraph', 'absatz'],
    shortcut: 'Ctrl+Alt+0',
  },
  heading1: { label: 'Überschrift 1', keywords: ['heading 1', 'titel'], shortcut: 'Ctrl+Alt+1' },
  heading2: { label: 'Überschrift 2', keywords: ['heading 2', 'titel'], shortcut: 'Ctrl+Alt+2' },
  heading3: { label: 'Überschrift 3', keywords: ['heading 3', 'titel'], shortcut: 'Ctrl+Alt+3' },
  small: { label: 'Klein', keywords: ['small', 'fussnote'] },
}

export const paragraphStyles = PARAGRAPH_STYLES.map((style) => ({
  ...style,
  label: STYLE_NAMES[style.id]?.label ?? style.id,
}))

export const currentParagraphStyle = (editor: Editor): ParagraphStyle | null => {
  const [block] = editor.blocks
  return block ? paragraphStyleOf(block) : (PARAGRAPH_STYLES[0] ?? null)
}

const paragraphCommands = PARAGRAPH_STYLES.map((style): Command<App> => {
  const { label = style.id, keywords = [], shortcut } = STYLE_NAMES[style.id] ?? {}
  return {
    id: `style.${style.id}`,
    label: `Formatvorlage: ${label}`,
    keywords,
    ...(shortcut ? { shortcuts: [shortcut] } : {}),
    icon: 'paragraph',
    group: 'block',
    isActive: ({ editor }) => editor !== null && currentParagraphStyle(editor)?.id === style.id,
    run: ({ editor }) =>
      editor?.changeBlocks(`style.${style.id}`, (edit, blocks) =>
        applyParagraphStyle(edit, blocks, style),
      ),
  }
})

const ALIGNMENTS: [Alignment, string, string[], string][] = [
  ['left', 'Linksbündig', ['align left'], 'Ctrl+L'],
  ['center', 'Zentriert', ['align center', 'mitte'], 'Ctrl+E'],
  ['right', 'Rechtsbündig', ['align right'], 'Ctrl+R'],
  ['justify', 'Blocksatz', ['justify'], 'Ctrl+J'],
]

const alignmentCommands = ALIGNMENTS.map(
  ([align, label, keywords, shortcut]): Command<App> => ({
    id: `align.${align}`,
    label,
    keywords: [...keywords, 'ausrichtung'],
    shortcuts: [shortcut],
    icon: align,
    group: 'block',
    isActive: ({ editor }) => alignmentOf(editor) === align,
    run: ({ editor }) =>
      editor?.changeBlocks(`align.${align}`, (edit, blocks) => alignBlocks(edit, blocks, align)),
  }),
)

export function alignmentOf(editor: Editor | null): Alignment {
  const [block] = editor?.blocks ?? []
  if (!block) return 'left'
  const { textAlign } = getComputedStyle(block)
  return textAlign === 'center' || textAlign === 'right' || textAlign === 'justify'
    ? textAlign
    : 'left'
}

const LISTS: [ListKind, string, string[], string][] = [
  ['bullet', 'Aufzählung', ['bullet list', 'liste', 'punkte'], 'Ctrl+Shift+L'],
  ['number', 'Nummerierung', ['numbered list', 'liste', 'zahlen'], 'Ctrl+Shift+N'],
  ['check', 'Checkliste', ['checklist', 'todo', 'liste', 'kästchen'], 'Ctrl+Shift+K'],
]

const listCommands = LISTS.map(
  ([kind, label, keywords, shortcut]): Command<App> => ({
    id: `list.${kind}`,
    label,
    keywords,
    shortcuts: [shortcut],
    icon: kind,
    group: 'block',
    isActive: ({ editor }) => {
      const item = editor?.selection && itemOf(editor.selection.anchor.node, editor.root)
      return item ? listKindOf(parentOf(item) as Element) === kind : false
    },
    run: ({ editor }) =>
      editor?.changeBlocks(`list.${kind}`, (edit, blocks) => toggleList(edit, blocks, kind)),
  }),
)

/** Argument ist der CSS-Wert; die Palette versteht «Zeilenabstand 1.5». */
const spacing = (
  id: string,
  label: string,
  keywords: string[],
  apply: (edit: Edit, blocks: Element[], value: string) => void,
  pattern: RegExp,
  unit: string,
): Command<App> => ({
  id,
  label,
  keywords,
  icon: 'spacing',
  group: 'block',
  run: (app, argument) => {
    if (!argument) app.update({ popover: 'spacing' })
    else app.editor?.changeBlocks(id, (edit, blocks) => apply(edit, blocks, argument))
  },
  parseArgument: (text) => {
    const value = pattern.exec(text.trim())?.[1]?.replace(',', '.')
    return value ? { argument: `${value}${unit}`, label: `${label}: ${value}${unit}` } : null
  },
})

/** Markierter Inhalt als Text (für Code) bzw. als Knoten; leer ohne Markierung. */
function takeSelection(edit: Edit, editor: Editor): Node[] {
  if (editor.isCollapsed || editor.cells.length > 0) return []
  const blocks = editor.blocks
  const nodes: Node[] = []
  for (const block of blocks) {
    if (isBlank(block)) continue
    if (nodes.length > 0) nodes.push(document.createElement('br'))
    nodes.push(...[...block.childNodes].map((node) => node.cloneNode(true)))
  }
  const [first] = blocks
  if (!first || nodes.length === 0) return []
  // Die Absätze der Markierung wandern in den Block: hinten beginnen, vorne bleibt einer leer
  for (const block of blocks.slice(1).reverse()) {
    if (/^(P|H[1-6]|DIV|PRE)$/.test(block.tagName)) edit.removeNode(block)
  }
  for (const node of [...first.childNodes]) edit.removeNode(node)
  ensurePlaceholder(edit, first)
  edit.setCaret(firstCaretPoint(first))
  return nodes
}

function insertOwnBlock(
  { editor }: App,
  source: string,
  create: (content: Node[]) => Element,
  caretIn: string | null,
): void {
  editor?.run(source, (edit) => {
    const block = create(takeSelection(edit, editor))
    insertBlock(edit, block)
    const target = caretIn ? block.querySelector(caretIn) : block.nextElementSibling
    if (!target) return
    const last = target.lastChild
    edit.setCaret(
      last instanceof Text ? { node: last, offset: last.length } : firstCaretPoint(target),
    )
  })
}

const linesOf = (nodes: readonly Node[]): string => {
  const holder = document.createElement('pre')
  holder.append(...nodes)
  return codeText(holder)
}

export const ruleById = (id: string | undefined): RuleStyle =>
  RULES.find((rule) => rule.id === id) ?? (RULES[0] as RuleStyle)

const blockCommands: Command<App>[] = [
  {
    id: 'block.code',
    label: 'Code-Block',
    keywords: ['code block', 'quelltext', 'source'],
    shortcuts: ['Ctrl+Alt+C'],
    icon: 'codeBlock',
    group: 'insert',
    run: (app, argument) => {
      const language = argument || app.settings.codeLanguage
      insertOwnBlock(
        app,
        'block.code',
        (content) => createCodeBlock(linesOf(content), language),
        'pre',
      )
      const block = app.editor?.closest<HTMLElement>('table.block-code')
      if (block) app.editor?.run('block.highlight', (edit) => highlightCode(edit, block))
    },
    parseArgument: (text) => {
      const wanted = /^code(?:-?block)?\s+(\S+)$/i.exec(text.trim())?.[1]?.toLowerCase()
      const language = CODE_LANGUAGES.find(
        ({ id, name }) => wanted && (id === wanted || name.toLowerCase().includes(wanted)),
      )
      return language ? { argument: language.id, label: `Code-Block: ${language.name}` } : null
    },
  },
  {
    id: 'block.codeLanguage',
    label: 'Sprache des Code-Blocks',
    keywords: ['syntax', 'language'],
    group: 'block',
    isEnabled: ({ editor }) => editor?.closest('table.block-code') != null,
    run: (app, argument) => {
      const block = app.editor?.closest<HTMLElement>('table.block-code')
      if (!block || !argument) return
      app.editor?.run('block.codeLanguage', (edit) => {
        edit.setAttribute(block, 'class', `block-code language-${argument}`)
        highlightCode(edit, block)
      })
      app.changeSettings({ codeLanguage: argument })
    },
  },
  {
    id: 'block.quote',
    label: 'Zitatblock',
    keywords: ['quote', 'zitat', 'blockquote'],
    shortcuts: ['Ctrl+Shift+Q'],
    icon: 'quote',
    group: 'insert',
    run: (app, argument) =>
      insertOwnBlock(
        app,
        'block.quote',
        (content) => createQuoteBlock(content, QUOTE_COLORS[0], argument ?? ''),
        'p',
      ),
  },
  {
    id: 'block.quoteColor',
    label: 'Farbe des Zitatbalkens',
    keywords: ['quote color'],
    group: 'block',
    isEnabled: ({ editor }) => editor?.closest('table.block-quote') != null,
    run: ({ editor }, argument) => {
      const cell = editor?.closest<HTMLElement>('table.block-quote')?.querySelector('td')
      if (!cell || !argument) return
      editor?.run('block.quoteColor', (edit) =>
        edit.setStyle(cell, 'border-left', `4px solid ${argument}`),
      )
    },
  },
  {
    id: 'block.quoteSource',
    label: 'Quellenangabe zum Zitat',
    keywords: ['quote source', 'quelle', 'autor'],
    group: 'block',
    isEnabled: ({ editor }) => editor?.closest('table.block-quote') != null,
    run: ({ editor }) => {
      const cell = editor?.closest<HTMLElement>('table.block-quote')?.querySelector('td')
      if (!cell) return
      editor?.run('block.quoteSource', (edit) => {
        const line = document.createElement('p')
        line.setAttribute('style', 'margin: 4px 0px 0px; font-size: 9pt; color: #57606a;')
        const text = document.createTextNode('– Quelle')
        line.append(text)
        edit.insertNode(line, cell, null)
        edit.selection = {
          anchor: { node: text, offset: 2 },
          focus: { node: text, offset: text.length },
        }
      })
    },
  },
  ...CALLOUTS.map(
    (style): Command<App> => ({
      id: `callout.${style.id}`,
      label: `Hinweis-Box: ${style.name}`,
      keywords: ['callout', 'hinweis', 'box', style.id],
      icon: 'callout',
      group: 'insert',
      isActive: ({ editor }) => editor?.closest(`table.callout-${style.id}`) != null,
      run: (app) => {
        const { editor } = app
        const existing = editor?.closest<HTMLTableElement>('table.block-callout')
        if (!editor || !existing) {
          insertOwnBlock(
            app,
            `callout.${style.id}`,
            (content) => createCallout(content, style),
            'td + td p',
          )
          return
        }
        editor.run(`callout.${style.id}`, (edit) => {
          edit.setAttribute(existing, 'class', `block-callout callout-${style.id}`)
          const [icon, text] = existing.rows[0]?.cells ?? []
          const styles = calloutStyles(style)
          if (icon) {
            edit.setAttribute(icon, 'style', styles[0])
            for (const node of [...icon.childNodes]) edit.removeNode(node)
            edit.insertNode(document.createTextNode(style.icon), icon, null)
          }
          if (text) edit.setAttribute(text, 'style', styles[1])
        })
      },
    }),
  ),
  {
    id: 'block.remove',
    label: 'Block auflösen (Text behalten)',
    keywords: ['unwrap', 'remove block'],
    icon: 'unwrap',
    group: 'block',
    isEnabled: ({ editor }) => editor?.closest(OWN_TEXT_BLOCK) != null,
    run: ({ editor }) => {
      const block = editor?.closest<HTMLTableElement>(OWN_TEXT_BLOCK)
      if (!block) return
      editor?.run('block.remove', (edit) => {
        const cells = [...(block.rows[0]?.cells ?? [])]
        const content = cells.at(-1)
        if (!content) return
        for (const child of [...content.childNodes]) {
          if (child instanceof HTMLPreElement) {
            for (const line of codeText(child).replace(/\n$/, '').split('\n')) {
              const p = document.createElement('p')
              p.append(line.replace(/^ +/, (run) => '\u00a0'.repeat(run.length)))
              edit.insertNode(p, parentOf(block), block)
              ensurePlaceholder(edit, p)
            }
          } else if (isBlock(child)) {
            edit.moveNode(child, parentOf(block), block)
            if (child instanceof HTMLParagraphElement) edit.setAttribute(child, 'style', null)
          } else {
            const p = document.createElement('p')
            edit.insertNode(p, parentOf(block), block)
            edit.moveNode(child, p, null)
          }
        }
        const previous = block.previousSibling
        edit.removeNode(block)
        if (previous) edit.setCaret(firstCaretPoint(previous))
      })
    },
  },
  {
    id: 'block.delete',
    label: 'Block löschen',
    keywords: ['delete block'],
    icon: 'trash',
    group: 'block',
    isEnabled: ({ editor }) => editor?.closest('table[role="presentation"]') != null,
    run: ({ editor }) => {
      const block = editor?.closest('table[role="presentation"]')
      if (!block) return
      editor?.run('block.delete', (edit) => {
        const next = block.nextElementSibling ?? block.previousElementSibling
        edit.removeNode(block)
        if (next) edit.setCaret(firstCaretPoint(next))
      })
    },
  },
  ...RULES.map(
    (style): Command<App> => ({
      id: `rule.${style.id}`,
      label: `Trennlinie: ${style.name}`,
      keywords: ['divider', 'horizontal rule', 'linie'],
      icon: 'rule',
      group: 'insert',
      run: (app) => insertOwnBlock(app, 'block.rule', () => createRule(style), null),
    }),
  ),
  {
    id: 'rule.text',
    label: 'Trennlinie mit Text …',
    keywords: ['divider with text', 'linie', 'abschnitt'],
    icon: 'rule',
    group: 'insert',
    run: (app, argument) => {
      if (!argument) app.update({ dialog: { kind: 'divider' } })
      else {
        insertOwnBlock(
          app,
          'block.rule',
          () => createLabelledRule(ruleById('thin'), argument),
          null,
        )
      }
    },
  },
]

/** Blöcke, deren Inhalt der User schreibt */
const OWN_TEXT_BLOCK = 'table.block-code, table.block-quote, table.block-callout'

export const blockAndParagraphCommands: Command<App>[] = [
  ...paragraphCommands,
  ...alignmentCommands,
  ...listCommands,
  {
    id: 'list.indent',
    label: 'Einrücken',
    keywords: ['indent', 'ebene tiefer'],
    icon: 'indent',
    group: 'block',
    run: ({ editor }) => {
      if (!editor || editor.shiftListLevel('in')) return
      changeIndent(editor, 28)
    },
  },
  {
    id: 'list.outdent',
    label: 'Ausrücken',
    keywords: ['outdent', 'ebene höher'],
    icon: 'outdent',
    group: 'block',
    run: ({ editor }) => {
      if (!editor || editor.shiftListLevel('out')) return
      changeIndent(editor, -28)
    },
  },
  {
    id: 'list.toggleCheck',
    label: 'Kästchen abhaken',
    keywords: ['check', 'toggle', 'erledigt'],
    shortcuts: ['Ctrl+Shift+Enter'],
    group: 'block',
    isEnabled: ({ editor }) => (editor?.selectedItems.length ?? 0) > 0,
    run: ({ editor }) => {
      const items = editor?.selectedItems ?? []
      editor?.run('list.toggleCheck', (edit) => {
        for (const item of items) toggleCheckMark(edit, item)
      })
    },
  },
  spacing(
    'paragraph.lineHeight',
    'Zeilenabstand',
    ['line height', 'line spacing'],
    setLineHeight,
    /^(?:zeilenabstand|line height)\s+(\d(?:[.,]\d+)?)$/i,
    '',
  ),
  spacing(
    'paragraph.spacing',
    'Absatzabstand',
    ['paragraph spacing'],
    setParagraphSpacing,
    /^(?:absatz)?abstand\s+(\d{1,2})(?:\s*px)?$/i,
    'px',
  ),
  ...blockCommands,
]

function changeIndent(editor: Editor, step: number): void {
  editor.changeBlocks(step > 0 ? 'list.indent' : 'list.outdent', (edit, blocks) => {
    for (const block of blocks as HTMLElement[]) {
      if (block instanceof HTMLTableCellElement) continue
      const next = Math.max(0, (Number.parseFloat(block.style.marginLeft) || 0) + step)
      edit.setStyle(block, 'margin-left', next ? `${next}px` : null)
    }
  })
}
