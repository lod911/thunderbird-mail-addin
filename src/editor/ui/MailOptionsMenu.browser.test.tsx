import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeApp, nextFrame, openApp } from '../../../tests/support/app'
import { DEFAULT_MAIL_OPTIONS, type MailOptions } from '../../core/content/mail-options'
import type { App } from '../app'
import { createInOrder } from '../in-order'
import { type MailHeaderPort, MailHeaderState } from '../mail-header-state'
import { paletteEntries } from './Palette'

afterEach(closeApp)

async function open(options: Partial<MailOptions> = {}) {
  const port = {
    write: vi.fn<MailHeaderPort['write']>(async () => undefined),
    switchSender: vi.fn<MailHeaderPort['switchSender']>(),
    hasNewsgroups: vi.fn(async () => false),
  }
  const mailHeader = new MailHeaderState({
    fields: {
      ...{ identityId: 'id1', to: [], cc: [], bcc: [], subject: 'Offerte' },
      ...DEFAULT_MAIL_OPTIONS,
      ...options,
    },
    identities: [{ id: 'id1', label: 'Ben <ben@example.com>' }],
    port,
    inOrder: createInOrder(),
  })
  const opened = await openApp('<p>Hallo</p>', { purpose: 'send', mailHeader })
  const button = opened.find<HTMLButtonElement>('.mail-options > button')
  return { ...opened, mailHeader, port, button }
}

const menu = () => document.querySelector('[role="menu"]')
const items = () => [...document.querySelectorAll<HTMLElement>('[role="menu"] button')]
const focused = () => document.activeElement?.textContent
const press = async (keys: string) => {
  await userEvent.keyboard(keys)
  await nextFrame()
}

describe('Menü «Optionen»', () => {
  it('zeigt Priorität, Lesebestätigung und den Weg ins Thunderbird-Fenster', async () => {
    const { button } = await open({ priority: 'low', returnReceipt: true })

    await userEvent.click(button)
    await nextFrame()

    expect(items().map((item) => [item.textContent, item.getAttribute('aria-checked')])).toEqual([
      ['Höchste', 'false'],
      ['Hoch', 'false'],
      ['Normal', 'false'],
      ['Niedrig', 'true'],
      ['Niedrigste', 'false'],
      ['Lesebestätigung anfordern', 'true'],
      ['Im Thunderbird-Fenster weiterschreiben', null],
    ])
    const box = menu()?.getBoundingClientRect() as DOMRect
    expect(box.right).toBeLessThanOrEqual(innerWidth)
    expect(menu()?.contains(document.elementFromPoint(box.left + 9, box.bottom - 9))).toBe(true)
  })

  it('schreibt die Wahl in die Mail und zeigt Abweichendes auch geschlossen', async () => {
    const { button, port, mailHeader } = await open()
    expect(button.textContent).toBe('Optionen')
    expect(button.getAttribute('aria-label')).toBe('Optionen')

    await userEvent.click(button)
    await userEvent.click(items()[0] as HTMLElement)
    await nextFrame()
    expect(menu()).toBeNull()
    await userEvent.click(button)
    await userEvent.click(items()[5] as HTMLElement)
    await mailHeader.flush()
    await nextFrame()

    expect(port.write.mock.calls).toEqual([[{ priority: 'highest' }], [{ returnReceipt: true }]])
    expect(button.textContent).toBe('Priorität: HöchsteLesebestätigungOptionen')
    expect(button.getAttribute('aria-label')).toBe('Optionen, Priorität: Höchste, Lesebestätigung')
    expect(mailHeader.isModified).toBe(true)

    await userEvent.click(button)
    await userEvent.click(items()[2] as HTMLElement)
    await nextFrame()
    expect(button.textContent).toBe('LesebestätigungOptionen')
  })

  it('lässt sich ganz mit der Tastatur bedienen', async () => {
    const { button, mailHeader, container } = await open()
    // Tab vorwärts überspringt den Knopf (S9.11); rückwärts ist er erreichbar
    container.querySelector<HTMLElement>('.recipients input')?.focus()
    await press('{Shift>}{Tab}{/Shift}')
    expect(document.activeElement).toBe(button)

    await press('{Enter}')
    expect(focused()).toBe('Normal')
    await press('{ArrowUp}{Enter}')
    expect(mailHeader.fields.priority).toBe('high')
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(button)

    await press('{ArrowDown}')
    expect(focused()).toBe('Hoch')
    await press('{End}')
    expect(focused()).toBe('Im Thunderbird-Fenster weiterschreiben')
    await press('{ArrowDown}')
    expect(focused()).toBe('Höchste')
    await press('{ArrowUp}{ArrowUp} ')
    expect(mailHeader.fields.returnReceipt).toBe(true)

    await press('{Enter}{Escape}')
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(button)

    await press('{Enter}{Tab}')
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(container.querySelector('.recipients input'))
  })

  it('schliesst beim Klick daneben', async () => {
    const { button, root } = await open()
    await userEvent.click(button)
    await nextFrame()

    await userEvent.click(root)
    await nextFrame()

    expect(menu()).toBeNull()
  })

  it('schreibt im Thunderbird-Fenster weiter, sobald dort alles angekommen ist', async () => {
    const { button, services, app } = await open()
    let finish: (isComplete: boolean) => void = () => {}
    services.syncCompose = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)))
    services.continueInCompose = vi.fn(async () => undefined)
    app.flushInput = vi.fn()

    await userEvent.click(button)
    await userEvent.click(items()[6] as HTMLElement)
    expect(app.flushInput).toHaveBeenCalledOnce()
    expect(services.continueInCompose).not.toHaveBeenCalled()

    finish(true)
    await vi.waitFor(() => expect(services.continueInCompose).toHaveBeenCalledOnce())
  })
})

describe('Befehlspalette', () => {
  const COUNT = 7
  const found = (app: App) =>
    paletteEntries(app, '')
      .map(({ command }) => command.id)
      .filter((id) => id.startsWith('mail.'))

  it('bietet dasselbe an, aber nur beim Senden aus dem Editor', async () => {
    const { app, mailHeader } = await open()
    app.run('mail.priority.lowest')
    app.run('mail.returnReceipt')
    expect(mailHeader.fields).toMatchObject({ priority: 'lowest', returnReceipt: true })
    expect(paletteEntries(app, 'dringend')[0]?.label).toContain('Priorität')
    expect(paletteEntries(app, 'verschlüsseln')[0]?.command.id).toBe('mail.thunderbirdWindow')

    const all = app.commands.all().filter(({ id }) => id.startsWith('mail.'))
    expect(all).toHaveLength(COUNT)
    expect(all.every((command) => command.isEnabled?.(app))).toBe(true)
    app.update({ busy: true })
    expect(found(app)).toEqual([])

    for (const purpose of ['mail', 'signature'] as const) {
      expect(found((await openApp('<p>Hallo</p>', { purpose })).app)).toEqual([])
    }
  })
})
