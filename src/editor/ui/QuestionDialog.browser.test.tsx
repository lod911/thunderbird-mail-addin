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

  it('lässt sich am Titel verschieben; Knöpfe ziehen nicht', () => {
    mount()
    const title = root.querySelector('h1') as HTMLElement
    const before = (dialog() as HTMLElement).getBoundingClientRect()
    const drag = (from: Element, dx: number, dy: number) => {
      const box = from.getBoundingClientRect()
      const init = { bubbles: true, cancelable: true, button: 0, pointerId: 1 }
      const [x, y] = [box.left + 6, box.top + 6]
      from.dispatchEvent(new PointerEvent('pointerdown', { ...init, clientX: x, clientY: y }))
      window.dispatchEvent(
        new PointerEvent('pointermove', { ...init, clientX: x + dx, clientY: y + dy }),
      )
      window.dispatchEvent(
        new PointerEvent('pointerup', { ...init, clientX: x + dx, clientY: y + dy }),
      )
    }
    const place = () => {
      const { left, top } = (dialog() as HTMLElement).getBoundingClientRect()
      return [Math.round(left), Math.round(top)]
    }

    drag(title, 60, -40)
    expect(place()).toEqual([Math.round(before.left) + 60, Math.round(before.top) - 40])

    drag(button('Abbrechen') as HTMLElement, 30, 30)
    expect(place()).toEqual([Math.round(before.left) + 60, Math.round(before.top) - 40])

    // Weit hinausgezogen, bleibt der Kopf im Fenster
    drag(title, -9000, -9000)
    const box = (dialog() as HTMLElement).getBoundingClientRect()
    expect(box.top).toBeGreaterThanOrEqual(0)
    expect(box.right).toBeGreaterThanOrEqual(80)
  })

  it('behandelt Abbrechen und Escape gleich', () => {
    const { onCancel } = mount()

    button('Abbrechen')?.click()
    dialog()?.dispatchEvent(new Event('cancel', { cancelable: true }))

    expect(onCancel).toHaveBeenCalledTimes(2)
  })
})
