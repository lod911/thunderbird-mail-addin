import { zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { listZip } from './zip'

const zip = (files: Record<string, Uint8Array>) => new Blob([new Uint8Array(zipSync(files))])
const content = (length: number) => new Uint8Array(length).fill(65)

describe('listZip', () => {
  it('nennt Dateien und Ordner mit ihrer Grösse', async () => {
    const listing = await listZip(
      zip({ 'Bericht.docx': content(3000), 'Bilder/': content(0), 'Bilder/März.png': content(12) }),
    )
    expect(listing?.count).toBe(3)
    expect(listing?.entries).toEqual([
      { name: 'Bericht.docx', size: 3000, isFolder: false, isEncrypted: false },
      { name: 'Bilder/', size: 0, isFolder: true, isEncrypted: false },
      { name: 'Bilder/März.png', size: 12, isFolder: false, isEncrypted: false },
    ])
  })

  it('liest Namen alter ZIP-Programme und erkennt den Passwortschutz', async () => {
    const bytes = new Uint8Array(await zip({ 'Mxrz.txt': content(1) }).arrayBuffer())
    const view = new DataView(bytes.buffer)
    const central = bytes.length - 22 - (46 + 8)
    expect(view.getUint32(central, true)).toBe(0x02014b50)
    view.setUint16(central + 8, 1, true)
    bytes[central + 46 + 1] = 0x84
    expect((await listZip(new Blob([bytes])))?.entries[0]).toMatchObject({
      name: 'März.txt',
      isEncrypted: true,
    })
  })

  it('findet das Verzeichnis auch hinter einem Kommentar', async () => {
    const bytes = new Uint8Array(await zip({ 'a.txt': content(1) }).arrayBuffer())
    new DataView(bytes.buffer).setUint16(bytes.length - 2, 5, true)
    const listing = await listZip(new Blob([bytes, 'Hallo']))
    expect(listing?.entries.map(({ name }) => name)).toEqual(['a.txt'])
  })

  it('lehnt ab, was kein ZIP oder abgeschnitten ist', async () => {
    expect(await listZip(new Blob(['kein ZIP']))).toBeNull()
    expect(await listZip(new Blob([]))).toBeNull()
    const bytes = await zip({ 'a.txt': content(500), 'b.txt': content(500) }).arrayBuffer()
    // Nur das Ende: Das Verzeichnis läge vor dem Anfang
    expect(await listZip(new Blob([bytes.slice(-22)]))).toBeNull()
  })
})
