// Farben anpassen im Vorschaubereich (S8.2): Original und Anpassung nebeneinander, eine Linie teilt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { closeApp, nextFrame } from '../../../tests/support/app'
import { BLUE, openWithImage, pixelsOf, RED, runAndWait } from '../../../tests/support/images'

const pane = () => document.querySelector<HTMLElement>('.side-pane')
const find = <T extends HTMLElement = HTMLElement>(selector: string): T => {
  const element = pane()?.querySelector<T>(selector)
  if (!element) throw new Error(`Nicht gefunden: ${selector}`)
  return element
}
const slider = (name: string) => find<HTMLInputElement>(`input[aria-label="${name}"]`)
const line = () => find('.compare-line')

/** Bildpunkt im Vergleichsbild */
const at = (x: number, y: number) => [
  ...(find<HTMLCanvasElement & HTMLElement>('.compare canvas')
    .getContext('2d')
    ?.getImageData(x, y, 1, 1).data ?? []),
]

async function setSlider(name: string, value: number) {
  const input = slider(name)
  input.value = `${value}`
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await nextFrame()
}

async function openAdjust() {
  const opened = await openWithImage()
  opened.app.run('image.adjust')
  await vi.waitFor(() => expect(at(10, 10)).toEqual(RED))
  return opened
}

beforeEach(async () => {
  await page.viewport(1100, 700)
})
afterEach(closeApp)

describe('Vergleich', () => {
  it('zeigt links das Original und rechts die Anpassung; das Bild im Text bleibt', async () => {
    const { image, original, app } = await openAdjust()
    expect(pane()?.textContent).toContain('Links Original')

    await setSlider('Helligkeit', -50)

    expect(at(10, 10)).toEqual(RED)
    expect(at(30, 10)).toEqual([0, 0, 128, 255])
    // Durchsichtiges bleibt durchsichtig
    expect(at(0, 0)[3]).toBe(0)
    expect(image.getAttribute('src')).toBe(original)
    expect(image.style.filter).toBe('')
    expect(app.editor?.isModified).toBe(false)
  })

  it('schaltet auf eine waagrechte Linie um; es gibt immer nur eine', async () => {
    await openAdjust()
    await setSlider('Helligkeit', -50)

    await userEvent.click(find('[data-compare="horizontal"]'))
    await nextFrame()

    expect(pane()?.textContent).toContain('Oben Original')
    expect([at(10, 5), at(30, 5)]).toEqual([RED, BLUE])
    expect([at(10, 15), at(30, 15)]).toEqual([
      [128, 0, 0, 255],
      [0, 0, 128, 255],
    ])
    expect(pane()?.querySelectorAll('.compare-line')).toHaveLength(1)

    await userEvent.click(find('[data-compare="vertical"]'))
    await nextFrame()
    expect(at(10, 15)).toEqual(RED)
    expect(pane()?.querySelectorAll('.compare-line')).toHaveLength(1)
  })

  it('verschiebt die Linie mit Maus und Tastatur', async () => {
    await openAdjust()
    await setSlider('Helligkeit', -50)
    const dark = [128, 0, 0, 255]

    line().focus()
    await userEvent.keyboard('{Home}')
    await nextFrame()
    expect(at(1, 10)).toEqual(dark)
    await userEvent.keyboard('{End}')
    await nextFrame()
    expect(at(39, 10)).toEqual(BLUE)
    await userEvent.keyboard('{ArrowLeft}')
    expect(line().getAttribute('aria-valuenow')).toBe('99')

    const box = find('.compare canvas').getBoundingClientRect()
    const send = (type: string, target: EventTarget, share: number) =>
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          clientX: box.left + share * box.width,
          clientY: box.top + box.height / 2,
        }),
      )
    send('pointerdown', line(), 0.99)
    send('pointermove', window, 0.25)
    send('pointerup', window, 0.25)
    await nextFrame()
    expect(line().getAttribute('aria-valuenow')).toBe('25')
    expect([at(5, 10), at(15, 10)]).toEqual([RED, dark])

    // Losgelassen: Die Linie folgt nicht mehr
    send('pointermove', window, 0.75)
    await nextFrame()
    expect(line().getAttribute('aria-valuenow')).toBe('25')
  })
})

