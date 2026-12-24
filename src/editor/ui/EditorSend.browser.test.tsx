// Senden, Entwurf und Schliessen, wenn der Editor selbst sendet (Arbeitsweise «Nur Editor»)
import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeApp, nextFrame, openApp } from '../../../tests/support/app'
import type { SendTime } from '../../platform/compose'
import type { App, ApplyOutcome } from '../app'

afterEach(closeApp)

async function open(html = '<p>a|</p>') {
  const opened = await openApp(html, { purpose: 'send' })
  const compose = {
    sendAsIs: vi.fn(async (_time?: SendTime): Promise<ApplyOutcome> => 'applied'),
    saveDraft: vi.fn(async (_html: string) => true),
    discard: vi.fn(async () => true),
    continueInCompose: vi.fn(async () => undefined),
    syncCompose: vi.fn(async () => true),
  }
  Object.assign(opened.services, compose)
  const { container } = opened
  return {
    ...opened,
    compose,
    apply: vi.mocked(opened.services.apply),
    question: () => container.querySelector('.question')?.textContent ?? null,
    answer: async (label: string) => {
      const buttons = [...container.querySelectorAll<HTMLElement>('.question .answers button')]
      const button = buttons.find(({ textContent }) => textContent === label)
      if (!button) throw new Error(`Keine Antwort «${label}»`)
      await userEvent.click(button)
      await nextFrame()
    },
  }
}

const ctrl = (key: string) => `{Control>}${key}{/Control}`
/** Schwerer Fund: Das Bild gibt es nur auf diesem Rechner. */
const LOST_IMAGE = '<p>a|<img src="blob:abc"></p>'

describe('Senden', () => {
  it('zeigt «Abbrechen», «Entwurf» und «Senden», aber kein «Übernehmen»', async () => {
    const { container, apply } = await open()
    const labels = [...container.querySelectorAll('.status-bar > button, .send-group .send')]
    expect(labels.map(({ textContent }) => textContent).slice(-3)).toEqual([
      'Abbrechen',
      'Entwurf',
      'Senden',
    ])
    expect(container.querySelector('.apply')).toBeNull()

    await userEvent.click(container.querySelector('.send') as Element)
    expect(apply).toHaveBeenCalledExactlyOnceWith(expect.any(String), { overwrite: false })
  })

  it('sendet mit Ctrl+Enter, später mit Ctrl+Umschalt+Enter', async () => {
    const { apply } = await open()

    await userEvent.keyboard(ctrl('{Enter}'))
    await nextFrame()
    expect(apply).toHaveBeenCalledOnce()

    await userEvent.keyboard(ctrl('{Shift>}{Enter}{/Shift}'))
    expect(apply).toHaveBeenLastCalledWith(expect.any(String), { overwrite: false, time: 'later' })
  })

  it('fügt mit Ctrl+Enter in Tabellen weiterhin eine Zeile ein', async () => {
    const { apply, root } = await open('<table><tbody><tr><td>x|</td></tr></tbody></table>')

    await userEvent.keyboard(ctrl('{Enter}'))

    expect(root.querySelectorAll('tr')).toHaveLength(2)
    expect(apply).not.toHaveBeenCalled()
  })

  it('bietet «Später senden» am Senden-Knopf an', async () => {
    const { find, apply } = await open()

    await userEvent.click(find('.send-group .popover-host > .tool'))
    await nextFrame()
    const item = find('[data-command="file.sendLater"]')
    expect(item.getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth)
    await userEvent.click(item)

    expect(apply).toHaveBeenCalledExactlyOnceWith(expect.any(String), {
      overwrite: false,
      time: 'later',
    })
  })

  it('sperrt alles, solange gesendet wird, und sendet nur einmal', async () => {
    const { find, root, apply } = await open()
    let finish: (outcome: ApplyOutcome) => void = () => undefined
    apply.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))

    find('.send').click()
    find('.send').click()
    await nextFrame()
    expect(find('.send').textContent).toBe('Wird gesendet …')
    await userEvent.keyboard('b')
    expect(root.textContent).toBe('a')

    finish('failed')
    await nextFrame()
    expect(apply).toHaveBeenCalledOnce()
    expect(find('.message.error').textContent).toContain('nicht gesendet')
    await userEvent.keyboard('b')
    expect(root.textContent).toBe('ab')
  })
})

