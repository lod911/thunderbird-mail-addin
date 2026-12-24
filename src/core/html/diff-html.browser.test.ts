import { describe, expect, it } from 'vitest'
import { type DiffBlock, type DiffPart, diffHtml } from './diff-html'

const page = (body: string) => `<html><head></head><body>${body}</body></html>`
const text = (parts: DiffPart[]) => parts.map((part) => part.text).join('')
const marked = (parts: DiffPart[]) =>
  parts.filter(({ isChanged }) => isChanged).map((part) => part.text)
const changed = (blocks: DiffBlock[]) => blocks.filter((block) => block.kind === 'changed')

describe('diffHtml', () => {
  it('nennt nur die geänderten Zeilen und darin die geänderten Wörter', () => {
    const blocks = diffHtml(
      page('<p>Anfang</p><p>Der Preis ist 100 Franken</p><p>Ende</p>'),
      page('<p>Anfang</p><p>Der Preis ist 200 Franken</p><p>Ende</p>'),
    )

    expect(blocks.map(({ kind }) => kind)).toEqual(['same', 'changed', 'same'])
    const [block] = changed(blocks)
    expect(block?.removed.map(text)).toEqual(['<p>Der Preis ist 100 Franken</p>'])
    expect(block?.added.map(text)).toEqual(['<p>Der Preis ist 200 Franken</p>'])
    expect(block?.removed.flatMap(marked)).toEqual(['100'])
    expect(block?.added.flatMap(marked)).toEqual(['200'])
  })

  it('zeigt Hinzugefügtes und Entferntes', () => {
    const [added] = changed(diffHtml(page('<p>a</p>'), page('<p>a</p><p>b</p>')))
    expect(added?.removed).toEqual([])
    expect(added?.added.map(text)).toEqual(['<p>b</p>'])

    const [removed] = changed(diffHtml(page('<p>a</p><p>b</p>'), page('<p>a</p>')))
    expect(removed?.removed.map(text)).toEqual(['<p>b</p>'])
    expect(removed?.added).toEqual([])
  })

  it('zeigt auch Unterschiede im Leerraum und am <body>', () => {
    const [spaces] = changed(diffHtml(page('<p>a b</p>'), page('<p>a\n  b</p>')))
    expect(spaces).toBeDefined()

    const plain = page('<p>a</p>')
    const [body] = changed(diffHtml(plain, plain.replace('<body>', '<body bgcolor="red">')))
    expect(body?.added.map(text).join()).toContain('bgcolor')
  })

  it('kürzt eingebettete Bilder', () => {
    const image = (data: string) => page(`<p><img src="data:image/png;base64,${data}"></p>`)
    const data = 'A'.repeat(200_000)

    const [block] = changed(diffHtml(image(data), image(`${data}BBBB`)))
    expect(text(block?.added[0] ?? []).length).toBeLessThan(200)

    // Gleich lang, gleicher Anfang, gleiches Ende: Mehr als «ein Bild» lässt sich nicht sagen
    const other = `${data.slice(0, 1000)}B${data.slice(1001)}`
    expect(diffHtml(image(data), image(other))).toEqual([])
  })
})
