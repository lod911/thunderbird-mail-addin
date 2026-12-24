// Anhänge im ganzen Editor-Fenster (Arbeitsweise «Nur Editor»)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeApp, nextFrame, openApp } from '../../../tests/support/app'
import { DEFAULT_MAIL_OPTIONS } from '../../core/content/mail-options'
import type { Attachment } from '../../platform/attachments'
import { AttachmentState } from '../attachment-state'
import { createInOrder } from '../in-order'
import { MailHeaderState } from '../mail-header-state'

const PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=='
const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))

const pdf = (name = 'plan.pdf') => new File(['x'.repeat(1500)], name, { type: 'application/pdf' })
const picture = () => new File([bytesOf(PIXEL)], 'foto.png', { type: 'image/png' })
/** Für den Browser ein Bild, das er aber nicht anzeigen kann */
const unreadablePicture = () => new File(['kein PNG'], 'scan.heic', { type: 'image/heic' })

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  closeApp()
  vi.restoreAllMocks()
})

async function open({ initial = [] as string[], html = '<p>Hallo|</p>' } = {}) {
  let nextId = 1
  const inCompose: Attachment[] = initial.map((name) => ({ id: nextId++, name, size: 1_234_567 }))
  const port = {
    list: vi.fn(async () => [...inCompose]),
    add: vi.fn(async ({ name, size }: File) => {
      const added = { id: nextId++, name, size }
      inCompose.push(added)
      return added
    }),
    remove: vi.fn(async (id: number) => {
      inCompose.splice(
        inCompose.findIndex((attachment) => attachment.id === id),
        1,
      )
    }),
    load: vi.fn(async () => pdf()),
  }
  const attachments = new AttachmentState([...inCompose], port)
  const mailHeader = new MailHeaderState({
    fields: {
      identityId: 'id1',
      to: [{ kind: 'address', name: '', email: 'anna@example.com' }],
      cc: [],
      bcc: [],
      subject: 'Offerte',
      ...DEFAULT_MAIL_OPTIONS,
    },
    identities: [{ id: 'id1', label: 'Ben <ben@example.com>' }],
    port: {
      write: async () => undefined,
      switchSender: vi.fn(),
      hasNewsgroups: async () => false,
    },
    inOrder: createInOrder(),
  })
  const opened = await openApp(html, { purpose: 'send', mailHeader, attachments })
  const { container } = opened
  return {
    ...opened,
    root: opened.root,
    port,
    attachments,
    header: opened.find('.mail-header'),
    shown: () => [...container.querySelectorAll('.attachment')].map((item) => item.textContent),
    settled: async () => {
      await attachments.flush().catch(() => undefined)
      await nextFrame()
    },
  }
}

/** Zieht Dateien über ein Element; liefert, ob der Browser selbst nichts mehr damit tut. */
function dragFiles(type: string, target: Element, files: File[], init: DragEventInit = {}) {
  const dataTransfer = new DataTransfer()
  for (const file of files) dataTransfer.items.add(file)
  const { left, top } = target.getBoundingClientRect()
  const event = new DragEvent(type, {
    bubbles: true,
    cancelable: true,
    composed: true,
    clientX: left + 5,
    clientY: top + 5,
    dataTransfer,
    ...init,
  })
  target.dispatchEvent(event)
  return event.defaultPrevented
}

describe('Anzeige', () => {
  it('braucht ohne Anhänge keinen Platz', async () => {
    const { container, header, attachments, settled } = await open()
    expect(container.querySelector('.attachments')).toBeNull()
    const { height } = header.getBoundingClientRect()

    attachments.add([pdf()])
    await settled()
    expect(header.getBoundingClientRect().height).toBeGreaterThan(height)
  })

  it('zeigt Name und Grösse', async () => {
    const { shown } = await open({ initial: ['offerte.pdf'] })
    expect(shown()).toEqual(['offerte.pdf1.2 MB'])
  })

  it('bleibt auch mit vielen Anhängen niedrig und scrollt', async () => {
    const { height: heightWithout } = (await open()).header.getBoundingClientRect()
    const { header, find } = await open({
      initial: Array.from({ length: 40 }, (_, index) => `eine längere Datei ${index}.pdf`),
    })
    const list = find('.attachments')
    expect(header.getBoundingClientRect().height - heightWithout).toBeLessThan(60)
    expect(list.scrollHeight).toBeGreaterThan(list.clientHeight)
  })

  it('fehlt in der anderen Arbeitsweise samt Befehl', async () => {
    const { app, container } = await openApp('<p>|</p>')
    expect(container.querySelector('.attach-button, .attachments')).toBeNull()
    expect(app.commands.get('insert.attachment').isEnabled?.(app)).toBe(false)
  })
})

