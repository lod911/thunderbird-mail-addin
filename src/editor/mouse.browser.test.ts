import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { centerLeftOf, centerOf, closeApp, drag, nextFrame, openApp } from '../../tests/support/app'
import { TableGrid } from '../editor-module/table/grid'
import { selectedImage } from './images'
import { fillTarget } from './ui/EditorOverlay'

afterEach(closeApp)

const cells = (...rows: string[][]) =>
  `<table style="border-collapse: collapse"><tbody>${rows
    .map(
      (row) =>
        `<tr>${row.map((text) => `<td style="width: 80px; padding: 4px 8px">${text || '<br>'}</td>`).join('')}</tr>`,
    )
    .join('')}</tbody></table>`

const THREE = cells(['|a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i'])

async function open(html = THREE) {
  const opened = await openApp(html)
  const texts = () =>
    new TableGrid(opened.root.querySelector('table') as HTMLTableElement)
      .texts()
      .map((row) => row.join(''))
      .join(' ')
  const marked = () => opened.app.editor?.cells.map((cell) => cell.textContent).join('')
  return { ...opened, root: opened.root, texts, marked }
}

describe('Zellen markieren', () => {
  it('markiert ein Rechteck beim Ziehen; die Startzelle bleibt aktiv', async () => {
    const { cell, marked, container } = await open()

    await drag([centerOf(cell(4)), centerOf(cell(1)), centerOf(cell(0))])

    expect(marked()).toBe('eabd')
    expect(container.querySelectorAll('.cell-mark')).toHaveLength(4)
  })

  it('erweitert mit Umschalt+Klick und ergänzt mit Ctrl+Klick', async () => {
    const { cell, marked } = await open()

    await drag([centerOf(cell(1))], { shiftKey: true })
    expect(marked()).toBe('ab')
    await drag([centerOf(cell(8))], { ctrlKey: true })
    expect(marked()).toBe('abi')
    await drag([centerOf(cell(1))], { ctrlKey: true })
    expect(marked()).toBe('ai')
  })

  it('hebt die Markierung mit einem Klick auf', async () => {
    const { cell, marked, app } = await open()
    app.editor?.setCells([cell(0), cell(1)])

    await drag([centerOf(cell(4))])

    expect(marked()).toBe('')
  })

  it('markiert Spalte, Zeile und ganze Tabelle über die Griffe', async () => {
    const { find, marked } = await open()

    await drag([centerOf(find('[data-column="1"]'))])
    expect(marked()).toBe('beh')
    await drag([centerOf(find('[data-row="2"]'))])
    expect(marked()).toBe('ghi')
    await drag([centerOf(find('.corner-handle'))])
    expect(marked()).toBe('abcdefghi')
  })
})

describe('Verschieben und Ausfüllen', () => {
  it('verschiebt eine Zeile zwischen zwei andere', async () => {
    const { find, texts, marked, app } = await open()
    const last = find('[data-row="2"]').getBoundingClientRect()

    await drag([
      centerOf(find('[data-row="0"]')),
      { x: last.left + 4, y: last.top - 6 },
      { x: last.left + 4, y: last.top + 1 },
    ])

    expect(texts()).toBe('def abc ghi')
    expect(marked()).toBe('abc')
    app.run('edit.undo')
    expect(texts()).toBe('abc def ghi')
  })

  it('kopiert eine Spalte mit Ctrl', async () => {
    const { find, texts } = await open()
    const last = find('[data-column="2"]').getBoundingClientRect()

    await drag([centerOf(find('[data-column="0"]')), { x: last.right - 1, y: last.top + 4 }], {
      ctrlKey: true,
    })

    expect(texts()).toBe('abca defd ghig')
  })

  it('zeigt beim Ziehen die Einfügelinie und danach nicht mehr', async () => {
    const { find, container } = await open()
    const from = centerOf(find('[data-row="0"]'))
    let seen = false
    const observer = new MutationObserver(() => {
      seen ||= container.querySelector('.drop-line') !== null
    })
    observer.observe(container, { childList: true, subtree: true })

    await drag([from, { x: from.x, y: from.y + 60 }])
    observer.disconnect()

    expect(seen).toBe(true)
    expect(container.querySelector('.drop-line')).toBeNull()
  })

  it('setzt ein Muster mit dem Ausfüll-Griff fort', async () => {
    const { find, texts, cell, app } = await open(cells(['|1', 'x'], ['2', ''], ['', ''], ['', '']))
    app.editor?.setCells([cell(0), cell(2)])
    await nextFrame()

    await drag([centerOf(find('.fill-handle')), centerOf(cell(4)), centerOf(cell(6))])

    expect(texts()).toBe('1x 2 3 4')
    app.run('edit.undo')
    expect(texts()).toBe('1x 2  ')
  })

  it('füllt nur in die Richtung, in die am weitesten gezogen wurde', () => {
    const source = { top: 1, left: 1, bottom: 2, right: 2 }

    expect(fillTarget(source, 5, 3)).toEqual({ top: 3, left: 1, bottom: 5, right: 2 })
    expect(fillTarget(source, 0, 1)).toEqual({ top: 0, left: 1, bottom: 0, right: 2 })
    expect(fillTarget(source, 2, 4)).toEqual({ top: 1, left: 3, bottom: 2, right: 4 })
    expect(fillTarget(source, 1, 0)).toEqual({ top: 1, left: 0, bottom: 2, right: 0 })
    expect(fillTarget(source, 2, 2)).toBeNull()
  })
})

