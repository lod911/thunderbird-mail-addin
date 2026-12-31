import { describe, expect, it } from 'vitest'
import { folderNameOf } from './folder-name'

describe('Name eines Ordners, den es nicht mehr gibt', () => {
  it.each([
    ['/Kunden/Offen', 'Offen'],
    ['/K&APw-ndigungen', 'Kündigungen'],
    ['/INBOX/R&AOQ-tsel &- mehr', 'Rätsel & mehr'],
    ['/&2D3eAA-', '😀'],
    ['/&U,BTFw-', '台北'],
  ])('liest die Schreibweise des Servers: %s', (path, name) => {
    expect(folderNameOf(path)).toBe(name)
  })

  it.each(['/R&D', '/Müller & Co', '/A &x- B', '/&AP-'])(
    'lässt stehen, was keine ist: %s',
    (path) => {
      expect(folderNameOf(path)).toBe(path.slice(1))
    },
  )
})
