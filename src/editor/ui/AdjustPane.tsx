import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { adjustPixels } from '../../core/images/pixels'
import { type Adjustments, hasAdjustments } from '../../core/images/recipe'
import type { App } from '../app'
import { editImage, editStateOf, loadImage, withoutAdjustments } from '../image-edits'
import { Icon } from './Icon'
import { PaneFrame } from './PaneFrame'

const SLIDERS: readonly [keyof Omit<Adjustments, 'grayscale'>, string][] = [
  ['brightness', 'Helligkeit'],
  ['contrast', 'Kontrast'],
  ['saturation', 'Sättigung'],
]
const NEUTRAL: Adjustments = { brightness: 0, contrast: 0, saturation: 0, grayscale: false }

/** Längere Seite des Vergleichsbilds: genug fürs Auge, und die Regler bleiben flüssig */
const MAX_SIDE = 1600

/**
 * Farben anpassen (S8.2): Vergleich mit dem Original, Regler darunter. Das Bild im Text ändert sich
 * erst mit «Übernehmen», als ein Schritt für «Rückgängig».
 */
export function AdjustPane({ app, image }: { app: App; image: HTMLImageElement }) {
  const [draft, setDraft] = useState<Partial<Adjustments>>({})
  const source = usePixels(image)
  const { recipe } = editStateOf(image)
  const current: Adjustments = {
    brightness: draft.brightness ?? recipe.brightness,
    contrast: draft.contrast ?? recipe.contrast,
    saturation: draft.saturation ?? recipe.saturation,
    grayscale: draft.grayscale ?? recipe.grayscale,
  }
  const isChanged = (Object.keys(NEUTRAL) as (keyof Adjustments)[]).some(
    (key) => current[key] !== recipe[key],
  )
  const close = () => {
    app.update({ side: null })
    app.editor?.focus()
  }
  const change = (patch: Partial<Adjustments>) => setDraft({ ...draft, ...patch })

  return (
    <PaneFrame app={app} label="Farben anpassen" title="Farben anpassen" onClose={close}>
      {source === 'failed' ? (
        <p class="preview-note">Dieses Bild lässt sich hier nicht anzeigen.</p>
      ) : (
        <Compare source={source} adjustments={current} />
      )}
      <form
        class="adjust-panel"
        onSubmit={(event) => {
          event.preventDefault()
          if (!isChanged) return
          void editImage(app, image, 'image.adjust', (before) => ({ ...before, ...current }))
          close()
        }}
      >
        {SLIDERS.map(([key, label], index) => (
          <div key={key} class="slider">
            <span aria-hidden="true">{label}</span>
            <input
              type="range"
              min={-100}
              max={100}
              step={5}
              value={current[key]}
              aria-label={label}
              ref={index === 0 ? focusOnce : undefined}
              onInput={(event) => change({ [key]: Number(event.currentTarget.value) })}
            />
            <output>{current[key] > 0 ? `+${current[key]}` : current[key]}</output>
            <button
              type="button"
              class="tool"
              title={`${label} zurücksetzen`}
              aria-label={`${label} zurücksetzen`}
              disabled={current[key] === 0}
              onClick={() => change({ [key]: 0 })}
            >
              <Icon name="restore" />
            </button>
          </div>
        ))}
        <label class="check adjust-grayscale">
          <input
            type="checkbox"
            checked={current.grayscale}
            onChange={() => change({ grayscale: !current.grayscale })}
          />
          Graustufen
        </label>
        <div class="adjust-actions">
          <button
            type="button"
            class="tool"
            disabled={!hasAdjustments(current)}
            onClick={() => setDraft(NEUTRAL)}
          >
            Alle zurücksetzen
          </button>
          <button type="button" class="tool adjust-cancel" onClick={close}>
            Abbrechen
          </button>
          <button type="submit" class="tool primary-tool adjust-apply" disabled={!isChanged}>
            Farben übernehmen
          </button>
        </div>
      </form>
    </PaneFrame>
  )
}

/** Beim Öffnen gleich mit den Pfeiltasten bedienbar, und Escape gilt dem Bereich. */
const focusOnce = (input: HTMLInputElement | null) => input?.focus()

/** Bildpunkte ohne Farbanpassung; neu, sobald das Bild im Text gedreht oder zugeschnitten wird. */
function usePixels(image: HTMLImageElement): ImageData | 'failed' | null {
  const [pixels, setPixels] = useState<ImageData | 'failed' | null>(null)
  const src = image.getAttribute('src')
  useEffect(() => {
    let isCurrent = true
    withoutAdjustments(image)
      .then(readPixels)
      .catch((error: unknown) => {
        console.error('[Mail-Editor] Bild für den Vergleich nicht lesbar', error)
        return 'failed' as const
      })
      .then((next) => isCurrent && setPixels(next))
    return () => {
      isCurrent = false
    }
  }, [image, src])
  return pixels
}

