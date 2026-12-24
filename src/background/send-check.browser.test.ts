import { describe, expect, it, vi } from 'vitest'
import { findingsInMail, SendQuestions } from './send-check'

describe('findingsInMail', () => {
  it('beachtet die zitierte Original-Mail nicht', () => {
    const image = '<p><img src="blob:abc"></p>'
    const quote = `<div class="moz-cite-prefix">Anna schrieb:</div><blockquote type="cite">${image}</blockquote>`
    expect(findingsInMail(`<html><body><p>Danke</p>${quote}</body></html>`, 'all')).toEqual([])
    expect(findingsInMail(`<html><body>${image}${quote}</body></html>`, 'all')).toHaveLength(1)
  })
})

describe('SendQuestions', () => {
  const findings = [{ severity: 'error' as const, text: 'Bild fehlt' }]

  it('wartet auf die Antwort aus dem Fenster', async () => {
    const questions = new SendQuestions(async () => 50)
    const answer = questions.ask(7, findings)

    expect(questions.findings(7)).toBe(findings)
    questions.answer(7, true)

    expect(await answer).toBe(true)
    expect(questions.findings(7)).toEqual([])
  })

  it('sendet nicht, wenn das Fenster ohne Antwort geschlossen wird', async () => {
    const openWindow = vi.fn(async () => 50)
    const questions = new SendQuestions(openWindow)
    const answer = questions.ask(7, findings)
    await vi.waitFor(() => expect(openWindow).toHaveBeenCalledWith(7))
    await Promise.resolve()

    questions.windowClosed(49)
    expect(questions.findings(7)).toBe(findings)
    questions.windowClosed(50)

    expect(await answer).toBe(false)
  })

  it('meldet, wenn sich das Fenster nicht öffnen lässt', async () => {
    const questions = new SendQuestions(async () => {
      throw new Error('kein Fenster')
    })
    await expect(questions.ask(7, findings)).rejects.toThrow('kein Fenster')
    expect(questions.findings(7)).toEqual([])
  })
})
