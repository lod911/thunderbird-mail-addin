import { describe, expect, it, vi } from 'vitest'
import replyAboveQuote from '../../tests/fixtures/compose-body/reply-above-quote.html?raw'
import { joinMailBody } from '../core/content/join-mail-body'
import { type ApplyDependencies, applyOwnContent } from './apply-own-content'

const OWN = '<p>Neu</p>'

function fakeThunderbird({
  current = replyAboveQuote,
  transform = (html: string) => html,
}: {
  current?: string
  transform?: (html: string) => string
} = {}) {
  let stored = current
  const deps: ApplyDependencies = {
    applyComposeBody: vi.fn(async (_tabId: number, html: string) => {
      stored = transform(html)
    }),
    loadComposeBody: vi.fn(async (_tabId: number) => ({ html: stored, isPlainText: false })),
    closeCurrentWindow: vi.fn(async () => undefined),
  }
  return deps
}

const request = {
  composeTabId: 7,
  loadedHtml: replyAboveQuote,
  knownHtml: replyAboveQuote,
  ownContent: OWN,
  overwrite: false,
}

describe('applyOwnContent', () => {
  it('schreibt den Mailtext mit dem neuen eigenen Text zurück und schliesst den Editor', async () => {
    const deps = fakeThunderbird()

    const result = await applyOwnContent(request, deps)

    const expected = joinMailBody(replyAboveQuote, OWN)
    expect(deps.applyComposeBody).toHaveBeenCalledWith(7, expected)
    expect(deps.loadComposeBody).toHaveBeenCalledWith(7)
    expect(result).toMatchObject({ status: 'applied', comparison: { identical: true } })
    expect(deps.closeCurrentWindow).toHaveBeenCalledOnce()
  })

  it('wertet reine Schreibweise von Thunderbird (Zeilenumbruch nach dem Doctype) nicht als Abweichung', async () => {
    const deps = fakeThunderbird({
      transform: (html) => html.replace('<!DOCTYPE html>', '<!DOCTYPE html>\n'),
    })

    const result = await applyOwnContent(request, deps)

    expect(result).toMatchObject({ status: 'applied', comparison: { identical: true } })
    expect(deps.closeCurrentWindow).toHaveBeenCalledOnce()
  })

  it('lässt den Editor offen und meldet die Abweichung, wenn Thunderbird den Text verändert', async () => {
    const deps = fakeThunderbird({ transform: (html) => html.replace(OWN, '<p>Neu<br></p>') })

    const result = await applyOwnContent(request, deps)

    expect(result).toMatchObject({ status: 'applied', comparison: { identical: false } })
    expect(deps.closeCurrentWindow).not.toHaveBeenCalled()
  })

  it('schliesst den Editor nicht, wenn das Zurückschreiben scheitert', async () => {
    const deps = fakeThunderbird()
    deps.applyComposeBody = vi.fn(async () => {
      throw new Error('Verfassen-Fenster geschlossen')
    })

    await expect(applyOwnContent(request, deps)).rejects.toThrow('Verfassen-Fenster geschlossen')
    expect(deps.closeCurrentWindow).not.toHaveBeenCalled()
  })

  describe('wenn der Mailtext im Verfassen-Fenster inzwischen geändert wurde', () => {
    const changed = replyAboveQuote.replace('<body>', '<body><p>Im Verfassen-Fenster ergänzt</p>')

    it('schreibt nichts und meldet den Konflikt', async () => {
      const deps = fakeThunderbird({ current: changed })

      const result = await applyOwnContent(request, deps)

      expect(changed).not.toBe(replyAboveQuote)
      expect(result).toEqual({ status: 'conflict' })
      expect(deps.applyComposeBody).not.toHaveBeenCalled()
      expect(deps.closeCurrentWindow).not.toHaveBeenCalled()
    })

    it('überschreibt auf ausdrücklichen Wunsch', async () => {
      const deps = fakeThunderbird({ current: changed })

      const result = await applyOwnContent({ ...request, overwrite: true }, deps)

      expect(result).toMatchObject({ status: 'applied', comparison: { identical: true } })
      expect(deps.applyComposeBody).toHaveBeenCalledWith(7, joinMailBody(replyAboveQuote, OWN))
    })
  })

  it('wertet reine Schreibweise nicht als Änderung im Verfassen-Fenster', async () => {
    const deps = fakeThunderbird({
      current: replyAboveQuote.replace('<!DOCTYPE html>', '<!DOCTYPE html>\n\n'),
    })

    const result = await applyOwnContent(request, deps)

    expect(result.status).toBe('applied')
  })

  it('erkennt den selbst geschriebenen Stand beim zweiten Versuch nicht als fremde Änderung', async () => {
    const deps = fakeThunderbird({ transform: (html) => html.replace(OWN, '<p>Neu<br></p>') })
    const first = await applyOwnContent(request, deps)
    if (first.status !== 'applied') throw new Error('Erster Versuch nicht geschrieben')

    const second = await applyOwnContent({ ...request, knownHtml: first.currentHtml }, deps)

    expect(second.status).toBe('applied')
  })
})
