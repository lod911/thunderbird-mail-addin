import { afterEach, describe, expect, it } from 'vitest'
import { closeApp, openApp } from '../../../tests/support/app'
import { codeText } from '../../editor-module/blocks/highlight'
import { paletteEntries } from '../ui/Palette'

afterEach(closeApp)

type Opened = Awaited<ReturnType<typeof openApp>>

const text = (element: Element | null) => element?.textContent?.replaceAll('\u00a0', ' ')
/** Führt aus, was das Befehlsmenü zu dieser Eingabe als Erstes anbietet. */
function runTyped({ app }: Opened, query: string): string {
  const [entry] = paletteEntries(app, query)
  if (!entry) throw new Error(`Kein Befehl für «${query}»`)
  app.run(entry.command.id, entry.argument)
  return entry.label
}
const isEnabled = ({ app }: Opened, id: string) =>
  app.commands
    .all()
    .find((command) => command.id === id)
    ?.isEnabled?.(app) ?? true

describe('Blöcke über Befehle', () => {
  it('macht aus den markierten Zeilen einen Code-Block in der genannten Sprache', async () => {
    const opened = await openApp('<p>[const a = 1</p><p>const b = 2]</p><p>Ende</p>')
    const before = opened.root.innerHTML

    expect(runTyped(opened, 'code javascript')).toBe('Code-Block: JavaScript / TypeScript')

    const block = opened.root.querySelector('table.block-code')
    expect(block?.classList.contains('language-js')).toBe(true)
    expect(codeText(block?.querySelector('pre') as Element).trimEnd()).toBe(
      'const a = 1\nconst b = 2',
    )
    // Der Text danach bleibt ein gewöhnlicher Absatz
    expect(text(opened.root.lastElementChild)).toBe('Ende')
    expect(opened.root.querySelectorAll('p')).toHaveLength(1)

    opened.app.editor?.undo()
    opened.app.editor?.undo()
    expect(opened.root.innerHTML).toBe(before)
  })

  it('wechselt die Sprache eines Code-Blocks und merkt sie sich für den nächsten', async () => {
    const opened = await openApp('<p>[a = 1]</p>')
    opened.app.run('block.code', 'python')
    expect(isEnabled(opened, 'block.codeLanguage')).toBe(true)

    opened.app.run('block.codeLanguage', 'sql')

    expect(opened.root.querySelector('table.block-code')?.className).toBe('block-code language-sql')
    expect(opened.app.settings.codeLanguage).toBe('sql')
    expect(opened.services.saveSettings).toHaveBeenCalled()
  })

  it('setzt ein Zitat, färbt den Balken und ergänzt die Quelle', async () => {
    const opened = await openApp('<p>[Wissen ist Macht.]</p>')
    expect(isEnabled(opened, 'block.quoteColor')).toBe(false)

    opened.app.run('block.quote')
    const cell = opened.root.querySelector<HTMLElement>('table.block-quote td')
    expect(text(cell)).toBe('Wissen ist Macht.')

    opened.app.run('block.quoteColor', '#cf222e')
    expect(cell?.style.borderLeft).toBe('4px solid rgb(207, 34, 46)')

    opened.app.run('block.quoteSource')
    expect(text(cell?.lastElementChild ?? null)).toBe('– Quelle')
    // «Quelle» ist markiert: Tippen ersetzt es
    expect(window.getSelection()?.toString()).toBe('Quelle')
  })

  it('setzt eine Hinweis-Box und wechselt ihre Art, ohne den Text anzufassen', async () => {
    const opened = await openApp('<p>[Bitte bis Freitag antworten]</p>')
    const ids = opened.app.commands
      .all()
      .map(({ id }) => id)
      .filter((id) => id.startsWith('callout.'))
    const [first, second] = ids as [string, string]

    opened.app.run(first)
    const box = opened.root.querySelector('table.block-callout')
    expect(box?.classList.contains(first.replace('.', '-'))).toBe(true)
    const icon = box?.querySelector('td')?.textContent

    opened.app.run(second)

    expect(opened.root.querySelectorAll('table.block-callout')).toHaveLength(1)
    expect(box?.className).toBe(`block-callout ${second.replace('.', '-')}`)
    expect(box?.querySelector('td')?.textContent).not.toBe(icon)
    expect(text(box?.querySelector('td + td') ?? null)).toBe('Bitte bis Freitag antworten')
  })

  it('löst einen Block wieder auf und behält den Text Zeile für Zeile', async () => {
    const opened = await openApp('<p>[eins</p><p>  zwei]</p>')
    opened.app.run('block.code', 'text')
    expect(isEnabled(opened, 'block.remove')).toBe(true)

    opened.app.run('block.remove')

    expect(opened.root.querySelector('table')).toBeNull()
    const lines = [...opened.root.querySelectorAll('p')].map((p) => p.textContent)
    // Führende Leerzeichen bleiben als geschützte Leerzeichen sichtbar
    expect(lines.slice(0, 2)).toEqual(['eins', '\u00a0\u00a0zwei'])
  })

  it('löscht einen Block samt Inhalt und setzt den Cursor in den Text danach', async () => {
    const opened = await openApp('<p>[weg]</p><p>bleibt</p>')
    opened.app.run('block.quote')
    expect(isEnabled(opened, 'block.delete')).toBe(true)

    opened.app.run('block.delete')

    expect(opened.root.querySelector('table')).toBeNull()
    expect(opened.root.textContent).not.toContain('weg')
    expect(opened.root.textContent).toContain('bleibt')
    expect(isEnabled(opened, 'block.delete')).toBe(false)
  })

  it('fügt Trennlinien ein: schlicht und mit Text; ohne Text fragt der Befehl nach', async () => {
    const opened = await openApp('<p>oben|</p>')

    const ruleId = opened.app.commands
      .all()
      .map(({ id }) => id)
      .find((id) => id.startsWith('rule.') && id !== 'rule.text') as string
    opened.app.run(ruleId)
    expect(opened.root.querySelectorAll('hr')).toHaveLength(1)

    opened.app.run('rule.text')
    expect(opened.app.view.dialog).toEqual({ kind: 'divider' })
    opened.app.update({ dialog: null })
    expect(opened.root.querySelectorAll('hr')).toHaveLength(1)

    opened.app.run('rule.text', 'Anhang')
    // Die Linie mit Text ist eine Tabelle: Linie, Text, Linie
    const labelled = opened.root.querySelector('table.block-divider, table[role="presentation"]')
    expect(labelled?.textContent).toBe('Anhang')
    expect(labelled?.querySelectorAll('hr')).toHaveLength(2)
    expect(opened.root.querySelectorAll('hr')).toHaveLength(3)
  })
})

