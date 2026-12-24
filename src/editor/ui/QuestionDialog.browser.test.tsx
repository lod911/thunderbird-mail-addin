import { render } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { QuestionDialog } from './QuestionDialog'

let root: HTMLElement

function mount() {
  const onCancel = vi.fn()
  const onConfirm = vi.fn()
  root = document.createElement('div')
  document.body.append(root)
  render(
    <QuestionDialog
      title="Titel"
      text="Erklärung"
      cancelLabel="Abbrechen"
      onCancel={onCancel}
      answers={[{ label: 'Trotzdem', onSelect: onConfirm }]}
    />,
    root,
  )
  return { onCancel, onConfirm }
}

afterEach(() => {
  render(null, root)
  root.remove()
})

const dialog = () => root.querySelector('dialog')
const button = (label: string) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent === label)

describe('QuestionDialog', () => {
  it('öffnet sich modal mit Titel und Erklärung', () => {
    mount()

    expect(dialog()?.matches(':modal')).toBe(true)
    expect(dialog()?.textContent).toContain('Titel')
    expect(dialog()?.textContent).toContain('Erklärung')
  })

  it('fokussiert die ungefährliche Antwort, damit Enter nichts überschreibt', () => {
    mount()

    expect(document.activeElement).toBe(button('Abbrechen'))
  })

  it('meldet die gewählte Antwort', () => {
    const { onCancel, onConfirm } = mount()

    button('Trotzdem')?.click()

    expect(onConfirm).toHaveBeenCalledOnce()
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('behandelt Abbrechen und Escape gleich', () => {
    const { onCancel } = mount()

    button('Abbrechen')?.click()
    dialog()?.dispatchEvent(new Event('cancel', { cancelable: true }))

    expect(onCancel).toHaveBeenCalledTimes(2)
  })
})