describe('Hinzufügen und entfernen', () => {
  it('nimmt mehrere Dateien aus der Dateiauswahl', async () => {
    const { find, shown, settled } = await open()

    await userEvent.upload(find('.attachment-file'), [pdf('a.pdf'), pdf('b.pdf')])
    await settled()

    expect(shown()).toEqual(['a.pdf2 KB', 'b.pdf2 KB'])
  })

  it('öffnet die Dateiauswahl über Knopf und Befehl', async () => {
    const { app, find } = await open()
    const click = vi.spyOn(find<HTMLInputElement>('.attachment-file'), 'click').mockReturnValue()

    find('.attach-button').click()
    app.run('insert.attachment')

    expect(click).toHaveBeenCalledTimes(2)
  })

  it('entfernt mit der Tastatur und behält den Fokus', async () => {
    const { find, shown, settled, port, root } = await open({ initial: ['a', 'b', 'c'] })
    find('.attach-button').focus()
    await userEvent.keyboard('{Tab}{ArrowRight}')
    expect(document.activeElement?.getAttribute('aria-label')).toBe('b, 1.2 MB')

    await userEvent.keyboard('{Delete}')
    await settled()
    expect(shown()).toEqual(['a1.2 MB', 'c1.2 MB'])
    expect(document.activeElement?.getAttribute('aria-label')).toBe('c, 1.2 MB')

    await userEvent.keyboard('{Delete}')
    await settled()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('a, 1.2 MB')

    await userEvent.keyboard('{Delete}')
    await settled()
    expect(shown()).toEqual([])
    expect(document.activeElement).toBe(find('.attach-button'))
    expect(port.remove.mock.calls).toEqual([[2], [3], [1]])
    expect(root.textContent).toBe('Hallo')
  })
})

