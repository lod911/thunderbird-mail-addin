import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeApp, nextFrame, openApp, session } from '../../../tests/support/app'

afterEach(closeApp)

const reply = session({
  ownContent: '<p>Der Termin passt.</p><p>Zweiter Termin folgt.</p>',
  originalMail: '<blockquote type="cite"><p>Welcher Termin ist frei?</p></blockquote>',
})

type Opened = Awaited<ReturnType<typeof openApp>>

const field = (app: Opened) => app.find<HTMLInputElement>('.find-bar input[type="search"]')
const count = (app: Opened) => app.find('.find-bar .find-count').textContent
const bar = (app: Opened) => app.container.querySelector('.find-bar')
/** Wartet, bis die Leiste nach einer Eingabe neu gesucht und gezeichnet hat */
const settled = async () => {
  await nextFrame()
  await nextFrame()
}
const painted = (name: string) => CSS.highlights.get(name)?.size ?? 0

async function search(app: Opened, text: string): Promise<void> {
  await userEvent.keyboard('{Control>}f{/Control}')
  await settled()
  await userEvent.fill(field(app), text)
  await settled()
}

describe('Im Text suchen (Ctrl+F)', () => {
  it('öffnet mit Ctrl+F eine Leiste und setzt den Fokus ins Suchfeld', async () => {
    const app = await openApp(undefined, { session: reply })
    expect(bar(app)).toBeNull()

    await userEvent.keyboard('{Control>}f{/Control}')
    await settled()

    expect(document.activeElement).toBe(field(app))
    expect(count(app)).toBe('')
  })

  it('zählt die Treffer im eigenen Text und in der Original-Mail und hebt sie hervor', async () => {
    const app = await openApp(undefined, { session: reply })

    await search(app, 'termin')

    expect(count(app)).toBe('1 von 3')
    // Der aktuelle Treffer hat seine eigene Farbe, die übrigen eine gemeinsame
    expect(painted('lm-find-current')).toBe(1)
    expect(painted('lm-find')).toBe(2)
    // Am Text selbst ändert sich nichts
    expect(app.root.innerHTML).toBe('<p>Der Termin passt.</p><p>Zweiter Termin folgt.</p>')
  })

  it('geht mit Enter weiter, mit Umschalt+Enter zurück, und beginnt hinten wieder vorne', async () => {
    const app = await openApp(undefined, { session: reply })
    await search(app, 'termin')

    await userEvent.keyboard('{Enter}')
    await settled()
    expect(count(app)).toBe('2 von 3')
    await userEvent.keyboard('{Enter}{Enter}')
    await settled()
    expect(count(app)).toBe('1 von 3')
    await userEvent.keyboard('{Shift>}{Enter}{/Shift}')
    await settled()
    expect(count(app)).toBe('3 von 3')
  })

  it('geht mit F3 und Ctrl+G weiter, auch wenn der Fokus im Text steht', async () => {
    const app = await openApp(undefined, { session: reply })
    await search(app, 'termin')
    app.root.focus()

    await userEvent.keyboard('{F3}')
    await settled()
    expect(count(app)).toBe('2 von 3')
    await userEvent.keyboard('{Control>}g{/Control}')
    await settled()
    expect(count(app)).toBe('3 von 3')
    await userEvent.keyboard('{Shift>}{F3}{/Shift}')
    await settled()
    expect(count(app)).toBe('2 von 3')
    expect(app.root.innerHTML).toBe('<p>Der Termin passt.</p><p>Zweiter Termin folgt.</p>')
  })

  it('meldet, wenn nichts gefunden wird', async () => {
    const app = await openApp(undefined, { session: reply })

    await search(app, 'gibtesnicht')

    expect(count(app)).toBe('Nicht gefunden')
    expect(field(app).classList.contains('missing')).toBe(true)
    expect(painted('lm-find') + painted('lm-find-current')).toBe(0)
  })

  it('achtet auf Wunsch auf Gross- und Kleinschreibung', async () => {
    const app = await openApp(undefined, { session: reply })
    await search(app, 'termin')

    await userEvent.click(app.find('.find-bar [data-act="match-case"]'))
    await settled()

    expect(count(app)).toBe('Nicht gefunden')
  })

  it('schliesst mit Esc, räumt die Hervorhebung weg und markiert den Treffer im Text', async () => {
    const app = await openApp(undefined, { session: reply })
    await search(app, 'termin')
    await userEvent.keyboard('{Enter}')
    await settled()

    await userEvent.keyboard('{Escape}')
    await settled()

    expect(bar(app)).toBeNull()
    expect(painted('lm-find') + painted('lm-find-current')).toBe(0)
    expect(document.activeElement).toBe(app.root)
    expect(String(document.getSelection())).toBe('Termin')
    expect(document.getSelection()?.anchorNode?.parentElement?.textContent).toBe(
      'Zweiter Termin folgt.',
    )
    // Gleich weiterschreiben: Der Treffer wird ersetzt
    await userEvent.keyboard('Anlass')
    expect(app.root.innerHTML).toBe('<p>Der Termin passt.</p><p>Zweiter Anlass folgt.</p>')
  })

  it('sucht beim Schreiben weiter: Was neu im Text steht, zählt mit', async () => {
    const app = await openApp(undefined, { session: reply })
    await search(app, 'termin')
    expect(count(app)).toBe('1 von 3')

    app.root.focus()
    document.getSelection()?.collapse(app.root.lastElementChild, 1)
    await userEvent.keyboard(' Dritter Termin.')
    await new Promise((resolve) => setTimeout(resolve, 400))
    await settled()

    expect(count(app)).toMatch(/ von 4$/)
  })

  it('beginnt beim Treffer nach der Schreibmarke und übernimmt ein markiertes Wort', async () => {
    const app = await openApp('<p>Der Termin passt.</p><p>[Zweiter] Termin folgt.</p>', {
      session: reply,
    })

    await userEvent.keyboard('{Control>}f{/Control}')
    await settled()
    expect(field(app).value).toBe('Zweiter')

    await userEvent.fill(field(app), 'termin')
    await settled()
    expect(count(app)).toBe('2 von 3')
  })

  it('nimmt die Kürzel auch im Suchfeld und holt mit Ctrl+F den Fokus dorthin zurück', async () => {
    const app = await openApp(undefined, { session: reply })
    await search(app, 'termin')
    await userEvent.keyboard('{Control>}g{/Control}')
    await settled()
    expect(count(app)).toBe('2 von 3')
    app.root.focus()

    await userEvent.keyboard('{Control>}f{/Control}')
    await settled()

    expect(document.activeElement).toBe(field(app))
    expect(field(app).selectionEnd).toBe(6)
  })

  it('steht in der Befehlspalette und ist in der reinen HTML-Ansicht nicht möglich', async () => {
    const app = await openApp(undefined, { session: reply })
    const command = app.app.commands.all().find(({ id }) => id === 'view.find')
    expect(command?.label).toBe('Im Text suchen')
    expect(command?.shortcuts).toEqual(['Ctrl+F'])

    app.app.run('view.html')
    await settled()
    await userEvent.keyboard('{Control>}f{/Control}')
    await settled()

    expect(bar(app)).toBeNull()
  })
})
