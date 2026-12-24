// Vorschaubereich rechts (S8.1): ein Klick zeigt, ein Doppelklick öffnet im Programm von Windows
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { closeApp, nextFrame } from '../../../tests/support/app'
import { attachmentEntry, openWithFiles } from '../../../tests/support/attachments'
import { DEFAULT_SETTINGS } from '../../core/settings/settings'

function picture(name = 'foto.png', width = 1000, height = 500): Promise<File> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')?.fillRect(0, 0, width, height)
  return new Promise((resolve) =>
    canvas.toBlob((blob) => resolve(new File([blob as Blob], name, { type: 'image/png' }))),
  )
}
const word = () => new File(['PK'], 'brief.docx')

const pane = () => document.querySelector<HTMLElement>('.side-pane')
const imageShown = () =>
  vi.waitFor(() => {
    const image = pane()?.querySelector<HTMLImageElement>('.preview-image img')
    if (!image?.naturalWidth) throw new Error('Bild noch nicht da')
    return image
  })

beforeEach(async () => {
  await page.viewport(1100, 700)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  closeApp()
  vi.restoreAllMocks()
})

describe('Ein Klick', () => {
  it('zeigt den Anhang rechts neben der Mail, die bedienbar bleibt', async () => {
    const { root, app, services, find, attachments } = await openWithFiles([await picture()])
    services.openAttachment = vi.fn()

    await userEvent.click(attachmentEntry('foto.png'))
    const image = await imageShown()

    expect(image.getAttribute('src')).toMatch(/^blob:/)
    expect(pane()?.getAttribute('aria-label')).toBe('Vorschau: foto.png')
    const mail = find('.document').getBoundingClientRect()
    const side = (pane() as HTMLElement).getBoundingClientRect()
    expect(side.left).toBeGreaterThanOrEqual(mail.right - 1)
    expect(document.querySelector('dialog')).toBeNull()

    await userEvent.click(root)
    await userEvent.keyboard('Neu ')
    expect(root.textContent).toContain('Neu')
    expect(pane()).not.toBeNull()
    expect(services.openAttachment).not.toHaveBeenCalled()
    expect(attachments.isModified).toBe(false)
    expect(app.view.dialog).toBeNull()
  })

  it('tauscht den Inhalt beim nächsten Anhang, auch mit den Pfeiltasten', async () => {
    await openWithFiles([await picture('eins.png'), await picture('zwei.png')])
    await userEvent.click(attachmentEntry('eins.png'))
    await imageShown()
    expect(attachmentEntry('eins.png').getAttribute('aria-pressed')).toBe('true')

    await userEvent.keyboard('{ArrowRight}')
    await vi.waitFor(() => expect(pane()?.getAttribute('aria-label')).toBe('Vorschau: zwei.png'))
    expect(attachmentEntry('eins.png').getAttribute('aria-pressed')).toBe('false')
    expect(document.activeElement).toBe(attachmentEntry('zwei.png'))
  })

  it('nennt für Office, HTML und Unbekanntes den Weg über das Programm', async () => {
    const { services } = await openWithFiles([word(), new File(['<b>x</b>'], 'seite.html')])
    services.openAttachment = vi.fn(async () => 'app' as const)

    await userEvent.click(attachmentEntry('seite.html'))
    await vi.waitFor(() => expect(pane()?.textContent).toContain('keine Vorschau'))
    await userEvent.click(attachmentEntry('brief.docx'))
    await vi.waitFor(() => expect(pane()?.getAttribute('aria-label')).toContain('brief.docx'))
    await userEvent.click(pane()?.querySelector('.open-external') as HTMLElement)

    await vi.waitFor(() => expect(services.openAttachment).toHaveBeenCalledOnce())
  })

  it('zeigt Programme nie und bietet auch kein Öffnen an', async () => {
    await openWithFiles([new File(['MZ'], 'setup.exe')])

    await userEvent.click(attachmentEntry('setup.exe'))

    await vi.waitFor(() => expect(pane()?.textContent).toContain('Programm oder Skript'))
    expect(pane()?.querySelector('.open-external')).toBeNull()
  })

  it('sagt es, wenn sich der Anhang nicht lesen oder das Bild nicht anzeigen lässt', async () => {
    const { port } = await openWithFiles([
      new File(['kein Bild'], 'kaputt.png'),
      await picture('weg.png'),
    ])
    await userEvent.click(attachmentEntry('kaputt.png'))
    await vi.waitFor(() => expect(pane()?.textContent).toContain('nicht anzeigen'))

    port.load.mockRejectedValue(new Error('weg'))
    await userEvent.click(attachmentEntry('weg.png'))
    await vi.waitFor(() => expect(pane()?.textContent).toContain('nicht lesen'))
  })
})

describe('Doppelklick', () => {
  it('öffnet jeden Anhang im Programm von Windows, auch Bilder; Enter ebenso', async () => {
    const { services } = await openWithFiles([await picture(), word()])
    services.openAttachment = vi.fn(async () => 'app' as const)

    await userEvent.dblClick(attachmentEntry('foto.png'))
    await vi.waitFor(() => expect(services.openAttachment).toHaveBeenCalledOnce())

    attachmentEntry('brief.docx').focus()
    await userEvent.keyboard('{Enter}')
    await vi.waitFor(() => expect(services.openAttachment).toHaveBeenCalledTimes(2))
    const names = vi.mocked(services.openAttachment).mock.calls.map(([file]) => file.name)
    expect(names).toEqual(['foto.png', 'brief.docx'])
  })
})