describe('Absatz über Befehle', () => {
  it('rückt einen gewöhnlichen Absatz ein und wieder aus, nie ins Negative', async () => {
    const opened = await openApp('<p>[Absatz]</p>')
    const paragraph = () => opened.root.querySelector('p') as HTMLElement

    opened.app.run('list.indent')
    opened.app.run('list.indent')
    expect(paragraph().style.marginLeft).toBe('56px')

    opened.app.run('list.outdent')
    expect(paragraph().style.marginLeft).toBe('28px')
    opened.app.run('list.outdent')
    opened.app.run('list.outdent')
    expect(paragraph().getAttribute('style')).toBeNull()
  })

  it('rückt in einer Liste die Ebene statt den Rand', async () => {
    const opened = await openApp('<ul><li>eins</li><li>[zwei]</li></ul>')

    opened.app.run('list.indent')

    expect(opened.root.querySelector('ul ul li')?.textContent).toBe('zwei')
    expect(opened.root.querySelector<HTMLElement>('li')?.style.marginLeft).toBe('')
  })

  it('versteht «Zeilenabstand 1,5» und «Abstand 12» im Befehlsmenü', async () => {
    const opened = await openApp('<p>[eins</p><p>zwei]</p><p>drei</p>')

    expect(runTyped(opened, 'Zeilenabstand 1,5')).toBe('Zeilenabstand: 1.5')
    expect(runTyped(opened, 'Abstand 12')).toBe('Absatzabstand: 12px')

    const [first, second, third] = opened.root.querySelectorAll<HTMLElement>('p')
    for (const paragraph of [first, second]) {
      expect(paragraph?.style.lineHeight).toBe('1.5')
      expect(paragraph?.style.marginBottom).toBe('12px')
    }
    expect(third?.getAttribute('style')).toBeNull()
  })

  it('öffnet ohne Wert die Auswahl der Abstände, statt etwas zu ändern', async () => {
    const opened = await openApp('<p>[eins]</p>')

    opened.app.run('paragraph.lineHeight')

    expect(opened.app.view.popover).toBe('spacing')
    expect(opened.root.innerHTML).toBe('<p>eins</p>')
  })

  it('hakt die markierten Punkte einer Checkliste ab und wieder auf', async () => {
    const opened = await openApp('<p>[eins</p><p>zwei]</p>')
    opened.app.run('list.check')
    const marks = () => [...opened.root.querySelectorAll('li')].map((item) => item.textContent?.[0])
    expect(marks()).toEqual(['☐', '☐'])

    opened.app.run('list.toggleCheck')
    expect(marks()).toEqual(['☑', '☑'])

    opened.app.run('list.toggleCheck')
    expect(marks()).toEqual(['☐', '☐'])
  })
})