async function readPixels(url: string): Promise<ImageData> {
  const image = await loadImage(url)
  const { naturalWidth, naturalHeight } = image
  const scale = Math.min(1, MAX_SIDE / Math.max(naturalWidth, naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(naturalHeight * scale))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Zeichenfläche nicht verfügbar')
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return context.getImageData(0, 0, canvas.width, canvas.height)
}

type Direction = 'vertical' | 'horizontal'

const DIRECTIONS: readonly [Direction, string, string][] = [
  ['vertical', 'Linie senkrecht', 'Links Original, rechts angepasst'],
  ['horizontal', 'Linie waagrecht', 'Oben Original, unten angepasst'],
]

interface CompareProps {
  source: ImageData | null
  adjustments: Adjustments
}

/**
 * Original und Anpassung im selben Bild, geteilt von einer verschiebbaren Linie. Gerechnet auf den
 * Bildpunkten wie beim Übernehmen: Man sieht genau, was gesendet wird.
 */
function Compare({ source, adjustments }: CompareProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [direction, setDirection] = useState<Direction>('vertical')
  /** Lage der Linie in Prozent von links bzw. oben */
  const [position, setPosition] = useState(50)
  const { brightness, contrast, saturation, grayscale } = adjustments
  const isVertical = direction === 'vertical'

  const adjusted = useMemo(() => {
    if (!source) return null
    const copy = new ImageData(new Uint8ClampedArray(source.data), source.width, source.height)
    adjustPixels(copy.data, { brightness, contrast, saturation, grayscale })
    return copy
  }, [source, brightness, contrast, saturation, grayscale])

  useLayoutEffect(() => {
    const context = canvasRef.current?.getContext('2d')
    if (!context || !source || !adjusted) return
    const { width, height } = source
    const x = isVertical ? Math.round((width * position) / 100) : 0
    const y = isVertical ? 0 : Math.round((height * position) / 100)
    context.putImageData(source, 0, 0)
    context.putImageData(adjusted, 0, 0, x, y, width - x, height - y)
  }, [source, adjusted, isVertical, position])

  const moveTo = (value: number) => setPosition(Math.round(Math.max(0, Math.min(100, value))))
  const startDrag = (event: PointerEvent) => {
    event.preventDefault()
    ;(event.currentTarget as HTMLElement).focus()
    const listeners = new AbortController()
    const { signal } = listeners
    const follow = ({ clientX, clientY }: PointerEvent) => {
      const box = canvasRef.current?.getBoundingClientRect()
      if (!box?.width || !box.height) return
      moveTo(
        100 * (isVertical ? (clientX - box.left) / box.width : (clientY - box.top) / box.height),
      )
    }
    window.addEventListener('pointermove', follow, { signal })
    window.addEventListener('pointerup', () => listeners.abort(), { signal })
    window.addEventListener('pointercancel', () => listeners.abort(), { signal })
  }
  const moveByKey = (event: KeyboardEvent) => {
    const step = event.shiftKey ? 10 : 1
    const target = {
      ArrowLeft: position - step,
      ArrowUp: position - step,
      ArrowRight: position + step,
      ArrowDown: position + step,
      Home: 0,
      End: 100,
    }[event.key]
    if (target === undefined) return
    event.preventDefault()
    moveTo(target)
  }

  return (
    <>
      <div class="preview-tools">
        {DIRECTIONS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            class={direction === id ? 'tool active' : 'tool'}
            aria-pressed={direction === id}
            data-compare={id}
            onClick={() => setDirection(id)}
          >
            {label}
          </button>
        ))}
        <span class="preview-info">{DIRECTIONS.find(([id]) => id === direction)?.[2]}</span>
      </div>
      <div class="compare-stage">
        {source && (
          <div class={`compare ${direction}`} style={{ '--position': `${position}%` }}>
            <canvas ref={canvasRef} width={source.width} height={source.height} />
            <div
              class="compare-line"
              role="slider"
              tabIndex={0}
              aria-label="Vergleichslinie"
              aria-orientation={isVertical ? 'horizontal' : 'vertical'}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={position}
              title="Ziehen oder Pfeiltasten verschieben die Linie"
              onPointerDown={startDrag}
              onKeyDown={moveByKey}
            >
              <span class="compare-grip" />
            </div>
          </div>
        )}
      </div>
    </>
  )
}
