import type { ComponentChildren } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { markerForText } from '../../editor-module/format/lists'
import { FONT_SIZES, FONTS } from '../../editor-module/format/styles'
import type { App } from '../app'
import { LIGHT_COLORS, type NamedColor, STRONG_COLORS } from '../commands/color-names'
import {
  applyFormatChoice,
  type FormatChoice,
  type FormatState,
  previewFormatChoice,
  readFormatState,
} from '../format-choice'
import { FormDialog } from './FormDialog'

interface Option {
  value: string
  label: string
}

/** Erste Schrift einer Angabe wie `Georgia, "Times New Roman", serif`, zum Vergleichen */
const firstFamily = (stack: string) =>
  (stack.split(',')[0] ?? '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .toLowerCase()

const SCRIPTS: Option[] = [
  { value: '', label: 'Normal' },
  { value: 'super', label: 'Hochgestellt' },
  { value: 'sub', label: 'Tiefgestellt' },
]
const LETTER_SPACINGS: Option[] = [
  { value: '', label: 'Normal' },
  { value: '-0.5px', label: 'Eng' },
  { value: '1px', label: 'Weit' },
  { value: '2px', label: 'Sehr weit' },
]
const ALIGNMENTS: Option[] = [
  { value: 'left', label: 'Links' },
  { value: 'center', label: 'Zentriert' },
  { value: 'right', label: 'Rechts' },
  { value: 'justify', label: 'Blocksatz' },
]
const LINE_HEIGHTS: Option[] = [
  { value: '', label: 'Standard' },
  { value: '1', label: 'Einfach (1)' },
  { value: '1.15', label: '1.15' },
  { value: '1.5', label: '1.5' },
  { value: '2', label: 'Doppelt (2)' },
]
const PARAGRAPH_SPACINGS: Option[] = [
  { value: '', label: 'Standard' },
  { value: '0px', label: 'Kein Abstand' },
  ...['4px', '8px', '12px', '16px', '24px'].map((value) => ({ value, label: value })),
]
const NUMBERINGS: Option[] = [
  { value: '', label: 'Automatisch nach Ebene' },
  { value: 'decimal', label: '1. 2. 3.' },
  { value: 'lower-alpha', label: 'a. b. c.' },
  { value: 'upper-alpha', label: 'A. B. C.' },
  { value: 'lower-roman', label: 'i. ii. iii.' },
  { value: 'upper-roman', label: 'I. II. III.' },
]
/** Aufzählungszeichen: `marker` in der Schreibweise von `setListMarker`, `null` = nach Ebene */
const BULLETS: { marker: string | null; name: string; sign: string }[] = [
  { marker: null, name: 'Automatisch', sign: 'Auto' },
  { marker: 'disc', name: 'Punkt', sign: '●' },
  { marker: 'circle', name: 'Kreis', sign: '○' },
  { marker: 'square', name: 'Quadrat', sign: '■' },
  ...[
    { name: 'Strich', sign: '–' },
    { name: 'Pfeil', sign: '→' },
    { name: 'Haken', sign: '✓' },
    { name: 'Stern', sign: '★' },
  ].map((entry) => ({ ...entry, marker: markerForText(entry.sign) })),
]
const FLAGS = [
  ['bold', 'Fett'],
  ['italic', 'Kursiv'],
  ['underline', 'Unterstrichen'],
  ['strike', 'Durchgestrichen'],
  ['uppercase', 'Grossbuchstaben'],
] as const

/** Liste der Optionen, ergänzt um den geltenden Wert, falls er nicht dabei ist. */
function withCurrent(options: Option[], current: string): Option[] {
  return current === '' || options.some(({ value }) => value === current)
    ? options
    : [...options, { value: current, label: current }]
}

function Pick({
  name,
  label,
  value,
  options,
  onChange,
}: {
  name: string
  label: string
  value: string
  options: Option[]
  onChange: (value: string) => void
}) {
  return (
    <label class="row">
      {label}
      <select name={name} value={value} onChange={(event) => onChange(event.currentTarget.value)}>
        {withCurrent(options, value).map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function Colors({
  label,
  name,
  none,
  colors,
  value,
  onChange,
}: {
  label: string
  name: string
  none: string
  colors: readonly NamedColor[]
  value: string | null
  onChange: (value: string | null) => void
}) {
  return (
    <div class="format-colors">
      <div class="format-colors-head">
        <span>{label}</span>
        <input
          type="color"
          name={name}
          value={value ?? '#000000'}
          title="Andere Farbe"
          aria-label={`${label}: andere Farbe`}
          onInput={(event) => onChange(event.currentTarget.value)}
        />
      </div>
      <div class="swatches">
        <button
          type="button"
          class={`swatch none ${value === null ? 'active' : ''}`}
          title={none}
          aria-label={`${label} ${none}`}
          aria-pressed={value === null}
          onClick={() => onChange(null)}
        />
        {colors.map((color) => (
          <button
            key={color.value}
            type="button"
            class={`swatch ${value === color.value ? 'active' : ''}`}
            style={{ background: color.value }}
            title={color.name}
            aria-label={`${label} ${color.name}`}
            aria-pressed={value === color.value}
            onClick={() => onChange(color.value)}
          />
        ))}
      </div>
    </div>
  )
}

function ListPart({
  list,
  marker,
  start,
  set,
}: {
  list: NonNullable<FormatState['list']>
  marker: string | null
  start: number
  set: (patch: FormatChoice) => void
}) {
  const isPreset = BULLETS.some((bullet) => bullet.marker === marker)
  // Eigenes Zeichen steht als CSS-Zeichenkette da: `"» "`
  const own = !isPreset && marker ? marker.slice(1, -2).replace(/\\(.)/g, '$1') : ''
  if (list.kind === 'number') {
    return (
      <section class="format-list">
        <h2>Nummerierung</h2>
        <Pick
          name="numbering"
          label="Art"
          value={marker ?? ''}
          options={NUMBERINGS}
          onChange={(value) => set({ marker: value || null })}
        />
        <label class="row">
          Beginnen bei
          <input
            type="number"
            name="start"
            min="1"
            max="9999"
            value={start}
            onInput={(event) => {
              const value = event.currentTarget.valueAsNumber
              if (Number.isInteger(value) && value >= 1) set({ start: value })
            }}
          />
        </label>
      </section>
    )
  }
  return (
    <section class="format-list">
      <h2>Aufzählung</h2>
      <div class="format-bullets">
        {BULLETS.map((bullet) => (
          <button
            key={bullet.name}
            type="button"
            class={`choice ${bullet.marker === marker ? 'active' : ''}`}
            title={bullet.name}
            aria-label={bullet.name}
            aria-pressed={bullet.marker === marker}
            onClick={() => set({ marker: bullet.marker })}
          >
            {bullet.sign}
          </button>
        ))}
      </div>
      <label class="row">
        Eigenes Zeichen
        <input
          type="text"
          name="ownMarker"
          maxLength={3}
          value={own}
          onInput={(event) => {
            const text = event.currentTarget.value.trim()
            set({ marker: text ? markerForText(text) : null })
          }}
        />
      </label>
      <p class="hint">
        Ein eigenes Zeichen zeigen nicht alle Mail-Programme; Outlook zeigt dann unter Umständen
        einen Punkt.
      </p>
    </section>
  )
}

function Part({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <section>
      <h2>{title}</h2>
      {children}
    </section>
  )
}

/** Schrift, Absatz und Liste der Markierung in einem Dialog; die Wahl zeigt sich sofort im Text. */
export function FormatDialog({ app }: { app: App }) {
  const { editor } = app
  // Der Stand vor dem Dialog: Die Vorschau ändert den Text, gezeigt wird Stand plus Wahl
  const [state] = useState(() => (editor ? readFormatState(editor) : null))
  const [choice, setChoice] = useState<FormatChoice>({})
  useEffect(() => {
    if (editor) previewFormatChoice(editor, choice)
  }, [editor, choice])
  if (!editor || !state) return null
  const set = (patch: FormatChoice) => setChoice((before) => ({ ...before, ...patch }))
  const now = { ...state, ...choice }
  const font = FONTS.find(({ stack }) => firstFamily(stack) === firstFamily(now.font ?? ''))
  const fonts: Option[] = [
    { value: '', label: 'Standard' },
    ...FONTS.map(({ name, stack }) => ({ value: stack, label: name })),
    ...(now.font && !font ? [{ value: now.font, label: now.font }] : []),
  ]
  const list = state.list?.kind === 'check' ? null : state.list
  return (
    <FormDialog
      app={app}
      title="Formatieren"
      class="wide format"
      onSubmit={() => applyFormatChoice(editor, choice)}
    >
      {!state.hasText && (
        <p class="hint">
          Es ist kein Text markiert: Die Schrift gilt für den Text, den du als Nächstes tippst.
        </p>
      )}
      <div class="columns">
        <Part title="Schrift">
          <Pick
            name="font"
            label="Schriftart"
            value={font?.stack ?? now.font ?? ''}
            options={fonts}
            onChange={(value) => set({ font: value || null })}
          />
          <Pick
            name="size"
            label="Grösse"
            value={now.size ?? ''}
            options={[
              { value: '', label: 'Standard' },
              ...FONT_SIZES.map((value) => ({ value, label: value })),
            ]}
            onChange={(value) => set({ size: value || null })}
          />
          <div class="format-flags">
            {FLAGS.map(([name, label]) => (
              <label key={name} class="check">
                <input
                  type="checkbox"
                  name={name}
                  checked={now[name]}
                  onChange={(event) => set({ [name]: event.currentTarget.checked })}
                />
                {label}
              </label>
            ))}
          </div>
          <Pick
            name="script"
            label="Stellung"
            value={now.script ?? ''}
            options={SCRIPTS}
            onChange={(value) => set({ script: value === '' ? null : (value as 'super' | 'sub') })}
          />
          <Pick
            name="letterSpacing"
            label="Zeichenabstand"
            value={now.letterSpacing ?? ''}
            options={LETTER_SPACINGS}
            onChange={(value) => set({ letterSpacing: value || null })}
          />
          <Colors
            label="Schriftfarbe"
            name="color"
            none="Standard"
            colors={STRONG_COLORS}
            value={now.color}
            onChange={(color) => set({ color })}
          />
          <Colors
            label="Hervorhebung"
            name="highlight"
            none="Keine"
            colors={LIGHT_COLORS}
            value={now.highlight}
            onChange={(highlight) => set({ highlight })}
          />
        </Part>
        <div>
          <Part title="Absatz">
            <Pick
              name="align"
              label="Ausrichtung"
              value={now.align}
              options={ALIGNMENTS}
              onChange={(value) => set({ align: value as FormatState['align'] })}
            />
            <Pick
              name="lineHeight"
              label="Zeilenabstand"
              value={now.lineHeight ?? ''}
              options={LINE_HEIGHTS}
              onChange={(value) => set({ lineHeight: value || null })}
            />
            <Pick
              name="paragraphSpacing"
              label="Absatzabstand"
              value={now.paragraphSpacing ?? ''}
              options={PARAGRAPH_SPACINGS}
              onChange={(value) => set({ paragraphSpacing: value || null })}
            />
            <label class="row">
              Einzug links (px)
              <input
                type="number"
                name="indent"
                min="0"
                max="400"
                step="20"
                value={now.indent}
                onInput={(event) => {
                  const value = event.currentTarget.valueAsNumber
                  if (value >= 0 && value <= 400) set({ indent: Math.round(value) })
                }}
              />
            </label>
          </Part>
          {list && (
            <ListPart
              list={list}
              marker={choice.marker === undefined ? list.marker : choice.marker}
              start={choice.start ?? list.start}
              set={set}
            />
          )}
        </div>
      </div>
    </FormDialog>
  )
}
