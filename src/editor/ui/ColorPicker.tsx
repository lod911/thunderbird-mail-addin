import { useRef, useState } from 'preact/hooks'
import { parseColor, toHex } from '../../editor-module/color'
import type { App } from '../app'
import { LIGHT_COLORS, type NamedColor, STRONG_COLORS } from '../commands/color-names'
import { CommandButton, Popover } from './controls'
import { Icon } from './Icon'

interface ColorPickerProps {
  app: App
  /** Farbe beim Öffnen; null = keine */
  initial: string | null
  /** Beschriftung für «keine Farbe» */
  noneLabel?: string
  /** `isDone`: Auswahl abgeschlossen, das Menü darf zugehen */
  onPick: (color: string | null, isDone: boolean) => void
  onHover?: (color: string | null | undefined) => void
  /** Auswahl bestätigt, ohne dass sich noch etwas ändert */
  onDone?: () => void
}

/** «1f5fa8», «#1F5FA8» oder «#abc» → #rrggbb */
function completeHex(text: string): string | null {
  const color = `#${text.trim().replace(/^#/, '')}`
  return parseColor(color) ? toHex(color) : null
}

/**
 * Farbauswahl mit Standardfarben, Favoriten, zuletzt verwendeten und freier Farbe. Farbfeld
 * und Hex-Wert zeigen immer die gewählte Farbe; jede gültige Eingabe gilt sofort.
 */
export function ColorPicker(props: ColorPickerProps) {
  const { app, initial, noneLabel, onPick, onHover, onDone } = props
  const { favoriteColors, recentColors } = app.settings
  const [current, setCurrent] = useState(initial ? toHex(initial) : null)
  const [text, setText] = useState(current ?? '')
  const hexRef = useRef<HTMLInputElement>(null)
  // Beim Schliessen kommt «blur» noch vor dem nächsten Zeichnen: nicht doppelt anwenden
  const applied = useRef(current)
  const isFavorite = current !== null && favoriteColors.includes(current)

  const pick = (color: string | null, isDone: boolean) => {
    applied.current = color
    setCurrent(color)
    setText(color ?? '')
    onPick(color, isDone)
  }
  const typed = (input: string) => {
    setText(input)
    // Drei Stellen können noch der Anfang von sechs sein: erst mit Enter oder beim Verlassen
    const color = /^#?[\da-f]{6}$/i.test(input.trim()) ? completeHex(input) : null
    if (!color || color === current) return
    pick(color, false)
    hexRef.current?.focus()
  }

  const swatch = ({ name, value }: NamedColor) => (
    <button
      key={value}
      type="button"
      class={value === current ? 'swatch active' : 'swatch'}
      style={{ backgroundColor: value }}
      title={name}
      aria-label={name}
      aria-pressed={value === current}
      onMouseEnter={() => onHover?.(value)}
      onMouseLeave={() => onHover?.(undefined)}
      onClick={() => pick(value, true)}
    />
  )
  const plain = (colors: readonly string[]) => colors.map((value) => ({ name: value, value }))

  return (
    <div class="color-picker">
      {noneLabel && (
        <button
          type="button"
          class={current === null ? 'menu-item active' : 'menu-item'}
          onMouseEnter={() => onHover?.(null)}
          onMouseLeave={() => onHover?.(undefined)}
          onClick={() => pick(null, true)}
        >
          <Icon name="clear" />
          <span class="menu-label">{noneLabel}</span>
        </button>
      )}
      <div class="swatches">{STRONG_COLORS.map(swatch)}</div>
      <div class="swatches">{LIGHT_COLORS.map(swatch)}</div>
      {favoriteColors.length > 0 && (
        <>
          <div class="menu-title">Favoriten</div>
          <div class="swatches">{plain(favoriteColors).map(swatch)}</div>
        </>
      )}
      {recentColors.length > 0 && (
        <>
          <div class="menu-title">Zuletzt verwendet</div>
          <div class="swatches">{plain(recentColors).map(swatch)}</div>
        </>
      )}
      <div class="menu-title">Gewählte Farbe</div>
      <div class="custom-color">
        <input
          type="color"
          class={current === null ? 'none' : ''}
          value={current ?? '#ffffff'}
          title="Andere Farbe wählen"
          aria-label="Gewählte Farbe; Klick öffnet die freie Auswahl"
          onChange={(event) => pick(event.currentTarget.value, false)}
        />
        <input
          ref={hexRef}
          type="text"
          class="hex"
          value={text}
          placeholder="#1f5fa8"
          aria-label="Farbe als Hex-Wert"
          aria-invalid={text !== '' && !completeHex(text)}
          maxLength={7}
          onFocus={(event) => event.currentTarget.select()}
          onInput={(event) => typed(event.currentTarget.value)}
          onBlur={() => {
            const color = completeHex(text)
            if (color && color !== applied.current) pick(color, false)
            else setText(applied.current ?? '')
          }}
          onKeyDown={(event) => {
            const color = completeHex(text)
            if (event.key !== 'Enter' || !color) return
            event.preventDefault()
            // Schon beim Tippen angewendet: nur noch schliessen, kein zweiter Schritt
            if (color === applied.current) onDone?.()
            else pick(color, true)
          }}
        />
        <button
          type="button"
          class={isFavorite ? 'tool active' : 'tool'}
          title={isFavorite ? 'Aus den Favoriten entfernen' : 'Zu den Favoriten'}
          aria-label={isFavorite ? 'Aus den Favoriten entfernen' : 'Zu den Favoriten'}
          disabled={current === null}
          onClick={() =>
            current &&
            app.changeSettings({
              favoriteColors: isFavorite
                ? favoriteColors.filter((color) => color !== current)
                : [...favoriteColors, current],
            })
          }
        >
          <Icon name="star" />
        </button>
      </div>
    </div>
  )
}

interface ColorButtonProps {
  app: App
  /** Befehl, der die Farbe als Argument nimmt */
  command: string
  /** Farbe des Knopfs, solange noch keine gewählt wurde */
  initial: string
  noneLabel: string
  /** Farbe an der Cursorstelle */
  current: () => string | undefined
}

/** Geteilter Farbknopf: links die zuletzt gewählte Farbe, rechts die Auswahl. */
export function ColorButton({ app, command, initial, noneLabel, current }: ColorButtonProps) {
  const [last, setLast] = useState(initial)
  const { label, isEnabled } = app.commands.get(command)
  const close = () => {
    app.update({ popover: null })
    app.editor?.focus()
  }
  return (
    <div class="split-button" style={{ '--current-color': last }}>
      <CommandButton app={app} id={command} argument={last} />
      <Popover
        app={app}
        id={command}
        title={`${label} auswählen`}
        isArrow
        disabled={isEnabled ? !isEnabled(app) : false}
      >
        {() => (
          <ColorPicker
            app={app}
            initial={current() || null}
            noneLabel={noneLabel}
            onHover={(color) => {
              if (color === undefined) app.endPreview()
              else app.preview(command, color ?? '')
            }}
            onDone={close}
            onPick={(color, isDone) => {
              if (color) setLast(color)
              app.run(command, color ?? '')
              if (isDone) close()
            }}
          />
        )}
      </Popover>
    </div>
  )
}
