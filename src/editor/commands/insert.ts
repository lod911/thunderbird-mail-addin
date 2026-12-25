import type { Command } from '../../core/commands/registry'
import { withRecent } from '../../core/settings/settings'
import { type ButtonStyle, createButton } from '../../editor-module/blocks/blocks'
import { insertFragment } from '../../editor-module/editing/clipboard'
import { firstCaretPoint } from '../../editor-module/editing/delete-range'
import type { Edit } from '../../editor-module/editing/edit'
import { type PasteMode, parseFragment } from '../../editor-module/editor'
import { insertBlock } from '../../editor-module/format/blocks'
import type { App } from '../app'
import { selectedImage } from '../images'

/** Ergänzt fehlende Angaben: «example.com» → https, «a@b.ch» → mailto. */
export function completeUrl(input: string): string | null {
  const text = input.trim()
  if (!text || /\s/.test(text)) return null
  if (/^(https?:\/\/|mailto:|tel:)\S+$/i.test(text)) return text
  if (/^[^@/]+@[^@/]+\.[a-z]{2,}$/i.test(text)) return `mailto:${text}`
  if (/^[a-z][a-z\d+.-]*:/i.test(text) && !/^[^/]+:\d/.test(text)) return null
  return /^[^/]+\.[a-z]{2,}([:/?#]|$)/i.test(text) ? `https://${text}` : null
}

export const currentLink = (app: App): HTMLAnchorElement | null =>
  app.editor?.closest<HTMLAnchorElement>('a[href]') ?? null

/** Setzt einen Link auf die Markierung, ändert den bestehenden oder fügt neuen Text ein. */
export function setLink(app: App, url: string, text: string): void {
  const { editor } = app
  if (!editor) return
  const existing = currentLink(app)
  editor.run('insert.link', (edit) => {
    if (existing) {
      edit.setAttribute(existing, 'href', url)
      if (text && text !== existing.textContent) {
        for (const node of [...existing.childNodes]) edit.removeNode(node)
        const node = document.createTextNode(text)
        edit.insertNode(node, existing, null)
        edit.setCaret({ node, offset: node.length })
      }
      return
    }
    const selected = editor
      .selectedTexts()
      .map(({ data }) => data)
      .join('')
    if (!editor.isCollapsed && (!text || text === selected.trim())) {
      editor.changeFormatIn(edit, (format) => ({ ...format, link: url }))
      return
    }
    const link = document.createElement('a')
    link.href = url
    link.append(text || url.replace(/^(mailto:|tel:|https?:\/\/)/i, ''))
    const fragment = document.createDocumentFragment()
    fragment.append(link)
    insertFragment(edit, fragment)
  })
}

const PASTE_COMMANDS: [PasteMode, string, string[]][] = [
  ['default', 'Einfügen (wie Ctrl+V)', ['struktur behalten', 'schrift der mail']],
  ['source', 'Einfügen mit Originalformatierung', ['mit formatierung', 'keep source formatting']],
  ['plain', 'Einfügen ohne Formatierung', ['nur text', 'plain text', 'unformatted']],
  ['table', 'Einfügen als Tabelle', ['paste as table', 'excel', 'calc', 'csv']],
]

async function paste(app: App, mode: PasteMode): Promise<void> {
  // Beim ersten Mal fragt Thunderbird, und zwar im Hauptfenster hinter dem Editor
  const hint = setTimeout(
    () => app.showMessage('Bitte im Hauptfenster von Thunderbird den Zugriff erlauben (einmalig).'),
    500,
  )
  await app.services.requestClipboard()
  clearTimeout(hint)
  app.update({ message: null })
  if (app.editor?.pasteFromClipboard(mode) === false) {
    app.showMessage('Kein Zugriff auf die Zwischenablage. Drücke jetzt Ctrl+V, um so einzufügen.')
  }
}

/** Signatur des Absenders ans Ende des eigenen Texts; eine vorhandene wird ersetzt. */
async function insertSignature(app: App): Promise<void> {
  const html = await app.services.loadSignature()
  if (!html) {
    app.showMessage('Für diesen Absender ist in Thunderbird keine Signatur hinterlegt.', true)
    return
  }
  const signature = document.createElement('div')
  signature.className = 'moz-signature'
  signature.append(parseFragment(html))
  app.editor?.run('insert.signature', (edit) => {
    const existing = edit.root.querySelector('.moz-signature')
    if (existing) {
      edit.insertNode(signature, existing.parentNode as Node, existing)
      edit.removeNode(existing)
    } else edit.insertNode(signature, edit.root, null)
  })
  signature.scrollIntoView({ block: 'nearest' })
}

/** Öffnet «Zeit finden» in Linus-Kalender; die gewählten Zeiten kommen als Tabelle zurück. */
async function findTime(app: App): Promise<void> {
  if (await app.services.findTime?.()) return
  app.showMessage(
    '«Zeit finden» braucht das Add-in Linus-Kalender ab Version 1.1. Es hat nicht geantwortet.',
    true,
  )
}

/**
 * Die Tabelle aus «Zeit finden» an die Schreibmarke; sie sieht aus wie in Linus-Kalender.
 * false, wenn nichts einzufügen war.
 */
export const insertFindTable = (app: App, html: string): boolean =>
  app.editor?.insertHtml(html, true) ?? false

export function setButton(
  app: App,
  existing: HTMLElement | null,
  text: string,
  url: string,
  style: ButtonStyle,
  align: string,
): void {
  app.editor?.run('insert.button', (edit) => {
    const button = createButton(text, url, style)
    if (align !== 'left') {
      // Tabellen richten alle Clients über das Attribut aus
      button.setAttribute('align', align)
      if (align === 'center') button.style.margin = '12px auto'
    }
    if (existing) {
      edit.insertNode(button, existing.parentNode as Node, existing)
      edit.removeNode(existing)
    } else insertBlock(edit, button)
    const next = button.nextElementSibling
    if (next) edit.setCaret(firstCaretPoint(next))
  })
}

const imageCommand = (
  id: string,
  label: string,
  keywords: string[],
  icon: string | undefined,
  isActive: (image: HTMLImageElement) => boolean,
  change: (edit: Edit, image: HTMLImageElement, argument: string | undefined) => void,
): Command<App> => ({
  id,
  label: `Bild: ${label}`,
  keywords: ['image', 'bild', ...keywords],
  ...(icon ? { icon } : {}),
  group: 'block',
  isEnabled: (app) => selectedImage(app) !== null,
  isActive: (app) => {
    const image = selectedImage(app)
    return image !== null && isActive(image)
  },
  run: (app, argument) => {
    const image = selectedImage(app)
    if (image) app.editor?.run(id, (edit) => change(edit, image, argument))
  },
})

const imageFloat = (side: 'left' | 'right' | null, label: string, icon: string) =>
  imageCommand(
    `image.float.${side ?? 'none'}`,
    label,
    ['float', 'umfluss'],
    icon,
    (image) => (image.style.cssFloat || null) === side,
    (edit, image) => {
      edit.setStyle(image, 'float', side)
      edit.setAttribute(image, 'align', side)
      const margin = { left: '4px 14px 8px 0px', right: '4px 0px 8px 14px' }
      edit.setStyle(image, 'margin', side && margin[side])
    },
  )

export const insertCommands: Command<App>[] = [
  {
    id: 'insert.link',
    label: 'Link einfügen oder bearbeiten',
    keywords: ['link', 'hyperlink', 'url', 'verknüpfung'],
    shortcuts: ['Ctrl+K'],
    icon: 'link',
    group: 'insert',
    isActive: (app) => currentLink(app) !== null,
    run: (app, argument) => {
      const url = argument && completeUrl(argument)
      if (url) setLink(app, url, '')
      else app.update({ dialog: { kind: 'link' }, popover: null })
    },
    parseArgument: (text) => {
      const url = completeUrl(/^link\s+(\S+)$/i.exec(text.trim())?.[1] ?? '')
      return url ? { argument: url, label: `Link: ${url}` } : null
    },
  },
  {
    id: 'insert.unlink',
    label: 'Link entfernen',
    keywords: ['unlink', 'remove link'],
    icon: 'unlink',
    group: 'block',
    isEnabled: (app) => currentLink(app) !== null,
    run: (app) => {
      const link = currentLink(app)
      if (link) app.editor?.run('insert.unlink', (edit) => edit.unwrapElement(link))
    },
  },
  {
    id: 'insert.image',
    label: 'Bild einfügen …',
    keywords: ['insert image', 'foto', 'picture'],
    icon: 'image',
    group: 'insert',
    run: () => document.querySelector<HTMLInputElement>('input.image-file')?.click(),
  },
  {
    id: 'insert.attachment',
    label: 'Anhang hinzufügen …',
    keywords: ['attach file', 'attachment', 'datei anhängen', 'beilage'],
    icon: 'attachment',
    group: 'insert',
    isEnabled: ({ attachments, view }) => attachments !== undefined && !view.busy,
    run: () => document.querySelector<HTMLInputElement>('input.attachment-file')?.click(),
  },
  {
    id: 'insert.button',
    label: 'Button einfügen …',
    keywords: ['button', 'schaltfläche', 'call to action'],
    icon: 'button',
    group: 'insert',
    run: (app) =>
      app.update({
        dialog: {
          kind: 'button',
          block: app.editor?.closest<HTMLElement>('table.block-button') ?? null,
        },
        popover: null,
      }),
  },
  {
    id: 'insert.emoji',
    label: 'Emoji einfügen',
    keywords: ['emoji', 'smiley', 'symbol'],
    shortcuts: ['Ctrl+.'],
    icon: 'emoji',
    group: 'insert',
    run: (app, argument) => {
      if (!argument) {
        app.update({ popover: 'emoji' })
        return
      }
      app.editor?.run('insert.emoji', (edit) => {
        const fragment = document.createDocumentFragment()
        fragment.append(argument)
        insertFragment(edit, fragment)
      })
      app.changeSettings({ recentEmojis: withRecent(app.settings.recentEmojis, argument, 24) })
    },
  },
  {
    id: 'insert.signature',
    label: 'Signatur einfügen',
    keywords: ['signature', 'absender', 'unterschrift'],
    icon: 'signature',
    group: 'insert',
    isEnabled: ({ purpose }) => purpose !== 'signature',
    run: (app) => void insertSignature(app),
  },
  {
    id: 'insert.findTime',
    label: 'Zeit finden: Termine vorschlagen …',
    keywords: ['termin', 'vorschlag', 'kalender', 'linus-kalender', 'sitzung', 'find time'],
    icon: 'calendar',
    group: 'insert',
    isEnabled: ({ services }) => services.findTime !== undefined,
    run: (app) => void findTime(app),
  },
  ...PASTE_COMMANDS.map(
    ([mode, label, keywords]): Command<App> => ({
      id: `paste.${mode}`,
      label,
      keywords: ['paste', 'zwischenablage', ...keywords],
      icon: 'paste',
      group: 'insert',
      run: (app) => void paste(app, mode),
    }),
  ),
  {
    id: 'insert.date',
    label: 'Heutiges Datum einfügen',
    keywords: ['today', 'date', 'datum'],
    group: 'insert',
    run: ({ editor }) =>
      editor?.pastePlainText(
        new Date().toLocaleDateString('de-CH', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
        }),
      ),
  },
  imageCommand(
    'image.width',
    'Breite ändern',
    ['size', 'grösse'],
    undefined,
    () => false,
    (edit, image, argument) => {
      const natural = image.naturalWidth || 600
      const width = argument === 'original' ? natural : Math.min(natural, Number(argument) || 600)
      edit.setStyle(image, 'width', `${Math.round(width)}px`)
      edit.setStyle(image, 'height', null)
    },
  ),
  imageFloat(null, 'Im Text', 'imageInline'),
  imageFloat('left', 'Links, Text fliesst daneben', 'imageLeft'),
  imageFloat('right', 'Rechts, Text fliesst daneben', 'imageRight'),
  imageCommand(
    'image.border',
    'Rahmen ein/aus',
    ['border'],
    'borders',
    (image) => image.style.borderStyle === 'solid',
    (edit, image) => {
      const isOn = image.style.borderStyle === 'solid'
      edit.setStyle(image, 'border', isOn ? null : '1px solid #afb8c1')
    },
  ),
  imageCommand(
    'image.rounded',
    'Runde Ecken ein/aus',
    ['rounded', 'radius'],
    'rounded',
    (image) => image.style.borderRadius !== '',
    (edit, image) => edit.setStyle(image, 'border-radius', image.style.borderRadius ? null : '8px'),
  ),
  imageCommand(
    'image.alt',
    'Alternativtext setzen',
    ['alt text', 'beschreibung'],
    undefined,
    () => false,
    (edit, image, argument) => edit.setAttribute(image, 'alt', argument ?? ''),
  ),
  imageCommand(
    'image.delete',
    'Löschen',
    ['delete'],
    'trash',
    () => false,
    (edit, image) => edit.removeNode(image),
  ),
]