describe('Senden-Prüfung im Editor', () => {
  it('zeigt Funde und sendet erst nach «Trotzdem senden»', async () => {
    const { find, apply, question, answer } = await open(LOST_IMAGE)
    await userEvent.keyboard('b')
    await userEvent.keyboard(ctrl('{Shift>}{Enter}{/Shift}'))
    await nextFrame()
    expect(question()).toContain('kommt vielleicht nicht gut an')
    expect(find('.check-findings .error')).toBeDefined()
    expect(document.activeElement?.textContent).toBe('Zurück zur Mail')

    await answer('Zurück zur Mail')
    expect(apply).not.toHaveBeenCalled()
    expect(question()).toBeNull()

    await userEvent.keyboard(ctrl('{Shift>}{Enter}{/Shift}'))
    await nextFrame()
    await answer('Trotzdem senden')
    expect(apply).toHaveBeenCalledExactlyOnceWith(expect.any(String), {
      overwrite: false,
      time: 'later',
    })
  })

  it('fragt beim nächsten Senden wieder', async () => {
    const { apply, question, answer } = await open(LOST_IMAGE)
    apply.mockResolvedValueOnce('failed')
    await userEvent.keyboard('b')
    await userEvent.keyboard(ctrl('{Enter}'))
    await nextFrame()
    await answer('Trotzdem senden')

    await userEvent.keyboard(ctrl('{Enter}'))
    await nextFrame()

    expect(question()).toContain('kommt vielleicht nicht gut an')
    expect(apply).toHaveBeenCalledOnce()
  })
})

describe('Thunderbird hat den Text verändert', () => {
  const difference = {
    expected: '<p>Der Preis ist 100 Franken</p>',
    actual: '<p>Der Preis ist 200 Franken</p>',
  }

  it('zeigt den Unterschied und sendet auf Wunsch genau diesen Stand', async () => {
    const { find, container, compose, apply, question, answer } = await open()
    apply.mockResolvedValueOnce(difference)
    await userEvent.keyboard(ctrl('{Shift>}{Enter}{/Shift}'))
    await nextFrame()

    expect(question()).toContain('noch nicht gesendet')
    const marks = [...container.querySelectorAll('.diff mark')]
    expect(marks.map(({ textContent }) => textContent)).toEqual(['100', '200'])
    // Nicht nur über die Farbe unterscheidbar
    const sign = (selector: string) => getComputedStyle(find(selector), '::before').content
    expect(sign('.diff .removed')).toContain('−')
    expect(sign('.diff .added')).toContain('+')
    expect(document.activeElement?.textContent).toBe('Abbrechen')

    await answer('Trotzdem senden')
    expect(compose.sendAsIs).toHaveBeenCalledExactlyOnceWith('later')
    expect(apply).toHaveBeenCalledOnce()
  })

  it('sendet nach «Abbrechen» nichts und lässt weiterschreiben', async () => {
    const { root, compose, apply, question, answer } = await open()
    apply.mockResolvedValueOnce(difference)
    await userEvent.keyboard(ctrl('{Enter}'))
    await nextFrame()
    await answer('Abbrechen')

    expect(question()).toBeNull()
    expect(compose.sendAsIs).not.toHaveBeenCalled()
    await userEvent.keyboard('b')
    expect(root.textContent).toBe('ab')
  })
})

