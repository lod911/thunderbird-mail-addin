import { type CheckFinding, findingsToAsk } from '../core/content/send-check'
import { splitMailBody } from '../core/content/split-mail-body'
import type { SendCheckMode } from '../core/settings/settings'
import type { SendCheckHost } from '../platform/send-check-channel'

/** Funde im eigenen Text eines ganzen Mailtexts, die das Senden anhalten. */
export const findingsInMail = (html: string, mode: SendCheckMode): CheckFinding[] =>
  findingsToAsk(splitMailBody(html).ownContent, mode)

interface Question {
  findings: CheckFinding[]
  windowId: number | null
  resolve(send: boolean): void
}

/** Offene Rückfragen «Trotzdem senden?», je Verfassen-Fenster höchstens eine. */
export class SendQuestions implements SendCheckHost {
  readonly #questions = new Map<number, Question>()
  readonly #openWindow: (composeTabId: number) => Promise<number>

  constructor(openWindow: (composeTabId: number) => Promise<number>) {
    this.#openWindow = openWindow
  }

  /** Fragt nach und wartet auf die Antwort; true = trotzdem senden. */
  async ask(composeTabId: number, findings: CheckFinding[]): Promise<boolean> {
    const answer = new Promise<boolean>((resolve) => {
      this.#questions.set(composeTabId, { findings, windowId: null, resolve })
    })
    try {
      const windowId = await this.#openWindow(composeTabId)
      const question = this.#questions.get(composeTabId)
      if (question) question.windowId = windowId
    } catch (error) {
      this.#questions.delete(composeTabId)
      throw error
    }
    return answer
  }

  findings(composeTabId: number): CheckFinding[] {
    return this.#questions.get(composeTabId)?.findings ?? []
  }

  answer(composeTabId: number, send: boolean): void {
    this.#questions.get(composeTabId)?.resolve(send)
    this.#questions.delete(composeTabId)
  }

  /** Fenster ohne Antwort geschlossen: im Zweifel nicht senden. */
  windowClosed(windowId: number): void {
    for (const [composeTabId, question] of this.#questions) {
      if (question.windowId === windowId) this.answer(composeTabId, false)
    }
  }
}
