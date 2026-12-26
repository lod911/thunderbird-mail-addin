// Der Kopfbereich im ganzen Editor-Fenster (Arbeitsweise «Nur Editor»)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeApp, nextFrame, openApp, session } from '../../../tests/support/app'
import type { EditorSession } from '../../core/content/editor-session'
import { DEFAULT_MAIL_OPTIONS } from '../../core/content/mail-options'
import type { Recipient } from '../../core/recipients/recipient'
import type { SenderSwitch } from '../../platform/compose-header'
import { createInOrder } from '../in-order'
import { type MailHeaderPort, MailHeaderState } from '../mail-header-state'
import type { MailHeaderFields } from './MailHeader'

const ANNA: Recipient = { kind: 'address', name: 'Anna Muster', email: 'anna@example.com' }
const BEAT: Recipient = { kind: 'address', name: '', email: 'beat@example.com' }
const OLD = '<div class="moz-signature">-- <br>Ben</div>'
const NEW = '<div class="moz-signature">-- <br>Verein</div>'
/** Zustand vor oder nach einem Absenderwechsel */
const state = (html: string): SenderSwitch['after'] => ({
  html,
  cc: [],
  bcc: [],
  returnReceipt: false,
})
const QUOTE = '<div class="moz-cite-prefix">Am …</div><blockquote type="cite">Alt</blockquote>'

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  closeApp()
  vi.restoreAllMocks()
})

async function open({
  fields = {},
  mail = {},
  html,
}: {
  fields?: Partial<MailHeaderFields>
  mail?: Partial<EditorSession>
  html?: string
} = {}) {
  const port = {
    write: vi.fn<MailHeaderPort['write']>(async () => undefined),
    switchSender: vi.fn<MailHeaderPort['switchSender']>(),
    hasNewsgroups: vi.fn(async () => false),
  }
  const mailHeader = new MailHeaderState({
    fields: {
      ...DEFAULT_MAIL_OPTIONS,
      ...{ identityId: 'id1', to: [ANNA], cc: [], bcc: [], subject: 'Offerte' },
      ...fields,
    },
    identities: [
      { id: 'id1', label: 'Ben <ben@example.com>' },
      { id: 'id2', label: 'Verein <verein@example.com>' },
    ],
    port,
    inOrder: createInOrder(),
  })
  const app = await openApp(html, { purpose: 'send', mailHeader, session: session(mail) })
  const field = (label: string) => {
    const labels = [...app.container.querySelectorAll('label')]
    return labels.find((l) => l.textContent === label)?.control as HTMLInputElement
  }
  /** Wechselt den Absender; Thunderbird liefert danach den Mailtext `mailHtml`. */
  const switchSender = async (mailHtml: string) => {
    port.switchSender.mockResolvedValueOnce({ before: state(''), after: state(mailHtml) })
    field('Absender').focus()
    await userEvent.selectOptions(field('Absender'), 'id2')
    await mailHeader.flush()
    await nextFrame()
  }
  return { ...app, root: app.root, port, mailHeader, field, switchSender }
}

const message = (container: Element) => container.querySelector('.message.error')?.textContent

describe('Einbau', () => {
  it('steht nur beim Senden aus dem Editor da, über der Hauptleiste', async () => {
    const { container, field } = await open()
    const header = container.querySelector('.mail-header') as Element
    const toolbar = container.querySelector('.toolbar') as Element
    expect(header.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      toolbar.getBoundingClientRect().top,
    )
    expect(field('Betreff').value).toBe('Offerte')

    const { container: other } = await openApp()
    expect(other.querySelector('.mail-header')).toBeNull()
  })

  it('beginnt im Text, ohne Empfänger aber im Feld «An»', async () => {
    const { root } = await open()
    expect(document.activeElement).toBe(root)

    const { field } = await open({ fields: { to: [] } })
    expect(document.activeElement).toBe(field('An'))
  })

  it('Esc wirkt wie «Abbrechen», ausser in der Absender-Auswahl', async () => {
    const { app, field, find } = await open()
    // Eine neue Mail ohne Änderung wird verworfen; hier zählt nur, ob «Abbrechen» ausgelöst wird
    const cancel = vi.spyOn(app, 'requestClose')

    // Eine offene Auswahlliste schliesst der Browser mit Esc; das Fenster bleibt
    find<HTMLSelectElement>('.mail-header select').focus()
    await userEvent.keyboard('{Escape}')
    expect(cancel).not.toHaveBeenCalled()

    await userEvent.click(field('Betreff'))
    await userEvent.keyboard('{Escape}')
    expect(cancel).toHaveBeenCalledTimes(1)
  })

  it('zeigt geänderte Felder und meldet sie weiter', async () => {
    const { field, port, mailHeader } = await open()

    await userEvent.click(field('An'))
    await userEvent.keyboard('beat@example.com{Enter}')
    await mailHeader.flush()
    await nextFrame()

    expect(port.write).toHaveBeenCalledExactlyOnceWith({ to: [ANNA, BEAT] })
    expect(document.querySelectorAll('.recipient')).toHaveLength(2)
  })
})

