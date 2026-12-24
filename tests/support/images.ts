import { expect } from 'vitest'
import { nextFrame, openApp } from './app'

export const RED = [255, 0, 0, 255]
export const BLUE = [0, 0, 255, 255]

/** 40×20: links rot, rechts blau; der Bildpunkt oben links ist durchsichtig. */
export function testImage(type = 'image/png'): string {
  const canvas = document.createElement('canvas')
  canvas.width = 40
  canvas.height = 20
  const context = canvas.getContext('2d') as CanvasRenderingContext2D
  context.fillStyle = '#ff0000'
  context.fillRect(0, 0, 20, 20)
  context.fillStyle = '#0000ff'
  context.fillRect(20, 0, 20, 20)
  context.clearRect(0, 0, 1, 1)
  return canvas.toDataURL(type)
}

export async function pixelsOf(url: string) {
  const image = new Image()
  image.src = url
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext('2d') as CanvasRenderingContext2D
  context.drawImage(image, 0, 0)
  const at = (x: number, y: number) => [...context.getImageData(x, y, 1, 1).data]
  return { width: image.naturalWidth, height: image.naturalHeight, at }
}

/** Editor mit einem markierten Bild im Text. */
export async function openWithImage(src = testImage(), style = 'width: 80px') {
  const opened = await openApp(`<p>Text</p><p>[<img src="${src}" style="${style}">]</p>`)
  const image = opened.root.querySelector('img') as HTMLImageElement
  await image.decode()
  return { ...opened, image, original: src }
}

/** Führt einen Bildbefehl aus und wartet, bis das neue Bild im Text steht. */
export async function runAndWait(
  app: { run(id: string): boolean },
  image: HTMLImageElement,
  id: string,
) {
  const before = image.getAttribute('src')
  app.run(id)
  await expect.poll(() => image.getAttribute('src')).not.toBe(before)
  await image.decode()
  await nextFrame()
}