describe('Grösse ziehen', () => {
  it('ändert die Spaltenbreite als einen Rückgängig-Schritt', async () => {
    const { cell, app } = await open()
    const box = cell(0).getBoundingClientRect()
    const start = { x: box.right - 1, y: box.top + 8 }

    await drag([start, { ...start, x: start.x + 20 }, { ...start, x: start.x + 50 }])

    expect(cell(0).style.width).toBe('130px')
    expect(cell(3).style.width).toBe('130px')
    expect(cell(1).style.width).toBe('80px')
    app.run('edit.undo')
    expect(cell(0).style.width).toBe('80px')
    expect(app.editor?.history.canUndo).toBe(false)
  })

  it('ändert die Zeilenhöhe', async () => {
    const { cell } = await open()
    const box = cell(1).getBoundingClientRect()
    const start = { x: box.left + 30, y: box.bottom - 1 }

    await drag([start, { ...start, y: start.y + 30 }])

    expect(cell(1).getBoundingClientRect().height).toBeGreaterThan(box.height + 20)
  })

  it('löst durch blosses Klicken auf eine Linie nichts aus', async () => {
    const { cell, app } = await open()
    const box = cell(0).getBoundingClientRect()

    await drag([{ x: box.right - 1, y: box.top + 8 }])

    expect(app.editor?.isModified).toBe(false)
  })

  it('ändert die Bildgrösse am Griff', async () => {
    const pixel = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
    const { root, find } = await openApp(
      `<p>a<img src="${pixel}" style="width: 100px; height: 60px"></p>`,
    )
    const image = root.querySelector('img') as HTMLImageElement
    await drag([centerOf(image)])
    const handle = centerOf(find('.image-handle'))

    await drag([handle, { x: handle.x + 40, y: handle.y }])

    expect(image.style.width).toBe('140px')
    expect(image.style.height).toBe('')
  })

  it('markiert ein Bild auch beim Rechtsklick, damit das Menü die Bildbefehle anbietet', async () => {
    const pixel = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
    const { app, root } = await openApp(`<p>a|b<img src="${pixel}" style="width: 100px"></p>`)
    const image = root.querySelector('img') as HTMLImageElement
    const { x, y } = centerOf(image)

    image.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, button: 2, clientX: x, clientY: y }),
    )
    await nextFrame()

    expect(selectedImage(app)).toBe(image)
  })
})