describe('Senden', () => {
  it('schreibt zuerst den Kopf, auch einen erst getippten Empfänger', async () => {
    const { field, port, find, services } = await open({ fields: { to: [] } })
    await userEvent.click(field('An'))
    await userEvent.keyboard('beat@example.com')

    // Ohne das Feld zu verlassen, wie über die Befehlspalette
    find('.send').click()

    await vi.waitFor(() => expect(services.apply).toHaveBeenCalledOnce())
    expect(port.write).toHaveBeenCalledExactlyOnceWith({ to: [BEAT] })
    expect(port.write.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(services.apply).mock.invocationCallOrder[0] ?? 0,
    )
  })

  it('sendet nicht mit ungültiger Adresse und lässt danach weiterarbeiten', async () => {
    const { field, find, container, services } = await open()
    await userEvent.click(field('An'))
    await userEvent.keyboard('carla@')

    await userEvent.click(find('.send'))
    await nextFrame()

    expect(services.apply).not.toHaveBeenCalled()
    expect(message(container)).toContain('«carla@» ist keine gültige Adresse')

    await userEvent.click(find('[aria-label="carla@ entfernen"]'))
    await userEvent.click(find('.send'))
    await vi.waitFor(() => expect(services.apply).toHaveBeenCalledOnce())
  })

  it('sendet nicht, wenn sich der Kopf nicht schreiben lässt', async () => {
    const { field, port, find, container, services } = await open()
    port.write.mockRejectedValue(new Error('weg'))
    await userEvent.click(field('Betreff'))
    await userEvent.keyboard(' 2')

    await userEvent.click(find('.send'))
    await nextFrame()

    expect(services.apply).not.toHaveBeenCalled()
    expect(message(container)).toContain('nicht gesendet')
  })
})

describe('Tastatur', () => {
  it('lässt den Mailtext in Ruhe, solange der Fokus im Kopfbereich ist', async () => {
    const { field, root, find, app } = await open({ html: '<p>[Text]</p>' })
    app.run('text.italic')
    const before = root.innerHTML
    expect(before).toContain('Text')
    expect(before).not.toBe('<p>Text</p>')

    await userEvent.click(field('Betreff'))
    await userEvent.keyboard('{Control>}b{/Control}{Shift>} {/Shift}{Tab}')
    // Auch auf dem Knopf eines Empfängers
    find('.recipient-name').focus()
    await userEvent.keyboard('{Control>}z{/Control}{Control>}b{/Control}')

    expect(root.innerHTML).toBe(before)
  })

  it('sendet mit Ctrl+Enter auch aus dem Kopfbereich, selbst wenn im Text eine Tabelle dran ist', async () => {
    const { field, root, port, services } = await open({
      fields: { to: [] },
      html: '<table><tbody><tr><td>x|</td></tr></tbody></table>',
    })
    await userEvent.click(field('An'))
    await userEvent.keyboard('beat@example.com{Control>}{Enter}{/Control}')

    await vi.waitFor(() => expect(services.apply).toHaveBeenCalledOnce())
    expect(port.write).toHaveBeenCalledExactlyOnceWith({ to: [BEAT] })
    expect(root.querySelectorAll('tr')).toHaveLength(1)
  })
})

describe('Schliessen', () => {
  it('zählt einen geänderten Kopfbereich wie geänderten Text', async () => {
    const { field, services, app } = await open()
    await userEvent.click(field('Betreff'))
    await userEvent.keyboard('!')

    app.composeClosed()

    expect(services.closeWindow).not.toHaveBeenCalled()
    expect(app.view.dialog?.kind).toBe('composeClosed')
  })

  it('zählt auch einen erst getippten Empfänger', async () => {
    const { field, app } = await open()
    expect(app.hasChanges()).toBe(false)

    await userEvent.click(field('An'))
    await userEvent.keyboard('beat')

    expect(app.hasChanges()).toBe(true)
  })

  it('wartet, solange der Kopf vor dem Senden noch unterwegs ist', async () => {
    const { field, app, port, services } = await open()
    let finish = () => {}
    port.write.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    await userEvent.click(field('Betreff'))
    await userEvent.keyboard('!')

    const sent = app.apply()
    app.requestClose()
    await nextFrame()
    expect(services.closeWindow).not.toHaveBeenCalled()

    finish()
    await sent
    expect(services.apply).toHaveBeenCalledOnce()
  })
})

