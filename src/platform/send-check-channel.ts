import type { CheckFinding } from '../core/content/send-check'

// Gespräch zwischen Hintergrund und Rückfrage-Fenster der Senden-Prüfung

type Request =
  | { type: 'send-check:get'; composeTabId: number }
  | { type: 'send-check:answer'; composeTabId: number; send: boolean }
  | { type: 'send-check:wait' }

const WAIT_SIGNAL_MS = 10_000

export interface SendCheckHost {
  findings(composeTabId: number): CheckFinding[]
  answer(composeTabId: number, send: boolean): void
}

/** Hintergrund: beantwortet Anfragen des Rückfrage-Fensters. */
export function hostSendCheck(host: SendCheckHost): void {
  messenger.runtime.onMessage.addListener((message: unknown) => {
    const request = message as Request
    switch (request?.type) {
      case 'send-check:get':
        return Promise.resolve(host.findings(request.composeTabId))
      case 'send-check:answer':
        host.answer(request.composeTabId, request.send)
        return Promise.resolve(true)
      case 'send-check:wait':
        return Promise.resolve(true)
    }
    return undefined
  })
}

const send = (request: Request): Promise<unknown> => messenger.runtime.sendMessage(request)

export const requestFindings = (composeTabId: number): Promise<CheckFinding[]> =>
  send({ type: 'send-check:get', composeTabId }) as Promise<CheckFinding[]>

export const answerSendCheck = (composeTabId: number, shouldSend: boolean): Promise<unknown> =>
  send({ type: 'send-check:answer', composeTabId, send: shouldSend })

/**
 * Hält den Hintergrund wach, solange die Rückfrage offen ist. Sonst beendet Thunderbird ihn
 * nach 30 Sekunden, und das Verfassen-Fenster bliebe gesperrt.
 */
export function keepSendCheckAwake(): void {
  setInterval(() => void send({ type: 'send-check:wait' }), WAIT_SIGNAL_MS)
}
