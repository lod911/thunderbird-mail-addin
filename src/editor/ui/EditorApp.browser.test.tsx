import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeApp, nextFrame, openApp, openSettings, session } from '../../../tests/support/app'
import { hoverOver, mouseAway } from '../../../tests/support/pointer'
import { paletteEntries } from './Palette'

afterEach(closeApp)

const reply = session({
  ownContent: '<p>Danke, passt so.</p>',
  originalMail:
    '<div class="moz-cite-prefix">Am … schrieb Anna:</div><blockquote type="cite"><p>Frage</p></blockquote>',
})

const isBefore = (a: Node, b: Node) =>
  (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

describe('Editor-Fenster', () => {
  it('fokussiert den eigenen Text, sodass sofort getippt werden kann', async () => {
    const { root } = await openApp()

    expect(document.activeElement).toBe(root)
    expect(root.isContentEditable).toBe(true)
    expect(root.spellcheck).toBe(true)
  })

  it('zeigt die Original-Mail gesperrt unter dem eigenen Text', async () => {
    const { root, find } = await openApp(undefined, { session: reply })

    const original = find('.original-mail')
    expect(root.innerHTML).toBe('<p>Danke, passt so.</p>')
    expect(original.shadowRoot?.textContent).toContain('Frage')
    expect(original.isContentEditable).toBe(false)
    expect(isBefore(root, original)).toBe(true)
  })

  it('stellt die Original-Mail über den Text, wenn so zitiert wird', async () => {
    const { root, find } = await openApp(undefined, {
      session: { ...reply, originalPosition: 'above' },
    })

    expect(isBefore(find('.original-mail'), root)).toBe(true)
  })

  it('lässt Stile der Original-Mail nicht auf den Editor wirken', async () => {
    const { root } = await openApp(undefined, {
      session: { ...reply, originalMail: '<style>p { color: rgb(255, 0, 0) }</style><p>rot</p>' },
    })

    expect(getComputedStyle(root.querySelector('p') as Element).color).toBe('rgb(0, 0, 0)')
  })

  it('zeigt bei Nur-Text-Mails nur den Hinweis', async () => {
    const { container } = await openApp(undefined, { session: null, notice: 'Nur Text' })

    expect(container.textContent).toContain('Nur Text')
    expect(container.querySelector('.editing-area, .apply')).toBeNull()
  })

  it('formatiert per Knopf und Kürzel und macht es rückgängig', async () => {
    const { find, root } = await openApp('<p>a[b]c</p>')

    await userEvent.click(find('[data-command="text.bold"]'))
    expect(root.innerHTML).toBe('<p>a<strong>b</strong>c</p>')
    await nextFrame()
    expect(find('[data-command="text.bold"]').getAttribute('aria-pressed')).toBe('true')

    await userEvent.keyboard('{Control>}b{/Control}')
    expect(root.innerHTML).toBe('<p>abc</p>')

    await userEvent.keyboard('{Control>}z{/Control}')
    expect(root.innerHTML).toBe('<p>a<strong>b</strong>c</p>')
  })

  it('merkt ein Format ohne Markierung für den nächsten Text vor', async () => {
    const { root } = await openApp('<p>a|</p>')

    await userEvent.keyboard('{Control>}b{/Control}')
    await userEvent.keyboard('x')

    expect(root.innerHTML).toBe('<p>a<strong>x</strong></p>')
  })

  it('wechselt die Kontextleiste je nach Stelle', async () => {
    const { find } = await openApp('<p>|a</p><table><tbody><tr><td>b</td></tr></tbody></table>')
    expect(find('.context-name').textContent).toBe('Text')

    document.getSelection()?.collapse(find('.editing-area td').firstChild, 0)
    await nextFrame()

    expect(find('.context-name').textContent).toBe('Tabelle')
  })

  it('öffnet ein Aufklapp-Menü und schliesst es mit Escape', async () => {
    const { find, container } = await openApp()

    await userEvent.click(find('.font-select > button'))
    await nextFrame()
    expect(container.querySelectorAll('.popover .menu-item').length).toBeGreaterThan(5)

    await userEvent.keyboard('{Escape}')
    await nextFrame()
    expect(container.querySelector('.popover')).toBeNull()
  })

  it('zeigt eine Schriftfarbe beim Darüberfahren nur probeweise', async () => {
    const { app, root } = await openApp('<p>[Text]</p>')

    app.preview('text.color', '#cf222e')
    expect(root.querySelector('span')?.style.color).toBe('rgb(207, 34, 46)')
    app.endPreview()

    expect(root.innerHTML).toBe('<p>Text</p>')
    expect(app.editor?.history.canUndo).toBe(false)
  })
})

describe('Übernehmen und Schliessen', () => {
  it('gibt den unveränderten Text genau so zurück, wie er geladen wurde', async () => {
    const { find, services } = await openApp(undefined, {
      session: session({ rawOwnContent: '<p>Hallo<br></p>\n' }),
    })

    await userEvent.click(find('.apply'))

    expect(services.apply).toHaveBeenCalledWith('<p>Hallo<br></p>\n', { overwrite: false })
  })

  it('schreibt geänderten Text kugelsicher', async () => {
    const { services } = await openApp('<p>a|</p>')

    await userEvent.keyboard('b')
    await userEvent.keyboard('{Control>}s{/Control}')

    const [html] = vi.mocked(services.apply).mock.calls[0] ?? []
    expect(html).toContain('ab')
    expect(html).toContain('font-family')
  })

  it('fragt vor dem Überschreiben nach und übernimmt erst nach Bestätigung', async () => {
    const { find, services, container } = await openApp()
    vi.mocked(services.apply).mockResolvedValueOnce('conflict')

    await userEvent.click(find('.apply'))
    await nextFrame()
    expect(find('.question').textContent).toContain('inzwischen geändert')
    await userEvent.click(find('.question .answer'))
    await nextFrame()

    expect(services.apply).toHaveBeenLastCalledWith('<p>Hallo</p>', { overwrite: true })
    expect(container.querySelector('.question')).toBeNull()
  })

  it('meldet einen Fehler und behält den Text', async () => {
    const { find, services, root } = await openApp('<p>Text</p>')
    vi.mocked(services.apply).mockResolvedValueOnce('failed')

    await userEvent.click(find('.apply'))
    await nextFrame()

    expect(find('.message.error').textContent).toContain('konnte nicht')
    expect(root.innerHTML).toBe('<p>Text</p>')
  })

  it('nennt es, wenn Thunderbird den Text beim Übernehmen verändert hat', async () => {
    const { container, find, services } = await openApp()
    vi.mocked(services.apply).mockResolvedValueOnce({ expected: '<p>a</p>', actual: '<p>b</p>' })

    await userEvent.click(find('.apply'))
    await nextFrame()

    expect(find('.message.error').textContent).toContain('leicht verändert')
    expect(container.querySelector('.question')).toBeNull()
  })

  it('schliesst ohne Änderung sofort, mit Änderung erst nach Rückfrage', async () => {
    const { find, services, root } = await openApp('<p>a|</p>')
    await userEvent.click(find('.cancel'))
    expect(services.closeWindow).toHaveBeenCalledTimes(1)

    root.focus()
    await userEvent.keyboard('b')
    await userEvent.click(find('.cancel'))
    await nextFrame()

    expect(services.closeWindow).toHaveBeenCalledTimes(1)
    expect(find('.question').textContent).toContain('Änderungen übernehmen?')
  })

  it('Esc wirkt wie «Abbrechen»: ohne Änderung zu, mit Änderung erst nach Rückfrage', async () => {
    const { container, find, services, root } = await openApp('<p>a|</p>')
    root.focus()
    await userEvent.keyboard('{Escape}')
    expect(services.closeWindow).toHaveBeenCalledTimes(1)

    await userEvent.keyboard('b{Escape}')
    await nextFrame()
    expect(services.closeWindow).toHaveBeenCalledTimes(1)
    expect(find('.question').textContent).toContain('Änderungen übernehmen?')

    // Esc in der Rückfrage schliesst nur die Rückfrage
    await userEvent.keyboard('{Escape}')
    await nextFrame()
    expect(container.querySelector('.question')).toBeNull()
    expect(services.closeWindow).toHaveBeenCalledTimes(1)
  })

  it('Esc schliesst zuerst, was offen ist: Menü, Suchleiste, «Format übertragen»', async () => {
    const { app, container, find, services, root } = await openApp('<p>a|</p>')

    await userEvent.click(find('.style-select > .tool'))
    await nextFrame()
    await userEvent.keyboard('{Escape}')
    await nextFrame()
    expect(container.querySelector('[role="listbox"]')).toBeNull()

    root.focus()
    await userEvent.keyboard('{Control>}f{/Control}')
    await nextFrame()
    expect(container.querySelector('.find-bar')).not.toBeNull()
    await userEvent.keyboard('{Escape}')
    await nextFrame()
    expect(container.querySelector('.find-bar')).toBeNull()

    app.run('format.painter')
    expect(app.view.painter).not.toBeNull()
    root.focus()
    await userEvent.keyboard('{Escape}')
    expect(app.view.painter).toBeNull()

    expect(services.closeWindow).not.toHaveBeenCalled()
  })

  it('bietet den Text an, wenn das Verfassen-Fenster geschlossen wurde', async () => {
    const { app, find, services } = await openApp('<p>a|</p>')
    await userEvent.keyboard('b')

    app.composeClosed()
    await nextFrame()
    await userEvent.click(find('.question .primary'))

    expect(services.openAsNewMail).toHaveBeenCalledWith(expect.stringContaining('ab'))
  })

  it('meldet jede Änderung für die Sicherung', async () => {
    const { services } = await openApp('<p>a|</p>')
    expect(services.contentChanged).not.toHaveBeenCalled()

    await userEvent.keyboard('b')

    expect(services.contentChanged).toHaveBeenLastCalledWith('<p>ab</p>')
  })

  it('setzt einen nicht übernommenen Text rückgängig machbar ein', async () => {
    const { find, root, services, app } = await openApp('<p>neu</p>', {
      snapshots: [{ id: 's1', savedAt: 0, subject: 'Offerte', html: '<p>alt</p>', preview: 'alt' }],
    })

    await userEvent.click(find('.recovery-hint'))
    await nextFrame()
    expect(find('.recovery').textContent).toContain('Offerte')
    await userEvent.click(find('.recovery .primary'))

    expect(root.innerHTML).toBe('<p>alt</p>')
    expect(services.discardSnapshot).toHaveBeenCalledWith('s1')
    app.run('edit.undo')
    expect(root.innerHTML).toBe('<p>neu</p>')
  })
})

describe('Befehlspalette', () => {
  it('führt einen gesuchten Befehl aus', async () => {
    const { container, find, root } = await openApp('<p>[a]</p>')

    await userEvent.keyboard('{Control>}{Shift>}p{/Shift}{/Control}')
    await nextFrame()
    // Bei leerem Suchfeld ist nichts gewählt, und Enter tut nichts
    expect(container.querySelector('.palette .entry.active')).toBeNull()
    await userEvent.keyboard('{Enter}')
    await nextFrame()
    expect(root.innerHTML).toBe('<p>a</p>')
    expect(container.querySelector('.palette')).not.toBeNull()

    await userEvent.keyboard('fett')
    await nextFrame()
    expect(find('.palette .entry.active').dataset.command).toBe('text.bold')
    await userEvent.keyboard('{Enter}')
    await nextFrame()

    expect(root.innerHTML).toBe('<p><strong>a</strong></p>')
    expect(container.querySelector('.palette')).toBeNull()
    expect(document.activeElement).toBe(root)
  })

  it('führt mit Enter gleich nach dem letzten Buchstaben den obersten Treffer aus', async () => {
    const { container, root } = await openApp('<p>[a]</p>')
    await userEvent.keyboard('{Control>}{Shift>}p{/Shift}{/Control}')
    await nextFrame()

    await userEvent.keyboard('fett{Enter}')
    await nextFrame()

    expect(root.innerHTML).toBe('<p><strong>a</strong></p>')
    expect(container.querySelector('.palette')).toBeNull()
  })

  it('lässt Enter und Pfeiltasten der Eingabe, solange ein Zeichen entsteht', async () => {
    const { container, find, root } = await openApp('<p>[a]</p>')
    await userEvent.keyboard('{Control>}{Shift>}p{/Shift}{/Control}')
    await nextFrame()
    await userEvent.keyboard('fett')
    await nextFrame()

    for (const key of ['ArrowDown', 'Enter']) {
      const event = new KeyboardEvent('keydown', {
        key,
        isComposing: true,
        bubbles: true,
        cancelable: true,
      })
      find('.palette input').dispatchEvent(event)
      await nextFrame()
      expect(event.defaultPrevented).toBe(false)
    }

    expect(container.querySelector('.palette .entry.active')?.id).toBe('palette-0')
    expect(root.innerHTML).toBe('<p>a</p>')
  })

  it('tut bei leerem Suchfeld mit Enter auch dann nichts, wenn die Maus über einem Befehl steht', async () => {
    const { container, find, root } = await openApp('<p>[a]</p>')
    await userEvent.keyboard('{Control>}{Shift>}p{/Shift}{/Control}')
    await nextFrame()

    await hoverOver(find('.palette [data-command="text.bold"]'))
    await nextFrame()
    await userEvent.keyboard('{Enter}')
    await nextFrame()

    expect(container.querySelector('.palette .entry.active')).toBeNull()
    expect(container.querySelector('.palette')).not.toBeNull()
    expect(root.innerHTML).toBe('<p>a</p>')
    await mouseAway()
  })

  it('löscht alle Formatierungen der Markierung', async () => {
    const { find, root } = await openApp('<h1 align="center">[<b>a</b>]</h1>')

    await userEvent.keyboard('{Control>}{Shift>}p{/Shift}{/Control}')
    await nextFrame()
    await userEvent.keyboard('alle formatierungen')
    await nextFrame()
    expect(find('.palette .entry.active').dataset.command).toBe('text.clearAll')
    await userEvent.keyboard('{Enter}')

    expect(root.innerHTML).toBe('<p>a</p>')
  })

  it('versteht «tabelle 4x3»', async () => {
    const { find, root } = await openApp('<p>a|</p>')

    await userEvent.keyboard('{F1}')
    await nextFrame()
    await userEvent.keyboard('tabelle 4x3')
    await nextFrame()
    expect(find('.palette .entry.active').dataset.command).toBe('table.insert')
    await userEvent.keyboard('{Enter}')

    const table = root.querySelector('table') as HTMLTableElement
    expect([table.rows[0]?.cells.length, table.rows.length]).toEqual([4, 3])
  })

  it('findet jede Funktion über ihren Namen', async () => {
    const { app } = await openApp('<p>a|</p>')

    const missing = app.commands
      .all()
      .filter(({ id, isEnabled }) => id !== 'view.palette' && isEnabled?.(app) !== false)
      .filter(
        ({ id, label }) =>
          !paletteEntries(app, label)
            .slice(0, 3)
            .some(({ command }) => command.id === id),
      )
    expect(missing.map(({ label }) => label)).toEqual([])
  })
})

describe('Dialoge', () => {
  it('fügt eine Tabelle mit gewählter Grösse ein', async () => {
    const { find, container, root } = await openApp('<p>a|</p>')

    await userEvent.click(find('[data-command="table.insert"]'))
    await nextFrame()
    const columns = find<HTMLInputElement>('input[aria-label="Spalten"]').valueAsNumber
    await userEvent.click(find('[aria-label="Mehr Spalten"]'))
    await nextFrame()
    await userEvent.click(find('.question .primary'))
    await nextFrame()

    expect(root.querySelector('table')?.rows[0]?.cells.length).toBe(columns + 1)
    expect(container.querySelector('.question')).toBeNull()
  })

  it('verschiebt einen Dialog mit Formular am Titel und die Befehlspalette an ihrem Griff (K9.7)', async () => {
    const { find } = await openApp('<p>[hier]</p>')
    const drag = (from: Element, dx: number, dy: number) => {
      const box = from.getBoundingClientRect()
      const init = { bubbles: true, cancelable: true, button: 0, pointerId: 1 }
      const [x, y] = [box.left + 4, box.top + 3]
      from.dispatchEvent(new PointerEvent('pointerdown', { ...init, clientX: x, clientY: y }))
      window.dispatchEvent(
        new PointerEvent('pointermove', { ...init, clientX: x + dx, clientY: y + dy }),
      )
      window.dispatchEvent(
        new PointerEvent('pointerup', { ...init, clientX: x + dx, clientY: y + dy }),
      )
    }
    const place = (selector: string): [number, number] => {
      const { left, top } = find(selector).getBoundingClientRect()
      return [Math.round(left), Math.round(top)]
    }

    await userEvent.keyboard('{Control>}k{/Control}')
    await nextFrame()
    const [left, top] = place('.question')
    expect(getComputedStyle(find('.question h1')).cursor).toBe('move')
    drag(find('.question h1'), 40, 25)
    expect(place('.question')).toEqual([left + 40, top + 25])
    // Im Feld wird nicht gezogen: Dort markiert die Maus den Text
    drag(find('.question input'), 40, 25)
    expect(place('.question')).toEqual([left + 40, top + 25])
    await userEvent.keyboard('{Escape}')
    await nextFrame()

    await userEvent.keyboard('{Control>}{Shift>}p{/Shift}{/Control}')
    await nextFrame()
    const [paletteLeft, paletteTop] = place('.palette')
    drag(find('.palette .grip'), -30, 50)
    expect(place('.palette')).toEqual([paletteLeft - 30, paletteTop + 50])
    // Das Suchfeld behält den Fokus
    expect(document.activeElement).toBe(find('.palette input'))
  })

  it('setzt einen Link auf die Markierung und öffnet ihn nur auf Klick', async () => {
    const { find, root, services } = await openApp('<p>[hier]</p>')

    await userEvent.keyboard('{Control>}k{/Control}')
    await nextFrame()
    await userEvent.fill(find('.question input'), 'beispiel.test')
    await nextFrame()
    expect(services.openLink).not.toHaveBeenCalled()
    await userEvent.click(find('.link-check'))
    expect(services.openLink).toHaveBeenCalledWith('https://beispiel.test')
    await userEvent.click(find('.question .primary'))

    expect(root.querySelector('a')?.getAttribute('href')).toBe('https://beispiel.test')
    expect(root.textContent).toBe('hier')
  })

  it('fügt einen Button ein', async () => {
    const { app, find, root, container } = await openApp('<p>a|</p>')

    app.run('insert.button')
    await nextFrame()
    const [text, url] = container.querySelectorAll<HTMLInputElement>('.question input')
    await userEvent.fill(text as HTMLInputElement, 'Bestätigen')
    await userEvent.fill(url as HTMLInputElement, 'https://beispiel.test/ok')
    await nextFrame()
    await userEvent.click(find('.question .primary'))

    expect(root.querySelector('table.block-button a')?.textContent).toBe('Bestätigen')
  })

  it('zeigt bedingte Formatierung vorab und färbt beim Bestätigen', async () => {
    const { app, find, cell } = await openApp(
      '<table><tbody><tr><td>|offen</td></tr><tr><td>fertig</td></tr></tbody></table>',
    )

    app.run('table.condition')
    await nextFrame()
    await userEvent.fill(find('.question input'), 'offen')
    await nextFrame()
    expect(cell(0).style.backgroundColor).not.toBe('')
    expect(app.editor?.history.canUndo).toBe(false)
    await userEvent.click(find('.question .primary'))
    await nextFrame()

    expect(cell(0).style.backgroundColor).not.toBe('')
    expect(cell(1).style.backgroundColor).toBe('')
  })

  it('speichert Einstellungen sofort und weist fremde Dateien ab', async () => {
    const { app, find, container, services } = await openApp()

    await openSettings(app)
    await userEvent.click(find('#settings-tab-text'))
    await nextFrame()
    await userEvent.selectOptions(find('#setting-font'), 'Verdana')
    expect(app.settings.font).toBe('Verdana')
    expect(services.saveSettings).toHaveBeenCalled()

    await userEvent.click(find('#settings-tab-transfer'))
    await vi.waitFor(() => expect(container.querySelector('.settings input')).not.toBeNull())
    const input = [...container.querySelectorAll<HTMLInputElement>('.settings input')].at(-1)
    await userEvent.fill(input as HTMLInputElement, '{"x":1}')
    await nextFrame()
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('.settings button')]
    await userEvent.click(buttons.at(-1) as HTMLButtonElement)
    await nextFrame()
    expect(find('.settings [role="status"]').textContent).toContain('keine Einstellungs-Datei')
  })

  it('bietet zuoberst in den Einstellungen die Arbeitsweise an und erklärt die gewählte', async () => {
    const { app, find } = await openApp()

    await openSettings(app)
    expect(find('.setd [role="tab"]').textContent).toBe('Arbeitsweise')
    expect(find('.setd [role="tab"]').getAttribute('aria-selected')).toBe('true')
    const hint = () => find('#setting-workMode-hint').textContent
    expect(hint()).toContain('direkt im Editor')

    await userEvent.selectOptions(find('#setting-workMode'), 'Editor und Thunderbird-Fenster')
    await nextFrame()

    expect(app.settings.workMode).toBe('sideBySide')
    expect(hint()).toContain('«Übernehmen»')
    expect(hint()).toContain('ab der nächsten Mail')
  })

  it('blendet Thunderbirds Knöpfe nur auf Wunsch aus, und nur bei «Nur Editor»', async () => {
    const { app, container, find } = await openApp()
    await openSettings(app)
    const option = () =>
      container.querySelector<HTMLInputElement>('input[data-k="hideOriginalButtons"]')
    expect(option()?.checked).toBe(false)

    await userEvent.click(option() as HTMLInputElement)
    expect(app.settings.hideOriginalButtons).toBe(true)

    await userEvent.selectOptions(find('#setting-workMode'), 'Editor und Thunderbird-Fenster')
    await nextFrame()
    expect(option()).toBeNull()
  })
})