describe('Tab im Kopfbereich (S9.11)', () => {
  it('führt von «An» über den Betreff direkt in den Text, ohne Knöpfe und Leisten', async () => {
    const { root, field } = await open({ fields: { to: [], subject: '' } })
    expect(document.activeElement).toBe(field('An'))

    await userEvent.keyboard('beat@example.com{Tab}')
    expect(document.activeElement).toBe(field('Betreff'))

    await userEvent.keyboard('Offerte{Tab}')
    expect(document.activeElement).toBe(root)
    // Im Text bleibt Tab, was es war: ein breites Leerzeichen
    await userEvent.keyboard('a{Tab}b')
    expect(root.textContent).toContain('a\u2003b')
  })

  it('geht vom Absender ins Feld «An» und durch eingeblendete Felder Cc und Bcc', async () => {
    const { field } = await open({ fields: { to: [], cc: [BEAT], subject: '' } })
    field('Absender').focus()

    await userEvent.keyboard('{Tab}')
    expect(document.activeElement).toBe(field('An'))
    await userEvent.keyboard('{Tab}')
    expect(document.activeElement).toBe(field('Cc'))
    await userEvent.keyboard('{Tab}')
    expect(document.activeElement).toBe(field('Betreff'))
  })

  it('lässt rückwärts und mit der Maus alles erreichbar', async () => {
    const { container, field } = await open({ fields: { to: [], subject: '' } })
    field('Betreff').focus()

    await userEvent.keyboard('{Shift>}{Tab}{/Shift}')
    expect((document.activeElement as HTMLElement).title).toBe('Feld Bcc anzeigen')

    // Wer einen Knopf anklickt und Tab drückt, geht von dort normal weiter
    const options = container.querySelector('.mail-header button') as HTMLElement
    options.focus()
    await userEvent.keyboard('{Tab}')
    expect(document.activeElement).not.toBe(field('Betreff'))
  })
})

describe('Absenderwechsel', () => {
  it('tauscht die Signatur in einem Schritt und lässt den eigenen Text', async () => {
    const { root, app, field, switchSender } = await open({
      mail: { ownContent: `<p>Hallo</p>${OLD}`, originalMail: QUOTE },
    })
    await userEvent.keyboard('Neu ')
    const before = root.innerHTML

    // Im Verfassen-Fenster steht noch der alte Text; er darf nicht zurückkommen
    await switchSender(`<p>Hallo</p>${NEW}${QUOTE}`)

    expect(root.innerHTML).toBe(before.replace(OLD, NEW))
    expect(root.textContent).toContain('Neu ')
    expect(document.activeElement).toBe(field('Absender'))

    app.editor?.undo()
    expect(root.innerHTML).toBe(before)
    app.editor?.redo()
    expect(root.innerHTML).toBe(before.replace(OLD, NEW))
  })

  it('holt den Fokus auch dann nicht in den Text, wenn man dort noch nie war', async () => {
    const { root, field, switchSender } = await open({
      fields: { to: [] },
      mail: { ownContent: `<p>Hallo</p>${OLD}` },
    })

    await switchSender(`<p>Hallo</p>${NEW}`)

    expect(root.innerHTML).toBe(`<p>Hallo</p>${NEW}`)
    expect(document.activeElement).toBe(field('Absender'))
  })

  it('entfernt und ergänzt sie, wenn nur einer der Absender eine hat', async () => {
    const { root, switchSender, mailHeader, port } = await open({
      mail: { ownContent: `<p>Hallo</p>${OLD}` },
    })
    await switchSender('<p>Hallo</p>')
    expect(root.innerHTML).toBe('<p>Hallo</p>')

    port.switchSender.mockResolvedValueOnce({
      before: state(''),
      after: state(`<p>Hallo</p>${OLD}`),
    })
    mailHeader.change({ identityId: 'id1' })
    await mailHeader.flush()
    expect(root.innerHTML).toBe(`<p>Hallo</p>${OLD}`)
  })

  it('ändert den Text nicht, wenn die Signatur gleich bleibt', async () => {
    const { app, services, switchSender } = await open({
      mail: { ownContent: `<p>Hallo</p>${OLD}` },
    })
    services.composeChanged = vi.fn()

    await switchSender(`<p>Hallo</p>${OLD}`)

    expect(app.editor?.isModified).toBe(false)
    // Dort kann die Signatur jetzt trotzdem doppelt stehen
    expect(services.composeChanged).toHaveBeenCalledExactlyOnceWith(`<p>Hallo</p>${OLD}`)
    expect(app.hasChanges()).toBe(true)
  })

  it('übernimmt eine Signatur, die beim neuen Absender unter der Original-Mail steht', async () => {
    const { root, app, container, switchSender } = await open({
      mail: { ownContent: `<p>Hallo</p>${OLD}`, originalMail: QUOTE },
    })

    await switchSender(`<p>Hallo</p>${QUOTE}${NEW}`)

    expect(root.innerHTML).toBe('<p>Hallo</p>')
    expect(app.mailHtml()).toContain(QUOTE + NEW)
    const original = container.querySelector('.original-mail')?.shadowRoot
    expect(original?.textContent).toContain('Verein')
  })
})