describe('Übernehmen und Verwerfen', () => {
  it('schreibt alle Regler zusammen als einen Schritt ins Bild', async () => {
    const { app, image, original } = await openAdjust()
    await setSlider('Helligkeit', -50)
    await userEvent.click(find('.adjust-grayscale input'))
    await nextFrame()
    const shown = at(30, 10)

    await userEvent.click(find('.adjust-apply'))
    await expect.poll(() => image.getAttribute('src')).not.toBe(original)
    await nextFrame()

    // Genau das, was der Vergleich zeigte
    expect((await pixelsOf(image.src)).at(30, 10)).toEqual(shown)
    expect(pane()).toBeNull()
    app.editor?.undo()
    expect(image.getAttribute('src')).toBe(original)
    expect(app.editor?.history.canUndo).toBe(false)
  })

  it('verwirft mit «Abbrechen» und mit Escape', async () => {
    const { app, image, original, root } = await openAdjust()
    // Der erste Regler hat den Fokus: gleich mit den Pfeiltasten bedienbar
    expect(document.activeElement).toBe(slider('Helligkeit'))
    await userEvent.keyboard('{ArrowRight}')
    expect(slider('Helligkeit').value).toBe('5')
    await userEvent.keyboard('{Escape}')
    await nextFrame()
    expect(pane()).toBeNull()
    expect(document.activeElement).toBe(root)

    app.run('image.adjust')
    await vi.waitFor(() => expect(slider('Helligkeit').value).toBe('0'))
    await setSlider('Kontrast', 30)
    await userEvent.click(find('.adjust-cancel'))
    await nextFrame()
    expect(pane()).toBeNull()
    expect(image.getAttribute('src')).toBe(original)
    expect(app.editor?.isModified).toBe(false)
  })

  it('setzt jeden Regler einzeln zurück und kennt frühere Anpassungen', async () => {
    const { app, image } = await openWithImage()
    await runAndWait(app, image, 'image.grayscale')
    app.run('image.adjust')
    // Links steht trotzdem das Bild ohne Farbanpassung
    await vi.waitFor(() => expect(at(10, 10)).toEqual(RED))
    expect(find<HTMLInputElement>('.adjust-grayscale input').checked).toBe(true)
    expect(find<HTMLButtonElement>('.adjust-apply').disabled).toBe(true)

    await setSlider('Helligkeit', 20)
    await setSlider('Sättigung', -40)
    await userEvent.click(find('[aria-label="Helligkeit zurücksetzen"]'))
    await nextFrame()
    expect([slider('Helligkeit').value, slider('Sättigung').value]).toEqual(['0', '-40'])
    expect(find<HTMLButtonElement>('.adjust-apply').disabled).toBe(false)
  })
})

describe('Bereich', () => {
  it('schliesst, wenn das Bild aus dem Text verschwindet', async () => {
    const { app, image } = await openAdjust()
    app.editor?.run('test', (edit) => edit.removeNode(image))
    await nextFrame()
    await nextFrame()
    expect(pane()).toBeNull()
    expect(app.view.side).toBeNull()
  })

  it('zeigt nach einer Drehung das gedrehte Bild und behält die Regler', async () => {
    const { app, image } = await openAdjust()
    await setSlider('Helligkeit', -50)
    await runAndWait(app, image, 'image.rotateRight')

    await vi.waitFor(() => {
      const { width, height } = find<HTMLCanvasElement & HTMLElement>('.compare canvas')
      expect([width, height]).toEqual([20, 40])
    })
    expect(slider('Helligkeit').value).toBe('-50')
  })
})