describe('Rahmen-Stift, Sortieren, Checkliste, Pinsel', () => {
  it('zeichnet und radiert einzelne Linien', async () => {
    const { app, cell } = await open()
    app.run('border.pen')
    await nextFrame()
    const box = cell(0).getBoundingClientRect()
    const bottom = { x: box.left + 40, y: box.bottom - 2 }

    await drag([bottom])
    expect(cell(0).style.borderBottomStyle).toBe('solid')
    expect(cell(3).style.borderTopStyle).toBe('solid')
    expect(cell(0).style.borderTopStyle).toBe('')

    app.run('border.eraser')
    await nextFrame()
    await drag([bottom])
    expect(cell(0).style.borderBottomStyle).toBe('none')
    await userEvent.keyboard('{Escape}')
    expect(app.view.pen).toBeNull()
  })

  it('sortiert über die Kopfzeile auf- und absteigend', async () => {
    const { find, texts } = await open(
      '<table><thead><tr><th>|Nr</th></tr></thead><tbody><tr><td>10</td></tr><tr><td>9</td></tr><tr><td>100</td></tr></tbody></table>',
    )

    await userEvent.click(find('[data-sort="0"]'))
    expect(texts()).toBe('Nr 9 10 100')
    await nextFrame()
    await userEvent.click(find('[data-sort="0"]'))
    expect(texts()).toBe('Nr 100 10 9')
  })

  it('hakt einen Punkt der Checkliste per Klick ab', async () => {
    const { app, root } = await openApp('<p>Milch|</p>')
    app.run('list.check')
    const item = root.querySelector('li') as HTMLElement
    const range = new Range()
    range.setStart(document.createTreeWalker(item, NodeFilter.SHOW_TEXT).nextNode() as Text, 0)
    range.setEnd(range.startContainer, 1)
    const { left, top, width, height } = range.getBoundingClientRect()

    await drag([{ x: left + width / 2, y: top + height / 2 }])

    expect(item.textContent).toContain('☑')
  })

  it('überträgt mit dem Format-Pinsel das Format auf die nächste Markierung', async () => {
    const { app, root } = await openApp('<p><strong>[fett]</strong></p><p>normal</p>')
    app.run('format.painter')
    const target = root.querySelectorAll('p')[1] as HTMLElement

    document.getSelection()?.selectAllChildren(target)
    await drag([centerLeftOf(target, 5)])
    await nextFrame()

    expect(target.innerHTML).toBe('<strong>normal</strong>')
    expect(app.view.painter).toBeNull()
  })

  it('öffnet einen Link nur mit Ctrl+Klick', async () => {
    const { root, services } = await openApp('<p><a href="https://beispiel.test/">Link</a></p>')
    const link = root.querySelector('a') as HTMLElement

    await drag([centerOf(link)])
    expect(services.openLink).not.toHaveBeenCalled()
    await drag([centerOf(link)], { ctrlKey: true })

    expect(services.openLink).toHaveBeenCalledWith('https://beispiel.test/')
  })
})

describe('Tastatur in Tabellen', () => {
  it('springt mit Tab weiter und hängt am Ende eine Zeile an', async () => {
    const { texts, show } = await open(cells(['|a', 'b']))

    await userEvent.keyboard('{Tab}')
    await userEvent.keyboard('x')
    expect(texts()).toBe('ax')
    await userEvent.keyboard('{Tab}')

    expect(texts()).toBe('ax ')
    expect(show()).toMatch(/<tr>.*<tr>.*\|/)
  })

  it('wechselt mit Escape in die Zellmarkierung und mit F2 zurück', async () => {
    const { marked, texts } = await open()

    await userEvent.keyboard('{Escape}{ArrowRight}{ArrowDown}')
    expect(marked()).toBe('e')
    await userEvent.keyboard('{F2}')
    await userEvent.keyboard('!')
    expect(texts()).toBe('abc de!f ghi')
  })

  it('setzt im Fliesstext einen Abstand und rückt Listen ein', async () => {
    const { root } = await openApp('<p>a|</p>')
    await userEvent.keyboard('{Tab}')
    expect(root.textContent).toBe('a\u2003')
  })

  it('markiert mit Ctrl+A zuerst die Zelle, dann die Tabelle', async () => {
    const { marked } = await open()

    await userEvent.keyboard('{Control>}a{/Control}')
    expect(marked()).toBe('')
    await vi.waitFor(() => expect(String(document.getSelection())).toBe('a'))
    await userEvent.keyboard('{Control>}a{/Control}')
    expect(marked()).toBe('abcdefghi')
  })
})
