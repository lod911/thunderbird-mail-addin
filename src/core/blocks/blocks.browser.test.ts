import { afterEach, describe, expect, it } from 'vitest'
import { closeArea, openEditor } from '../../../tests/support/editing'
import {
  BLOCK_SELECTOR,
  BUTTON_STYLES,
  type ButtonStyle,
  blockKindOf,
  CALLOUTS,
  calloutById,
  calloutStyleOf,
  createButton,
  createCallout,
  createCodeBlock,
  createLabelledRule,
  createQuoteBlock,
  createRule,
  RULES,
  type RuleStyle,
  readButton,
} from './blocks'
import { EMOJI_GROUPS, searchEmojis } from './emojis'
import { codeText, highlightCode } from './highlight'
import { CODE_LANGUAGES, tokenize } from './syntax'

afterEach(closeArea)

describe('Blöcke', () => {
  it('erkennt jeden Block an seinem HTML wieder', () => {
    const rule = RULES[0] as RuleStyle
    const blocks = {
      code: createCodeBlock('x', 'js'),
      quote: createQuoteBlock([], '#1f6feb', ''),
      callout: createCallout([], calloutById('warning')),
      divider: createLabelledRule(rule, 'Teil 2'),
      button: createButton('Los', 'https://example.com', BUTTON_STYLES[0] as ButtonStyle),
    }
    for (const [kind, block] of Object.entries(blocks)) {
      expect(blockKindOf(block)).toBe(kind)
      expect(block.matches(BLOCK_SELECTOR)).toBe(true)
    }
    expect(calloutStyleOf(blocks.callout).id).toBe('warning')
    expect(readButton(blocks.button)).toEqual({
      text: 'Los',
      url: 'https://example.com',
      style: BUTTON_STYLES[0],
    })
  })

  it('gibt jeder Hinweis-Box Symbol, Farbe und Balken', () => {
    for (const style of CALLOUTS) {
      const box = createCallout([document.createTextNode('Text')], style)
      expect(box.textContent).toBe(`${style.icon}Text`)
      expect(box.outerHTML).toContain(style.background)
      expect(box.outerHTML).toContain(`4px solid ${style.accent}`)
    }
  })

  it('gibt Trennlinien auch die alten Attribute für Outlook mit', () => {
    const rule = createRule(RULES[1] as RuleStyle)
    expect(rule.getAttribute('size')).toBe('3')
    expect(rule.getAttribute('color')).toBe('#57606a')
  })

  it('schreibt die Quelle unter das Zitat', () => {
    const quote = createQuoteBlock([document.createTextNode('Satz')], '#1f6feb', ' Buch ')
    expect([...quote.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['Satz', '– Buch'])
  })
})

describe('Syntax-Hervorhebung', () => {
  const samples: Record<string, [string, string]> = {
    js: [
      'const x = "a" // Text\nfoo(12)',
      'keyword:const|string:"a"|comment:// Text|name:foo|number:12',
    ],
    json: ['{"a": "b", "c": null}', 'name:"a"|string:"b"|name:"c"|keyword:null'],
    html: ['<a href="x">y</a>', 'keyword:<a|name:href|string:"x"|keyword:>|keyword:</a>'],
    css: ['a { color: #fff; }', 'name:color|number:#fff'],
    python: ['def f(x): # k', 'keyword:def|name:f|comment:# k'],
    bash: ['echo "$HOME" # k', 'keyword:echo|string:"$HOME"|comment:# k'],
    powershell: ['Get-Item $x # k', 'name:Get-Item|name:$x|comment:# k'],
    sql: ["select * from t where a = 'b'", "keyword:select|keyword:from|keyword:where|string:'b'"],
    csharp: ['public int X = 1;', 'keyword:public|keyword:int|number:1'],
    yaml: ['a: 1 # k', 'name:a|number:1|comment:# k'],
  }

  it.each(Object.entries(samples))('%s', (language, [code, expected]) => {
    const tokens = tokenize(code, language)
    expect(tokens.map(({ text }) => text).join('')).toBe(code)
    const shown = tokens.filter(({ kind }) => kind !== 'plain')
    expect(shown.map(({ kind, text }) => `${kind}:${text}`).join('|')).toBe(expected)
  })

  it('verliert bei keiner Sprache ein Zeichen', () => {
    const code = "a \"offen\n/* offen 'x' <b> # $ `y` 0x1F --z\n\t{é}"
    for (const { id } of CODE_LANGUAGES) {
      expect(
        tokenize(code, id)
          .map(({ text }) => text)
          .join(''),
      ).toBe(code)
    }
  })

  it('färbt ein, ohne Text oder Cursor zu verändern', () => {
    const { editor, root } = openEditor('<p>x</p>')
    const block = createCodeBlock('let a = 1\n\nfoo("b")', 'js')
    editor.run('test', (edit) => edit.insertNode(block, root, null))
    const pre = root.querySelector('pre') as HTMLElement
    const last = pre.lastChild as Text
    editor.run('test', (edit) => {
      edit.setCaret({ node: last, offset: 3 })
      highlightCode(edit, block)
    })
    expect(codeText(pre)).toBe('let a = 1\n\nfoo("b")')
    expect(pre.querySelectorAll('span').length).toBe(4)
    const { anchorNode, anchorOffset } = getSelection() as Selection
    expect([anchorNode?.textContent, anchorOffset]).toEqual(['foo', 3])
    // Nochmals einfärben ändert nichts
    expect(editor.run('test', (edit) => highlightCode(edit, block))).toBeNull()
  })
})

describe('Emojis', () => {
  it('sucht nach deutschen und englischen Begriffen', () => {
    expect(searchEmojis('erledigt')[0]?.char).toBe('✅')
    expect(searchEmojis('warn').map(({ char }) => char)).toContain('⚠️')
    expect(searchEmojis('daumen hoch').map(({ char }) => char)).toEqual(['👍'])
    expect(searchEmojis('')).toEqual([])
    expect(EMOJI_GROUPS.flatMap(({ emojis }) => emojis).every(({ words }) => words)).toBe(true)
  })
})