describe('Ansichten', () => {
  it('überträgt Änderungen zwischen HTML und Ansicht in beide Richtungen', async () => {
    const { app, find, root } = await openApp('<p>a|</p>')

    app.run('view.split')
    await nextFrame()
    const area = find<HTMLTextAreaElement>('.html-view textarea')
    expect(area.value.trim()).toBe('<p>a</p>')

    await userEvent.fill(area, '<p>a <b>neu</b></p>')
    await vi.waitFor(() => expect(root.innerHTML).toBe('<p>a <b>neu</b></p>'))

    app.editor?.run('test', (edit) => {
      const paragraph = document.createElement('p')
      paragraph.textContent = 'zwei'
      edit.insertNode(paragraph, edit.root, null)
    })
    await nextFrame()
    expect(area.value).toContain('<p>zwei</p>')
  })

  it('wechselt ohne Verlust zur HTML-Ansicht und zurück', async () => {
    const html = '<p>a <strong>b</strong>  c</p><table><tbody><tr><td>1</td></tr></tbody></table>'
    const { app, root } = await openApp(html)
    const before = root.innerHTML

    app.run('view.html')
    await nextFrame()
    app.run('view.html')
    await nextFrame()

    expect(root.innerHTML).toBe(before)
    expect(app.editor?.isModified).toBe(false)
  })

  it('zeigt Funde aus der HTML-Ansicht vor dem Übernehmen', async () => {
    const { app, find, services } = await openApp('<p>a|</p>')
    app.run('view.html')
    await nextFrame()
    await userEvent.fill(
      find<HTMLTextAreaElement>('.html-view textarea'),
      '<style>p{color:red}</style><p>a</p>',
    )

    await userEvent.keyboard('{Control>}s{/Control}')
    await vi.waitFor(() => find('.findings'))
    expect(services.apply).not.toHaveBeenCalled()
    await userEvent.click(find('.question .primary'))
    await vi.waitFor(() => expect(services.apply).toHaveBeenCalled())

    expect(vi.mocked(services.apply).mock.calls[0]?.[0]).not.toContain('<style>')
  })

  it('zeigt die Empfänger-Brille in einem abgeschotteten Rahmen', async () => {
    const { app, find } = await openApp('<p>Hallo|</p>', { session: reply })

    app.run('view.preview')
    await nextFrame()
    const frame = find<HTMLIFrameElement>('.preview-panel iframe')
    expect(frame.getAttribute('sandbox')).toBe('')
    expect(frame.getAttribute('srcdoc')).toContain('Frage')
    await userEvent.click(find('[data-screen="phone"]'))
    await nextFrame()

    expect(frame.style.width).toBe('375px')
  })

  it('erklärt im Röntgenblick, woher ein Format kommt', async () => {
    const { app, find } = await openApp(
      '<p style="text-align: right">a<span style="color: rgb(255, 0, 0)">b|</span></p>',
    )

    app.run('view.inspector')
    await nextFrame()

    const text = find('.inspector').textContent
    expect(text).toContain('Textfarbe#ff0000')
    expect(text).toContain('Ausrichtungright')
  })

  it('zeigt Summe und Durchschnitt markierter Zellen', async () => {
    const { app, find, cell } = await openApp(
      '<table><tbody><tr><td>|1</td><td>2</td><td>6</td></tr></tbody></table>',
    )

    app.editor?.setCells([cell(0), cell(1), cell(2)])
    await nextFrame()

    expect(find('.stats').textContent).toContain('Summe: 9')
    expect(find('.stats').textContent).toContain('Ø 3')
  })
})
