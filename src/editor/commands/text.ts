import type { Command } from '../../core/commands/registry'
import { toHex } from '../../editor-module/color'
import type { InlineFormat } from '../../editor-module/format/inline-format'
import { PLAIN_FORMAT } from '../../editor-module/format/inline-format'
import { FONT_SIZES, FONTS } from '../../editor-module/format/styles'
import type { App } from '../app'
import { parseColorName } from './color-names'

type Flag = 'bold' | 'italic' | 'underline' | 'strike' | 'code'

const flag = (
  name: Flag,
  label: string,
  keywords: string[],
  shortcuts: string[] = [],
): Command<App> => ({
  id: `text.${name}`,
  label,
  keywords,
  shortcuts,
  icon: name,
  group: 'text',
  isActive: ({ editor }) => editor?.inlineFormat[name] === true,
  run: ({ editor }) => {
    const on = !editor?.inlineFormat[name]
    editor?.changeFormat(`text.${name}`, (format) => ({ ...format, [name]: on }))
  },
})

const script = (value: 'super' | 'sub', label: string, keywords: string[]): Command<App> => ({
  id: `text.${value}`,
  label,
  keywords,
  icon: value,
  group: 'text',
  isActive: ({ editor }) => editor?.inlineFormat.script === value,
  run: ({ editor }) => {
    const next = editor?.inlineFormat.script === value ? null : value
    editor?.changeFormat(`text.${value}`, (format) => ({ ...format, script: next }))
  },
})

function withStyle(format: InlineFormat, name: string, value: string | null): InlineFormat {
  const { [name]: _, ...styles } = format.styles
  return { ...format, styles: value ? { ...styles, [name]: value } : styles }
}

/** Befehl, der eine CSS-Eigenschaft setzt; ohne Argument wird sie entfernt. */
function styleCommand(
  id: string,
  property: string,
  rest: Omit<Command<App>, 'id' | 'run' | 'preview' | 'group'>,
): Command<App> {
  return {
    ...rest,
    id,
    group: 'text',
    run: ({ editor }, argument) =>
      editor?.changeFormat(id, (format) => withStyle(format, property, argument || null)),
    preview: ({ editor }, argument) => {
      if (!editor || (editor.isCollapsed && editor.cells.length === 0)) return
      editor.showPreview((edit) =>
        editor.changeFormatIn(edit, (format) => withStyle(format, property, argument || null)),
      )
    },
  }
}

const colorCommand = (
  id: string,
  property: string,
  label: string,
  keywords: string[],
  icon: string,
  pattern: RegExp,
): Command<App> => {
  const command = styleCommand(id, property, {
    label,
    keywords,
    icon,
    parseArgument: (text) => {
      const match = pattern.exec(text.trim())
      const color = match?.[1] && parseColorName(match[1], property === 'background-color')
      return color ? { argument: color.value, label: `${label}: ${color.name}` } : null
    },
  })
  return {
    ...command,
    run: (app, argument) => {
      command.run(app, argument)
      if (argument) app.rememberColor(toHex(argument))
    },
  }
}

