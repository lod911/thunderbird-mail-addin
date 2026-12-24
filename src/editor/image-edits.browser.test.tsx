import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeApp, nextFrame } from '../../tests/support/app'
import {
  BLUE,
  openWithImage,
  pixelsOf,
  RED,
  runAndWait,
  testImage,
} from '../../tests/support/images'
import { applyCrop, cancelCrop } from './crop'
import { canEditImage } from './image-edits'

afterEach(closeApp)

describe('Bild bearbeiten', () => {
  it('dreht nach rechts: Breite und Höhe tauschen, die Anzeige behält den Massstab', async () => {
    const { app, image } = await openWithImage()
    await runAndWait(app, image, 'image.rotateRight')

    const result = await pixelsOf(image.src)
    expect([result.width, result.height]).toEqual([20, 40])
    // Links (rot) liegt jetzt oben
    expect(result.at(10, 5)).toEqual(RED)
    expect(result.at(10, 35)).toEqual(BLUE)
    expect(image.style.width).toBe('40px')
  })

  it('spiegelt waagrecht und behält dabei die Durchsichtigkeit', async () => {
    const { app, image } = await openWithImage()
    await runAndWait(app, image, 'image.flipHorizontal')

    const result = await pixelsOf(image.src)
    expect(result.at(5, 10)).toEqual(BLUE)
    expect(result.at(39, 0)[3]).toBe(0)
    expect(image.src).toMatch(/^data:image\/png/)
  })

  it('macht Graustufen und lässt JPEG ein JPEG', async () => {
    const { app, image } = await openWithImage(testImage('image/jpeg'))
    await runAndWait(app, image, 'image.grayscale')

    const [r, g, b] = (await pixelsOf(image.src)).at(10, 10)
    expect(r).toBe(g)
    expect(g).toBe(b)
    expect(image.src).toMatch(/^data:image\/jpeg/)
    expect(app.commands.get('image.grayscale').isActive?.(app)).toBe(true)
  })

  it('macht jede Bearbeitung in einem Schritt rückgängig und rechnet immer vom Original', async () => {
    const { app, image, original } = await openWithImage()
    await runAndWait(app, image, 'image.rotateRight')
    await runAndWait(app, image, 'image.grayscale')
    const afterTwo = image.getAttribute('src')

    app.editor?.undo()
    await nextFrame()
    expect((await pixelsOf(image.src)).at(10, 5)).toEqual(RED)
    app.editor?.undo()
    expect(image.getAttribute('src')).toBe(original)
    expect(image.style.width).toBe('80px')
    app.editor?.redo()
    app.editor?.redo()
    expect(image.getAttribute('src')).toBe(afterTwo)

    // Viermal gedreht und ohne Graustufen ist wieder genau das Original
    await runAndWait(app, image, 'image.grayscale')
    for (let turn = 0; turn < 3; turn++) await runAndWait(app, image, 'image.rotateRight')
    expect(image.getAttribute('src')).toBe(original)
  })

  it('stellt das Original wieder her, samt Grösse im selben Massstab', async () => {
    const { app, image, original } = await openWithImage()
    expect(app.commands.get('image.restore').isEnabled?.(app)).toBe(false)
    await runAndWait(app, image, 'image.rotateLeft')
    await runAndWait(app, image, 'image.flipVertical')

    await runAndWait(app, image, 'image.restore')

    expect(image.getAttribute('src')).toBe(original)
    expect(image.style.width).toBe('80px')
  })

  it('lässt Umfluss, Rahmen und Beschreibung stehen', async () => {
    const { app, image } = await openWithImage(
      testImage(),
      'width: 80px; float: left; border: 1px solid #afb8c1; border-radius: 8px',
    )
    image.alt = 'Logo'
    await runAndWait(app, image, 'image.rotateRight')

    expect(image.style.cssFloat).toBe('left')
    expect(image.style.borderStyle).toBe('solid')
    expect(image.style.borderRadius).toBe('8px')
    expect(image.alt).toBe('Logo')
  })
})