describe('Schliessen', () => {
  it('schliesst mit Escape und Knopf; der Fokus steht wieder beim Anhang', async () => {
    await openWithFiles([await picture()])
    await userEvent.click(attachmentEntry('foto.png'))
    await imageShown()
    pane()?.querySelector<HTMLElement>('.close-pane')?.focus()

    await userEvent.keyboard('{Escape}')
    await nextFrame()
    expect(pane()).toBeNull()
    expect(document.activeElement).toBe(attachmentEntry('foto.png'))

    // Mit der Tastatur: Leertaste zeigt, Escape in der Liste schliesst
    await userEvent.keyboard(' ')
    await imageShown()
    await userEvent.keyboard('{Escape}')
    await nextFrame()
    expect(pane()).toBeNull()

    await userEvent.click(attachmentEntry('foto.png'))
    await imageShown()
    await userEvent.click(pane()?.querySelector('.close-pane') as HTMLElement)
    await nextFrame()
    expect(pane()).toBeNull()
  })

  it('schliesst, wenn der gezeigte Anhang entfernt wird', async () => {
    const { attachments } = await openWithFiles([await picture(), word()])
    await userEvent.click(attachmentEntry('foto.png'))
    await imageShown()

    await userEvent.keyboard('{Delete}')
    await attachments.flush()
    await nextFrame()
    expect(pane()).toBeNull()
  })

  it('bleibt offen, während eine neue Datei noch angehängt wird und danach', async () => {
    const { attachments, port } = await openWithFiles([])
    const gate = Promise.withResolvers<void>()
    const add = port.add.getMockImplementation() as (file: File) => Promise<never>
    port.add.mockImplementation(async (file) => {
      await gate.promise
      return add(file)
    })
    attachments.add([await picture()])
    await nextFrame()
    await userEvent.click(attachmentEntry('foto.png'))
    const image = await imageShown()

    await vi.waitFor(() => expect(port.add).toHaveBeenCalled())
    gate.resolve()
    await attachments.flush()
    await nextFrame()
    expect(attachments.entries[0]?.status).toBe('attached')
    expect(pane()?.querySelector('.preview-image img')).toBe(image)
  })
})

describe('Breite', () => {
  it('lässt sich ziehen und mit Pfeiltasten ändern und wird gemerkt', async () => {
    const { app } = await openWithFiles([await picture()])
    await userEvent.click(attachmentEntry('foto.png'))
    await imageShown()
    const width = () => Math.round((pane() as HTMLElement).getBoundingClientRect().width)
    expect(width()).toBe(DEFAULT_SETTINGS.previewWidth)

    const handle = document.querySelector('.pane-divider') as HTMLElement
    const { left, top } = handle.getBoundingClientRect()
    const send = (type: string, x: number) =>
      handle.dispatchEvent(
        new PointerEvent(type, { bubbles: true, clientX: x, clientY: top + 50, pointerId: 1 }),
      )
    send('pointerdown', left)
    send('pointermove', left - 100)
    await nextFrame()
    expect(width()).toBe(DEFAULT_SETTINGS.previewWidth + 100)
    expect(app.settings.previewWidth).toBe(DEFAULT_SETTINGS.previewWidth)
    send('pointerup', left - 100)
    expect(app.settings.previewWidth).toBe(DEFAULT_SETTINGS.previewWidth + 100)

    handle.focus()
    await userEvent.keyboard('{ArrowRight}')
    await nextFrame()
    expect(app.settings.previewWidth).toBe(DEFAULT_SETTINGS.previewWidth + 80)
    expect(handle.getAttribute('aria-valuenow')).toBe(`${DEFAULT_SETTINGS.previewWidth + 80}`)
  })

  it('lässt der Mail immer Platz und legt sich im schmalen Fenster darüber', async () => {
    const settings = { ...DEFAULT_SETTINGS, previewWidth: 2000 }
    const { find } = await openWithFiles([await picture()], { settings })
    await userEvent.click(attachmentEntry('foto.png'))
    await imageShown()
    expect(find('.document').getBoundingClientRect().width).toBeGreaterThanOrEqual(319)

    await page.viewport(500, 700)
    await nextFrame()
    const mail = find('.document').getBoundingClientRect()
    const side = (pane() as HTMLElement).getBoundingClientRect()
    expect(mail.width).toBeGreaterThan(480)
    expect(side.left).toBeGreaterThan(20)
    expect(side.right).toBeLessThanOrEqual(501)
  })
})

describe('Bild', () => {
  it('ist eingepasst und auf Wunsch in voller Grösse', async () => {
    await openWithFiles([await picture()])
    await userEvent.click(attachmentEntry('foto.png'))
    const image = await imageShown()
    expect(image.getBoundingClientRect().width).toBeLessThan(DEFAULT_SETTINGS.previewWidth)

    await userEvent.click(pane()?.querySelector('[data-zoom="full"]') as HTMLElement)
    await nextFrame()
    expect(Math.round(image.getBoundingClientRect().width)).toBe(1000)
    expect(pane()?.textContent).toContain('1000 × 500')
  })
})
