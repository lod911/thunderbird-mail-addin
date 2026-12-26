import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeArea, openEditor } from '../../../tests/support/editing'
import { EMOJI_GROUPS } from '../blocks/emojis'

afterEach(closeArea)

const plain = (html: string) => html.replace(/ (style|type)="[^"]*"/g, '')

describe('Automatische Formatierung beim Tippen (S9.7)', () => {
  it('macht aus «1. » am Zeilenanfang eine nummerierte Liste', async () => {
    const { show } = openEditor('<p>|<br></p>')
    await userEvent.keyboard('1. ')
    expect(plain(show())).toBe('<ol><li>|<br></li></ol>')
    await userEvent.keyboard('a')
    expect(plain(show())).toBe('<ol><li>a|</li></ol>')
  })

  it('beginnt die Liste bei der getippten Zahl', async () => {
    const { root } = openEditor('<p>|<br></p>')
    await userEvent.keyboard('3. ')
    expect(root.querySelector('ol')?.getAttribute('start')).toBe('3')
    expect(root.querySelector('ol')?.start).toBe(3)

    const first = openEditor('<p>|<br></p>')
    await userEvent.keyboard('1. ')
    expect(first.root.querySelector('ol')?.hasAttribute('start')).toBe(false)
  })

  it('macht aus «- » am Zeilenanfang eine Aufzählung', async () => {
    const { show } = openEditor('<p>|<br></p>')
    await userEvent.keyboard('- ')
    expect(plain(show())).toBe('<ul><li>|<br></li></ul>')
  })

  it('behält den Text hinter dem Cursor', async () => {
    const { show } = openEditor('<p>|abc</p>')
    await userEvent.keyboard('- ')
    expect(plain(show())).toBe('<ul><li>|abc</li></ul>')
  })

  it('führt eine Liste direkt darüber weiter', async () => {
    const { show, root } = openEditor('<ol><li>a</li></ol><p>|<br></p>')
    await userEvent.keyboard('2. ')
    expect(plain(show())).toBe('<ol><li>a</li><li>|<br></li></ol>')
    expect(root.querySelector('ol')?.hasAttribute('start')).toBe(false)
  })

  it('stellt mit Rückgängig den getippten Text wieder her', async () => {
    const { editor, root, show } = openEditor('<p>|<br></p>')
    await userEvent.keyboard('1. ')
    editor.undo()
    expect(root.querySelector('ol')).toBeNull()
    expect(root.textContent?.replace(/\u00a0/g, ' ')).toBe('1. ')
    // Danach bleibt der Text, wie er getippt ist
    await userEvent.keyboard('a ')
    expect(root.querySelector('ol')).toBeNull()
    expect(show().replace(/&nbsp;/g, ' ')).toBe('<p>1. a |</p>')
  })

  it('greift nur am Zeilenanfang eines gewöhnlichen Absatzes', async () => {
    const middle = openEditor('<p>a |</p>')
    await userEvent.keyboard('1. ')
    expect(middle.root.querySelector('ol')).toBeNull()

    const item = openEditor('<ul><li>|<br></li></ul>')
    await userEvent.keyboard('1. ')
    expect(item.root.querySelector('ol')).toBeNull()
    expect(item.root.textContent?.replace(/\u00a0/g, ' ')).toBe('1. ')

    const code = openEditor('<pre>|<br></pre>')
    await userEvent.keyboard('- ')
    expect(code.root.querySelector('ul')).toBeNull()

    const year = openEditor('<p>|<br></p>')
    await userEvent.keyboard('2026. ')
    expect(year.root.querySelector('ol')).toBeNull()
  })

  it('macht aus «->» einen Pfeil, auch mitten im Text', async () => {
    const { editor, show } = openEditor('<p>a |b</p>')
    await userEvent.keyboard('->')
    expect(show()).toBe('<p>a →|b</p>')
    editor.undo()
    expect(show()).toBe('<p>a -&gt;|b</p>')
  })

  it.each([
    [':)', '🙂'],
    [':-)', '🙂'],
    [';)', '😉'],
    [';-)', '😉'],
    [':D', '😀'],
    [':(', '🙁'],
    [':-(', '🙁'],
    [':P', '😜'],
    [':O', '😮'],
    [':|', '😐'],
    [':/', '😕'],
    [":'(", '😢'],
    [':*', '😘'],
  ])('macht aus «%s» das Emoji %s aus dem Menü', async (typed, emoji) => {
    const { show } = openEditor('<p>Danke|</p>')
    await userEvent.keyboard(` ${typed}`)
    expect(show().replace(/&nbsp;/g, ' ')).toBe(`<p>Danke ${emoji}|</p>`)
    expect(EMOJI_GROUPS.flatMap((group) => group.emojis).map(({ char }) => char)).toContain(emoji)
  })

  it('ersetzt ein Smiley am Anfang des Absatzes und hinter Fettschrift mit Leerzeichen', async () => {
    const start = openEditor('<p>|<br></p>')
    await userEvent.keyboard(':)')
    expect(start.show()).toBe('<p>🙂|</p>')

    const bold = openEditor('<p><b>Danke </b>|</p>')
    await userEvent.keyboard(':)')
    expect(bold.root.textContent?.replace(/\u00a0/g, ' ')).toBe('Danke 🙂')
  })

  it('gibt mit Rückgängig das getippte Smiley zurück', async () => {
    const { editor, show } = openEditor('<p>Danke|</p>')
    await userEvent.keyboard(' :)')
    editor.undo()
    expect(show().replace(/&nbsp;/g, ' ')).toBe('<p>Danke :)|</p>')
    await userEvent.keyboard(' ok')
    expect(show().replace(/&nbsp;/g, ' ')).toBe('<p>Danke :) ok|</p>')
  })

  it('lässt Zeichenfolgen stehen, die nur wie ein Smiley aussehen', async () => {
    const cases: [string, string][] = [
      ['<p>(Beispiel|</p>', ':)'],
      ['<p>siehe https|</p>', '://example.com'],
      ['<p>Laufwerk C|</p>', ':/'],
      ['<p>a|</p>', ' :-'],
      ['<pre>a|</pre>', ' :)'],
      ['<p><code>a|</code></p>', ' :)'],
    ]
    for (const [html, typed] of cases) {
      const { root } = openEditor(html)
      const before = root.textContent ?? ''
      await userEvent.keyboard(typed)
      expect(root.textContent?.replace(/\u00a0/g, ' ')).toBe(before + typed)
    }
  })

  it('lässt sich abschalten', async () => {
    const { root } = openEditor('<p>|<br></p>', { autoFormat: () => false })
    await userEvent.keyboard('1. -> :)')
    expect(root.querySelector('ol')).toBeNull()
    expect(root.textContent?.replace(/\u00a0/g, ' ')).toBe('1. -> :)')
  })

  it('lässt «->» in Code und Links stehen', async () => {
    const code = openEditor('<pre>a |</pre>')
    await userEvent.keyboard('->')
    expect(code.root.textContent).toBe('a ->')

    const inline = openEditor('<p><code>a|</code></p>')
    await userEvent.keyboard('->')
    expect(inline.root.textContent).toBe('a->')

    const link = openEditor('<p><a href="https://example.com/">a|</a></p>')
    await userEvent.keyboard('->')
    expect(link.root.textContent).toBe('a->')
  })
})