describe('Hineinziehen', () => {
  it('zeigt den Kopfbereich als Ablage, ohne dass etwas verrutscht', async () => {
    const { header, find, container, root } = await open()
    const { height } = header.getBoundingClientRect()

    dragFiles('dragover', root, [pdf()])
    await nextFrame()
    expect(find('.attachment-drop').textContent).toContain('Hier ablegen')

    dragFiles('dragover', find('.mail-header select'), [pdf()])
    await nextFrame()
    expect(find('.attachment-drop.over').textContent).toContain('Loslassen')
    expect(header.getBoundingClientRect().height).toBe(height)

    dragFiles('dragleave', header, [pdf()])
    await nextFrame()
    expect(container.querySelector('.attachment-drop')).toBeNull()
  })

  it('hängt auf dem Kopfbereich alles an, auch Bilder', async () => {
    const { find, shown, settled, root, container } = await open()
    const field = find('.mail-header input')

    expect(dragFiles('dragover', field, [pdf(), picture()])).toBe(true)
    expect(dragFiles('drop', field, [pdf(), picture()])).toBe(true)
    await settled()

    expect(shown()).toEqual(['plan.pdf2 KB', 'foto.png1 KB'])
    expect(root.querySelector('img')).toBeNull()
    expect(container.querySelector('.attachment-drop')).toBeNull()
  })

  it('fügt im Textfeld Bilder in den Text ein und hängt alles andere an', async () => {
    const { root, shown, settled, find } = await open()

    dragFiles('drop', root, [picture(), pdf(), unreadablePicture()])
    await vi.waitFor(() => expect(shown()).toHaveLength(2))
    await settled()

    expect(root.querySelectorAll('img')).toHaveLength(1)
    expect(shown()).toEqual(['plan.pdf2 KB', 'scan.heic1 KB'])
    expect(find('.message').textContent).toContain('«scan.heic»')
  })

  it('lässt eine daneben abgelegte Datei nirgends das Fenster ersetzen', async () => {
    const { app, container, find, shown, settled } = await open()
    app.run('view.preview')
    await nextFrame()

    for (const target of [
      ...['.toolbar', '.document', '.page', '.status-bar', '.screen-host'].map((s) => find(s)),
      container,
      document.body,
      document.documentElement,
    ]) {
      expect(dragFiles('dragover', target, [pdf()])).toBe(true)
      expect(dragFiles('drop', target, [pdf()])).toBe(true)
    }
    await settled()
    expect(shown()).toEqual([])

    // Ein Rahmen meldet dem Editor nichts, also darf ihn die Datei gar nicht treffen
    await userEvent.hover(find('.mail-header'))
    expect(getComputedStyle(find('.screen')).pointerEvents).toBe('none')
    await userEvent.hover(find('.screen-host'))
    expect(getComputedStyle(find('.screen')).pointerEvents).toBe('auto')
  })

  it('lässt gezogenen Text in Ruhe', async () => {
    const { find, container } = await open()
    const dataTransfer = new DataTransfer()
    dataTransfer.setData('text/plain', 'Offerte')

    expect(dragFiles('dragover', find('.mail-header'), [], { dataTransfer })).toBe(false)
    await nextFrame()
    expect(container.querySelector('.attachment-drop')).toBeNull()
  })

  it('nimmt während des Sendens nichts mehr an', async () => {
    const { app, header, root, shown, settled, find } = await open()
    app.update({ busy: true })
    await nextFrame()

    expect(dragFiles('drop', header, [pdf()])).toBe(true)
    dragFiles('drop', root, [pdf()])
    await settled()

    expect(shown()).toEqual([])
    expect(find('.message.error').textContent).toContain('Während des Sendens')
  })
})

describe('Einfügen ins Textfeld', () => {
  function paste(files: File[], text = '') {
    const data = new DataTransfer()
    if (text) data.setData('text/plain', text)
    for (const file of files) data.items.add(file)
    return data
  }

  it('hängt eine Datei an, die kein Bild ist, statt ihren Pfad einzufügen', async () => {
    const { app, root, shown, settled } = await open()

    app.editor?.paste(paste([pdf()], '/home/ben/plan.pdf'))
    await settled()

    expect(shown()).toEqual(['plan.pdf2 KB'])
    expect(root.textContent).toBe('Hallo')
  })

  it('fügt ein Bild in den Text ein', async () => {
    const { app, root, shown } = await open()

    app.editor?.paste(paste([picture()]))

    await vi.waitFor(() => expect(root.querySelector('img')).not.toBeNull())
    expect(shown()).toEqual([])
  })

  it('verhält sich in der anderen Arbeitsweise wie bisher', async () => {
    const { app, root, find } = await openApp('<p>Hallo|</p>')

    app.editor?.paste(paste([pdf()], ' Welt'))
    expect(root.textContent).toBe('Hallo Welt')

    dragFiles('drop', root, [pdf()])
    await vi.waitFor(() => expect(find('.message.error').textContent).toContain('ist kein Bild'))
  })
})

