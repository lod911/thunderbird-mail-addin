import { toHex } from '../../editor-module/color'
import { isText } from '../../editor-module/editing/dom'
import type { App } from '../app'
import { paragraphStyles } from '../commands/blocks'
import { CommandButton } from './controls'

export interface FormatOrigin {
  /** Element, an dem das Format steht, z. B. `<span>` */
  element: string
  /** Was dort festgelegt ist */
  formats: [string, string][]
}

const NAMES: Record<string, string> = {
  'font-family': 'Schrift',
  'font-size': 'Grösse',
  'font-weight': 'Stärke',
  'font-style': 'Stil',
  color: 'Textfarbe',
  'background-color': 'Hintergrund',
  'text-align': 'Ausrichtung',
  'line-height': 'Zeilenabstand',
  'margin-top': 'Abstand oben',
  'margin-bottom': 'Abstand unten',
  'margin-left': 'Einzug links',
  'text-decoration': 'Linie',
  padding: 'Innenabstand',
  width: 'Breite',
}

const TAGS: Record<string, string> = {
  STRONG: 'Fett',
  B: 'Fett',
  EM: 'Kursiv',
  I: 'Kursiv',
  U: 'Unterstrichen',
  S: 'Durchgestrichen',
  SUP: 'Hochgestellt',
  SUB: 'Tiefgestellt',
  CODE: 'Code im Satz',
  A: 'Link',
  SPAN: 'Zeichenformat',
  FONT: 'Altes Schriftformat',
  P: 'Absatz',
  DIV: 'Bereich',
  LI: 'Listenpunkt',
  UL: 'Aufzählung',
  OL: 'Nummerierung',
  TD: 'Zelle',
  TH: 'Kopfzelle',
  TABLE: 'Tabelle',
  PRE: 'Code',
  BLOCKQUOTE: 'Zitat',
}

/** Alle Formate, die an einer Stelle wirken, von innen nach aussen. */
export function formatsAt(node: Node, root: Node): FormatOrigin[] {
  const origins: FormatOrigin[] = []
  let element = isText(node) ? node.parentElement : (node as HTMLElement)
  for (; element && element !== root; element = element.parentElement) {
    if (/^(TBODY|TR|THEAD|TFOOT)$/.test(element.tagName)) continue
    const formats: [string, string][] = []
    for (const [name, label] of Object.entries(NAMES)) {
      const value = element.style.getPropertyValue(name)
      if (value) formats.push([label, value.replace(/rgba?\([^)]*\)/g, toHex)])
    }
    for (const name of ['color', 'face', 'size', 'align', 'bgcolor']) {
      const value = element.getAttribute(name)
      if (value) formats.push([`Attribut ${name}`, value])
    }
    const href = element.getAttribute('href')
    if (href) formats.push(['Ziel', href])
    const style = paragraphStyles.find(({ tag }) => tag === element?.tagName.toLowerCase())
    const name = TAGS[element.tagName] ?? style?.label ?? element.tagName.toLowerCase()
    origins.push({ element: name, formats })
  }
  return origins
}

/** Format-Röntgenblick: Was wirkt hier, und woher kommt es? */
export function Inspector({ app }: { app: App }) {
  const { editor } = app
  const node = editor?.selection?.anchor.node
  const origins = editor && node ? formatsAt(node, editor.root) : []
  return (
    <aside class="inspector" aria-label="Format-Röntgenblick">
      <h2>Formate an dieser Stelle</h2>
      {origins.length === 0 && <p>Nur das Standardformat.</p>}
      <ol>
        {origins.map(({ element, formats }, index) => (
          <li key={`${index} ${element}`}>
            <strong>{element}</strong>
            {formats.length === 0 && <span class="none"> ohne eigene Angaben</span>}
            <dl>
              {formats.map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ol>
      <p class="hint">
        Standard: {app.settings.font} {app.settings.fontSize}
      </p>
      <CommandButton app={app} id="text.clear" text="Zeichenformate löschen" />
    </aside>
  )
}