describe('Zuschneiden', () => {
  it('schneidet wirklich ab: Das Bild enthält nur noch den Ausschnitt', async () => {
    const { app, image, find } = await openWithImage()
    app.run('image.crop')
    await nextFrame()
    expect(find('.toolbar.context .context-name').textContent).toBe('Zuschneiden')
    expect(document.activeElement?.classList.contains('crop-frame')).toBe(true)

    app.update({
      crop: {
        ...(app.view.crop as NonNullable<typeof app.view.crop>),
        frame: { x: 0.5, y: 0, w: 0.5, h: 1 },
      },
    })
    const before = image.getAttribute('src')
    await applyCrop(app)
    await expect.poll(() => image.getAttribute('src')).not.toBe(before)

    const result = await pixelsOf(image.src)
    expect([result.width, result.height]).toEqual([20, 20])
    expect(result.at(0, 0)).toEqual(BLUE)
    expect(result.at(19, 19)).toEqual(BLUE)
    expect(image.style.width).toBe('40px')
    expect(app.view.crop).toBeNull()

    app.editor?.undo()
    expect((await pixelsOf(image.src)).width).toBe(40)
  })

  it('geht mit der Tastatur: Griff mit Pfeiltasten ziehen, Enter übernimmt', async () => {
    const { app, image, find } = await openWithImage()
    app.run('image.crop')
    await nextFrame()

    find<HTMLButtonElement>('.crop-handle.w').focus()
    // Umschalt: 10 Bildpunkte der Anzeige je Druck; Anzeige 80 px breit, Bild 40 px
    await userEvent.keyboard('{Shift>}{ArrowRight}{ArrowRight}{/Shift}')
    await nextFrame()
    expect(app.view.crop?.frame.x).toBeCloseTo(0.25)

    const before = image.getAttribute('src')
    await userEvent.keyboard('{Enter}')
    await expect.poll(() => image.getAttribute('src')).not.toBe(before)
    expect((await pixelsOf(image.src)).width).toBe(30)
  })

  it('Escape bricht ab und lässt das Bild, wie es war', async () => {
    const { app, image, original, find } = await openWithImage()
    app.run('image.crop')
    await nextFrame()
    find<HTMLButtonElement>('.crop-handle.e').focus()
    await userEvent.keyboard('{ArrowLeft}{Escape}')
    await nextFrame()

    expect(app.view.crop).toBeNull()
    expect(image.getAttribute('src')).toBe(original)
    expect(document.querySelector('.crop-area')).toBeNull()
  })

  it('endet von selbst, wenn das Bild verschwindet', async () => {
    const { app, image, root } = await openWithImage()
    app.run('image.crop')
    await nextFrame()

    image.remove()
    root.append(document.createElement('p'))
    app.editor?.notify()
    await nextFrame()

    expect(document.querySelector('.crop-area')).toBeNull()
    expect(document.querySelector('.toolbar.context .context-name')?.textContent).not.toBe(
      'Zuschneiden',
    )
  })

  it('hält ein festes Seitenverhältnis ein', async () => {
    const { app, find } = await openWithImage()
    app.run('image.crop')
    await nextFrame()

    find<HTMLButtonElement>('[data-aspect="1:1"]').click()
    await nextFrame()
    const frame = app.view.crop?.frame
    // Quadrat im 2:1-Bild: halbe Breite, ganze Höhe, in der Mitte
    expect(frame).toEqual({ x: 0.25, y: 0, w: 0.5, h: 1 })
    cancelCrop(app)
  })
})

describe('Nicht bearbeitbar', () => {
  it('bietet die Befehle bei SVG, Bewegtbild und fremden Adressen nicht an', async () => {
    const svg = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>')}`
    const frame = [0x21, 0xf9, 4, 0, 0, 0, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x4c, 1, 0]
    const gifBytes = [...'GIF89a'].map((c) => c.charCodeAt(0))
    const animated = `data:image/gif;base64,${btoa(String.fromCharCode(...gifBytes, 1, 0, 1, 0, 0, 0, 0, ...frame, ...frame, 0x3b))}`
    for (const src of [svg, animated, 'https://example.com/bild.png']) {
      const image = document.createElement('img')
      image.src = src
      expect(canEditImage(image)).toBe(false)
    }
    const { app, find } = await openWithImage(svg)
    expect(app.commands.get('image.crop').isEnabled?.(app)).toBe(false)
    expect(find('.toolbar.context').querySelector('[data-command="image.crop"]')).toBeNull()
  })
})