describe('Senden und Schliessen', () => {
  it('sendet erst, wenn alles angehängt ist', async () => {
    const { attachments, port, find, services, container } = await open()
    let finish = () => {}
    port.add.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = () => resolve({ id: 9, name: 'gross.zip', size: 5 })
      }),
    )
    attachments.add([pdf('gross.zip')])
    await nextFrame()
    expect(container.querySelector('.attachment')?.textContent).toContain('wird angehängt')

    find('.send').click()
    await nextFrame()
    expect(services.apply).not.toHaveBeenCalled()

    finish()
    await vi.waitFor(() => expect(services.apply).toHaveBeenCalledOnce())
  })

  it('sendet nicht, wenn eine Datei fehlt, und nennt sie', async () => {
    const { attachments, port, find, services, settled } = await open()
    port.add.mockRejectedValue(new Error('voll'))
    attachments.add([pdf()])
    await settled()
    expect(find('.attachment.failed').textContent).toContain('nicht angehängt')

    find('.send').click()
    await vi.waitFor(() =>
      expect(find('.message.error').textContent).toContain('«plan.pdf» liess sich nicht anhängen'),
    )
    expect(services.apply).not.toHaveBeenCalled()

    find('.attachment-remove').click()
    await settled()
    find('.send').click()
    await vi.waitFor(() => expect(services.apply).toHaveBeenCalledOnce())
  })

  it('zählt einen Anhang als Änderung', async () => {
    const { app, attachments, services } = await open()
    expect(app.hasChanges()).toBe(false)
    attachments.add([pdf()])

    app.composeClosed()

    expect(services.closeWindow).not.toHaveBeenCalled()
    expect(app.view.dialog?.kind).toBe('composeClosed')
  })
})

describe('Öffnen im Programm (S7.13, S8.1)', () => {
  const entry = (name: string) =>
    document.querySelector<HTMLButtonElement>(
      `.attachment-open[aria-label^="${name}"]`,
    ) as HTMLButtonElement

  it('öffnet PDF per Doppelklick ausserhalb des Editors; die Mail bleibt, wie sie war', async () => {
    const opened = await open({ initial: ['plan.pdf'] })
    const { services, port, attachments } = opened
    services.openAttachment = vi.fn(async () => 'app' as const)

    await userEvent.dblClick(entry('plan.pdf'))

    await vi.waitFor(() => expect(services.openAttachment).toHaveBeenCalledOnce())
    const file = vi.mocked(services.openAttachment).mock.calls[0]?.[0] as File
    expect([file.name, file.type]).toEqual(['plan.pdf', 'application/pdf'])
    expect(port.add).not.toHaveBeenCalled()
    expect(port.remove).not.toHaveBeenCalled()
    expect(attachments.isModified).toBe(false)
    expect(opened.app.view.message?.text).toContain('geht im passenden Programm auf')
  })

  it('öffnet auch eine eben angehängte Datei', async () => {
    const { attachments, services, port } = await open()
    // Noch unterwegs: Der Inhalt kommt direkt aus der gewählten Datei
    port.add.mockImplementation(() => new Promise(() => undefined))
    attachments.add([picture()])
    await nextFrame()
    services.openAttachment = vi.fn()

    await userEvent.dblClick(entry('foto.png'))

    await vi.waitFor(() => expect(services.openAttachment).toHaveBeenCalledOnce())
  })

  it('öffnet keine Programme und sagt warum', async () => {
    const { app, services, port } = await open({ initial: ['setup.exe'] })
    port.load.mockImplementation(async () => new File(['MZ'], 'setup.exe'))
    services.openAttachment = vi.fn(async () => 'blocked' as const)

    await userEvent.dblClick(entry('setup.exe'))

    await vi.waitFor(() => expect(app.view.message?.text).toContain('Zur Sicherheit'))
    expect(app.view.message?.isError).toBe(true)
  })

  it('meldet, wenn sich ein Anhang nicht lesen oder nicht öffnen lässt', async () => {
    const { app, services, port } = await open({ initial: ['weg.docx', 'notiz.txt'] })
    // Nicht nur einmal: Schon der erste Klick des Doppelklicks lädt, für die Vorschau
    port.load.mockImplementation(async () => {
      throw new Error('weg')
    })
    await userEvent.dblClick(entry('weg.docx'))
    await vi.waitFor(() =>
      expect(app.view.message?.text).toBe('«weg.docx» lässt sich nicht lesen.'),
    )

    port.load.mockImplementation(
      async () => new File(['Hallo'], 'notiz.txt', { type: 'text/plain' }),
    )
    services.openAttachment = undefined
    await userEvent.dblClick(entry('notiz.txt'))
    await vi.waitFor(() => expect(app.view.message?.text).toContain('nicht öffnen'))
  })
})
