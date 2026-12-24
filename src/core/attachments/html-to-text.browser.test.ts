import { describe, expect, it, vi } from 'vitest'
import { htmlToText } from './html-to-text'

describe('htmlToText', () => {
  it('behält Absätze, Zeilen, Listen und Tabellen', () => {
    const html = `
      <h1>Offerte</h1>
      <p>Guten   Tag<br>Frau <b>Müller</b></p>
      <ul><li>Eins</li><li>Zwei</li></ul>
      <table><tr><td>A</td><td>1</td></tr><tr><td>B</td><td>2</td></tr></table>
      <div>Gruss</div><div>Ben</div>`
    expect(htmlToText(html)).toBe(
      'Offerte\n\nGuten Tag\nFrau Müller\n\n• Eins\n• Zwei\n\nA\t1\nB\t2\n\nGruss\nBen',
    )
  })

  it('führt nichts aus, lädt nichts und zeigt keine versteckten Teile', async () => {
    const ran = vi.fn()
    Object.assign(window, { ran })
    const pixel = `${location.origin}/zaehlpixel-${Date.now()}.png`
    const text = htmlToText(
      `<style>p{}</style><script>ran()</script><p>Text<img src="${pixel}" onerror="ran()"></p>
       <svg onload="ran()"><text>Bild</text></svg><iframe srcdoc="<script>parent.ran()</script>"></iframe>`,
    )
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(text).toBe('Text')
    expect(ran).not.toHaveBeenCalled()
    expect(performance.getEntriesByName(pixel)).toEqual([])
  })

  it('lässt vorformatierten Text, wie er ist', () => {
    expect(htmlToText('<pre>a\n  b</pre>c')).toBe('a\n  b\n\nc')
  })
})
