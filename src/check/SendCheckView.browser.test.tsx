import { render } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SendCheckView } from './SendCheckView'

const host = document.createElement('div')
document.body.append(host)
afterEach(() => render(null, host))

function show() {
  const onAnswer = vi.fn()
  const findings = [{ severity: 'error' as const, text: 'Ein Bild fehlt.' }]
  render(<SendCheckView findings={findings} onAnswer={onAnswer} />, host)
  const button = (label: string) =>
    [...host.querySelectorAll('button')].find(({ textContent }) => textContent === label)
  return { onAnswer, button }
}

describe('SendCheckView', () => {
  it('nennt die Funde', () => {
    show()
    expect(host.querySelector('li.error')?.textContent).toBe('Ein Bild fehlt.')
  })

  it('gibt die gewählte Antwort weiter', () => {
    const { onAnswer, button } = show()
    button('Trotzdem senden')?.click()
    expect(onAnswer).toHaveBeenLastCalledWith(true)
    button('Zurück zur Mail')?.click()
    expect(onAnswer).toHaveBeenLastCalledWith(false)
  })

  it('führt mit Escape zurück zur Mail; der Fokus liegt nicht auf «senden»', async () => {
    const { onAnswer, button } = show()
    await vi.waitFor(() => expect(document.activeElement).toBe(button('Zurück zur Mail')))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(onAnswer).toHaveBeenCalledWith(false)
  })
})