export const textCommands: Command<App>[] = [
  flag('bold', 'Fett', ['bold', 'strong', 'dick'], ['Ctrl+B']),
  flag('italic', 'Kursiv', ['italic', 'schräg'], ['Ctrl+I']),
  flag('underline', 'Unterstrichen', ['underline'], ['Ctrl+U']),
  flag('strike', 'Durchgestrichen', ['strikethrough', 'strike']),
  flag('code', 'Code im Satz', ['inline code', 'monospace'], ['Ctrl+Shift+C']),
  script('super', 'Hochgestellt', ['superscript', 'hoch']),
  script('sub', 'Tiefgestellt', ['subscript', 'tief']),
  styleCommand('text.font', 'font-family', {
    label: 'Schriftart',
    keywords: ['font', 'schrift'],
    parseArgument: (text) => {
      const match = /^(?:schrift(?:art)?|font)\s+(\S.*)$/i.exec(text.trim())
      const name = match?.[1]?.toLowerCase()
      const font = name && FONTS.find((entry) => entry.name.toLowerCase().startsWith(name))
      return font ? { argument: font.stack, label: `Schriftart: ${font.name}` } : null
    },
  }),
  styleCommand('text.size', 'font-size', {
    label: 'Schriftgrösse',
    keywords: ['font size', 'grösse'],
    parseArgument: (text) => {
      const match = /^(?:(?:schrift)?gr(?:ö|oe)sse|size)\s+(\d+(?:[.,]5)?)(?:\s*pt)?$/i.exec(
        text.trim(),
      )
      const size = match?.[1] && `${match[1].replace(',', '.')}pt`
      return size ? { argument: size, label: `Schriftgrösse: ${size}` } : null
    },
  }),
  colorCommand(
    'text.color',
    'color',
    'Textfarbe',
    ['text color', 'farbe', 'schriftfarbe'],
    'textColor',
    /^(?:textfarbe|schriftfarbe|farbe|color)\s+(\S+)$/i,
  ),
  colorCommand(
    'text.marker',
    'background-color',
    'Marker',
    ['highlight', 'hervorheben', 'leuchtstift'],
    'marker',
    /^(?:marker|hervorheben|highlight)\s+(\S+)$/i,
  ),
  {
    id: 'text.clear',
    label: 'Formatierung löschen',
    keywords: ['clear formatting', 'reset', 'entfernen'],
    shortcuts: ['Ctrl+Space', 'Ctrl+\\'],
    icon: 'clear',
    group: 'text',
    run: (app) => {
      const { editor } = app
      if (!editor) return
      if (editor.isCollapsed && editor.cells.length === 0) {
        editor.changeFormat('text.clear', (format) => ({ ...PLAIN_FORMAT, link: format.link }))
        return
      }
      editor.run('text.clear', (edit) =>
        editor.changeFormatIn(edit, (format) => ({ ...PLAIN_FORMAT, link: format.link })),
      )
    },
  },
  {
    id: 'format.dialog',
    label: 'Formatieren …',
    keywords: [
      'format',
      'schrift',
      'schriftart',
      'font',
      'zeichen',
      'absatz',
      'paragraph',
      'liste',
      'aufzählungszeichen',
      'nummerierung',
      'bullet',
    ],
    icon: 'format',
    group: 'text',
    run: (app) => app.update({ dialog: { kind: 'format' }, popover: null }),
  },
  {
    id: 'text.clearAll',
    label: 'Alle Formatierungen löschen',
    keywords: ['clear all formatting', 'reset', 'entfernen', 'jegliche', 'absatz', 'liste'],
    icon: 'clear',
    group: 'text',
    run: ({ editor }) => editor?.clearAllFormatting('text.clearAll'),
  },
  ...stepSize('text.larger', 'Schrift grösser', ['bigger', 'increase font'], 1, 'Ctrl+Shift+.'),
  ...stepSize('text.smaller', 'Schrift kleiner', ['smaller', 'decrease font'], -1, 'Ctrl+Shift+,'),
]

function stepSize(
  id: string,
  label: string,
  keywords: string[],
  step: 1 | -1,
  shortcut: string,
): Command<App>[] {
  return [
    {
      id,
      label,
      keywords,
      shortcuts: [shortcut],
      group: 'text',
      run: (app) => {
        const current = app.editor?.inlineFormat.styles['font-size'] ?? app.settings.fontSize
        const points = FONT_SIZES.map((size) => Number.parseFloat(size))
        const size = Number.parseFloat(current)
        const next =
          step > 0 ? points.find((value) => value > size) : points.findLast((value) => value < size)
        if (next) app.commands.run('text.size', app, `${next}pt`)
      },
    },
  ]
}