describe('Entwurf', () => {
  it('speichert mit Ctrl+S, sendet dabei nie und nennt die Uhrzeit', async () => {
    const { find, compose, apply } = await open()
    await userEvent.keyboard(`b${ctrl('s')}`)
    await nextFrame()

    expect(compose.saveDraft).toHaveBeenCalledExactlyOnceWith('<p>ab</p>')
    expect(apply).not.toHaveBeenCalled()
    expect(find('.draft-saved').textContent).toMatch(/^Entwurf gespeichert um \d\d:\d\d$/)
  })

  it('gilt danach als unverändert, bis wieder etwas dazukommt', async () => {
    const { app, find } = await open()
    await userEvent.keyboard('b')
    expect(app.hasChanges()).toBe(true)

    await userEvent.click(find('.draft'))
    expect(app.hasChanges()).toBe(false)

    find('.editing-area').focus()
    await userEvent.keyboard('c')
    expect(app.hasChanges()).toBe(true)
  })

  it('sagt, wenn das Speichern misslingt', async () => {
    const { app, find, compose } = await open()
    compose.saveDraft.mockResolvedValueOnce(false)
    await userEvent.keyboard(`b${ctrl('s')}`)
    await nextFrame()

    expect(find('.message.error').textContent).toContain('nicht gespeichert')
    expect(app.hasChanges()).toBe(true)
  })
})

describe('Schliessen', () => {
  const cancel = async (app: App) => {
    app.requestClose()
    await nextFrame()
  }

  it('schliesst eine unveränderte Mail ohne Frage', async () => {
    const { app, compose, question } = await open()
    await cancel(app)

    expect(question()).toBeNull()
    expect(compose.discard).toHaveBeenCalledOnce()
  })

  it('fragt nach Änderungen und lässt weiterschreiben', async () => {
    const { app, compose, question, answer } = await open()
    await userEvent.keyboard('b')
    await cancel(app)
    expect(question()).toContain('Entwurf speichern?')
    expect(document.activeElement?.textContent).toBe('Weiterschreiben')

    await answer('Weiterschreiben')
    expect(question()).toBeNull()
    expect(compose.discard).not.toHaveBeenCalled()
  })

  it('verwirft die Mail auf Wunsch', async () => {
    const { app, compose, answer } = await open()
    await userEvent.keyboard('b')
    await cancel(app)
    await answer('Verwerfen')

    expect(compose.saveDraft).not.toHaveBeenCalled()
    expect(compose.discard).toHaveBeenCalledOnce()
  })

  it('speichert zuerst und schliesst nur, wenn das geklappt hat', async () => {
    const { app, compose, answer } = await open()
    await userEvent.keyboard('b')
    compose.saveDraft.mockResolvedValueOnce(false)
    await cancel(app)
    await answer('Entwurf speichern')
    expect(compose.discard).not.toHaveBeenCalled()

    await cancel(app)
    await answer('Entwurf speichern')
    expect(compose.saveDraft).toHaveBeenCalledTimes(2)
    expect(compose.discard).toHaveBeenCalledOnce()
  })

  it('holt das Beenden von Thunderbird nur nach, wenn der User schliesst', async () => {
    const { app, compose, answer } = await open()
    await userEvent.keyboard('b')
    app.requestClose({ isQuitting: true })
    await nextFrame()
    await answer('Weiterschreiben')

    await cancel(app)
    await answer('Verwerfen')
    expect(compose.discard).toHaveBeenLastCalledWith(false)

    app.requestClose({ isQuitting: true })
    await nextFrame()
    await answer('Entwurf speichern')
    expect(compose.discard).toHaveBeenLastCalledWith(true)
  })

  it('zeigt das Verfassen-Fenster, wenn das Senden hängt', async () => {
    const { app, compose, find, apply } = await open()
    apply.mockReturnValueOnce(new Promise(() => undefined))
    expect(find('.cancel').textContent).toBe('Abbrechen')
    find('.send').click()
    await nextFrame()

    expect(find('.cancel').textContent).toBe('In Thunderbird zeigen')
    await userEvent.click(find('.cancel'))

    expect(compose.continueInCompose).toHaveBeenCalledOnce()
    expect(compose.syncCompose).not.toHaveBeenCalled()
    expect(app.view.dialog).toBeNull()
  })

  it('warnt vor dem Wechsel ins Verfassen-Fenster, wenn der Text dort nicht ankommt', async () => {
    const { app, compose, question, answer } = await open()
    compose.syncCompose.mockResolvedValueOnce(false)
    await app.continueInCompose()
    await nextFrame()
    expect(question()).toContain('geht er verloren')
    expect(compose.continueInCompose).not.toHaveBeenCalled()

    await answer('Trotzdem schliessen')
    expect(compose.continueInCompose).toHaveBeenCalledOnce()
  })
})
