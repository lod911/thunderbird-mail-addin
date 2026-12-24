import { describe, expect, it } from 'vitest'
import { findProblems, fixProblems } from './findings'
import { formatHtml, parseFormattedHtml } from './format-html'

describe('HTML lesbar schreiben', () => {
  it('rückt Blöcke ein und lässt Text in einer Zeile', () => {
    expect(
      formatHtml(
        '<p>a <b>b</b></p><table><tbody><tr><td>1</td><td><p>x</p></td></tr></tbody></table>',
      ),
    ).toBe(
      [
        '<p>a <b>b</b></p>',
        '<table>',
        '  <tbody>',
        '    <tr>',
        '      <td>1</td>',
        '      <td>',
        '        <p>x</p>',
        '      </td>',
        '    </tr>',
        '  </tbody>',
        '</table>',
      ].join('\n'),
    )
  })

  it.each([
    '<p>a <strong>b</strong> c</p><p><br></p>',
    'loser Text<br>zweite Zeile<p>Absatz</p>',
    '<ul><li>a<ul><li>b</li></ul></li></ul>',
    '<pre>  a\n   b</pre>',
    '<p>a &lt;b&gt; &amp; c&nbsp;d</p>',
    '<div class="moz-signature">-- <br>Name<br></div>',
    '<table role="presentation"><tbody><tr><td><pre>x<br>  y</pre></td></tr></tbody></table><hr>',
  ])('kommt unverändert zurück: %s', (html) => {
    expect(parseFormattedHtml(formatHtml(html))).toBe(html)
  })
})

describe('Fundliste', () => {
  const html =
    '<style>p { color: red; } .x, #y { color: blue; } @media print { p { color: green; } }</style>' +
    '<p>a</p><p class="x" style="margin: 0px;">b</p><p id="y" onclick="go()">c</p>' +
    '<script>alert(1)</script><img src="https://example.com/a.png"><a href="javascript:x()">Link</a>' +
    '<form><input><b>Feld</b></form><iframe></iframe>'

  it('findet alles Problematische mit sinnvoller Vorauswahl', () => {
    const found = findProblems(html)
    expect(found.map(({ kind, selected }) => `${kind}:${selected}`)).toEqual([
      'style-element:true',
      'handler:true',
      'script:true',
      'external-image:false',
      'link:true',
      'form:true',
      'form:true',
      'embed:true',
    ])
    expect(found[1]?.detail).toBe('p onclick')
  })

  it('bereinigt nur, was ausgewählt ist', () => {
    const found = findProblems(html)
    const all = fixProblems(html, new Set(found.filter((f) => f.selected).map(({ id }) => id)))
    expect(all).toBe(
      '<p style="color: red;">a</p><p class="x" style="color: blue; margin: 0px;">b</p>' +
        '<p id="y" style="color: blue;">c</p><img src="https://example.com/a.png">Link<b>Feld</b>',
    )
    expect(fixProblems(html, new Set())).toBe(html)
    expect(fixProblems(html, new Set([3]))).not.toContain('<img')
  })

  it('hat bei sauberem HTML nichts zu melden', () => {
    expect(
      findProblems('<p style="color: red;">a <a href="https://example.com">b</a></p>'),
    ).toEqual([])
  })
})
