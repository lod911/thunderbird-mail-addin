import type { App } from '../app'
import { ASPECTS, applyCrop, cancelCrop, setAspect } from '../crop'
import { CommandButton, keepFocus, MenuItem, Popover } from './controls'

/** Bearbeiten des markierten Bilds: Zuschneiden, Drehen und Spiegeln, Farben, Original. */
export function ImageEditTools({ app }: { app: App }) {
  return (
    <div class="group">
      <CommandButton app={app} id="image.crop" />
      <Popover app={app} id="image-rotate" title="Drehen und spiegeln" icon="rotateRight">
        {() => (
          <>
            <MenuItem app={app} id="image.rotateLeft" label="Nach links drehen" />
            <MenuItem app={app} id="image.rotateRight" label="Nach rechts drehen" />
            <MenuItem app={app} id="image.flipHorizontal" label="Waagrecht spiegeln" />
            <MenuItem app={app} id="image.flipVertical" label="Senkrecht spiegeln" />
          </>
        )}
      </Popover>
      <CommandButton app={app} id="image.adjust" />
      <CommandButton app={app} id="image.restore" />
    </div>
  )
}

/** Leiste beim Zuschneiden: Seitenverhältnis, Übernehmen, Abbrechen. */
export function CropTools({ app, aspectName }: { app: App; aspectName: string }) {
  return (
    <>
      <span class="context-name">Zuschneiden</span>
      <div class="group" title="Seitenverhältnis">
        {ASPECTS.map(({ name, label }) => (
          <button
            key={name}
            type="button"
            class={name === aspectName ? 'tool active' : 'tool'}
            aria-pressed={name === aspectName}
            data-aspect={name}
            onMouseDown={keepFocus}
            onClick={() => setAspect(app, name)}
          >
            {label}
          </button>
        ))}
      </div>
      <div class="group">
        <button
          type="button"
          class="tool primary-tool"
          data-crop="apply"
          title="Zuschneiden (Enter)"
          onMouseDown={keepFocus}
          onClick={() => void applyCrop(app)}
        >
          Zuschneiden
        </button>
        <button
          type="button"
          class="tool"
          data-crop="cancel"
          title="Abbrechen (Escape)"
          onMouseDown={keepFocus}
          onClick={() => cancelCrop(app)}
        >
          Abbrechen
        </button>
      </div>
      <span class="context-hint">
        Griffe ziehen oder Pfeiltasten (mit Umschalt: grössere Schritte)
      </span>
    </>
  )
}
