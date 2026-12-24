import {
  blockKindOf,
  CALLOUTS,
  codeLanguageOf,
  QUOTE_COLORS,
} from '../../editor-module/blocks/blocks'
import { CODE_LANGUAGES } from '../../editor-module/blocks/syntax'
import { CALCULATIONS } from '../../editor-module/table/calculate'
import type { BorderLine } from '../../editor-module/table/cell-style'
import { CALCULATION_LABELS, tableProblems } from '../../editor-module/table/content'
import { NUMBER_FORMATS } from '../../editor-module/table/number-format'
import type { App } from '../app'
import { BORDER_PRESETS } from '../commands/tables'
import { activeCrop } from '../crop'
import { canEditImage } from '../image-edits'
import { selectedImage } from '../images'
import { ColorButton, ColorPicker } from './ColorPicker'
import { CommandButton, MenuItem, Popover } from './controls'
import { Icon } from './Icon'
import { CropTools, ImageEditTools } from './ImageEditTools'
import { LayoutGallery } from './LayoutGallery'

/**
 * Zweite Leiste: zeigt die Werkzeuge zum Element am Cursor. Sie ist immer gleich hoch,
 * damit der Text beim Klicken nicht springt.
 */
export function ContextBar({ app }: { app: App }) {
  const image = selectedImage(app)
  const crop = activeCrop(app)
  const block = app.editor?.closest<HTMLElement>('table[role="presentation"]') ?? null
  return (
    <div class="toolbar context" role="toolbar" aria-label="Kontextleiste">
      {crop ? (
        <CropTools app={app} aspectName={crop.aspectName} />
      ) : image ? (
        <ImageTools app={app} image={image} />
      ) : app.table ? (
        <TableTools app={app} table={app.table.table} />
      ) : block ? (
        <BlockTools app={app} block={block} />
      ) : (
        <TextTools app={app} />
      )}
    </div>
  )
}

function TextTools({ app }: { app: App }) {
  const button = (id: string) => <CommandButton app={app} id={id} />
  return (
    <>
      <span class="context-name">Text</span>
      <div class="group">
        {button('text.strike')}
        {button('text.super')}
        {button('text.sub')}
        {button('text.code')}
        {button('text.clear')}
      </div>
      <div class="group">
        {button('list.outdent')}
        {button('list.indent')}
        <Popover app={app} id="spacing" title="Abstände" icon="spacing">
          {() => (
            <>
              <div class="menu-title">Zeilenabstand</div>
              {['1', '1.15', '1.5', '2'].map((value) => (
                <MenuItem
                  key={value}
                  app={app}
                  id="paragraph.lineHeight"
                  argument={value}
                  label={value}
                />
              ))}
              <div class="menu-title">Absatzabstand</div>
              {['0px', '4px', '8px', '16px'].map((value) => (
                <MenuItem
                  key={value}
                  app={app}
                  id="paragraph.spacing"
                  argument={value}
                  label={value === '0px' ? 'Keiner' : value}
                />
              ))}
            </>
          )}
        </Popover>
      </div>
      <div class="group">
        {button('insert.unlink')}
        {button('view.inspector')}
        {button('file.signature')}
      </div>
    </>
  )
}

function TableTools({ app, table }: { app: App; table: HTMLTableElement }) {
  const button = (id: string) => <CommandButton app={app} id={id} />
  return (
    <>
      <span class="context-name">Tabelle</span>
      <div class="group">
        {button('table.rowAbove')}
        {button('table.rowBelow')}
        {button('table.columnLeft')}
        {button('table.columnRight')}
      </div>
      <div class="group">
        {button('table.deleteRow')}
        {button('table.deleteColumn')}
        {button('table.merge')}
        {button('table.split')}
      </div>
      <div class="group">
        <Popover app={app} id="layouts" title="Tabellen-Layout" icon="layout" text="Layout">
          {() => <LayoutGallery app={app} />}
        </Popover>
        {button('table.header')}
        <ColorButton
          app={app}
          command="table.fill"
          initial="#dceaf9"
          noneLabel="Keine Farbe"
          current={() => app.table?.active.cell.style.backgroundColor}
        />
        <BorderMenu app={app} />
      </div>
      <div class="group">
        <Popover app={app} id="valign" title="Ausrichtung in der Zelle" icon="valignMiddle">
          {() => (
            <>
              {['left', 'center', 'right'].map((align) => (
                <MenuItem key={align} app={app} id={`align.${align}`} />
              ))}
              {['top', 'middle', 'bottom'].map((align) => (
                <MenuItem key={align} app={app} id={`table.valign.${align}`} />
              ))}
              <MenuItem app={app} id="table.alignByType" />
            </>
          )}
        </Popover>
        <Popover app={app} id="number-format" title="Zahlenformat" icon="numberFormat">
          {() =>
            NUMBER_FORMATS.map(({ id, label, example }) => (
              <MenuItem key={id} app={app} id={`number.${id}`}>
                <span class="menu-label">{label}</span>
                <span class="menu-example">{example}</span>
              </MenuItem>
            ))
          }
        </Popover>
        <Popover app={app} id="calc" title="Rechnen" icon="sum">
          {() => (
            <>
              <div class="menu-title">In dieser Zelle, über alle Zellen darüber</div>
              {CALCULATIONS.map((kind) => (
                <MenuItem
                  key={kind}
                  app={app}
                  id={`calcHere.${kind}`}
                  label={CALCULATION_LABELS[kind]}
                />
              ))}
              <div class="menu-title">Als Ergebniszeile am Schluss</div>
              {CALCULATIONS.map((kind) => (
                <MenuItem
                  key={kind}
                  app={app}
                  id={`calc.${kind}`}
                  label={CALCULATION_LABELS[kind]}
                />
              ))}
            </>
          )}
        </Popover>
        {button('table.sortAscending')}
        {button('table.sortDescending')}
        {button('table.condition')}
      </div>
      <div class="group">
        <Popover app={app} id="table-more" title="Weitere Tabellen-Funktionen" icon="more">
          {() => (
            <>
              <MenuItem app={app} id="table.splitRows" />
              <MenuItem app={app} id="table.equalWidths" />
              <MenuItem app={app} id="table.autoWidth" />
              <MenuItem app={app} id="table.mobile" />
              <MenuItem app={app} id="table.selectRow" />
              <MenuItem app={app} id="table.selectColumn" />
              <MenuItem app={app} id="table.selectAll" />
              <MenuItem app={app} id="table.repair" />
              <MenuItem app={app} id="table.delete" />
            </>
          )}
        </Popover>
        {tableProblems(table).length > 0 && (
          <CommandButton app={app} id="table.repair" text="Reparieren" />
        )}
      </div>
    </>
  )
}

const LINE_STYLES: [BorderLine['style'], string][] = [
  ['solid', 'Durchgezogen'],
  ['dashed', 'Gestrichelt'],
  ['dotted', 'Gepunktet'],
  ['double', 'Doppelt'],
]

function BorderMenu({ app }: { app: App }) {
  const { borderLine: line, view } = app
  const change = (patch: Partial<BorderLine>) => {
    app.borderLine = { ...line, ...patch }
    app.update(view.pen ? { pen: { ...view.pen, line: app.borderLine } } : {})
  }
  return (
    <Popover app={app} id="borders" title="Rahmen" icon="borders">
      {() => (
        <>
          <div class="border-presets">
            {BORDER_PRESETS.map(({ preset, label }) => (
              <button
                key={preset}
                type="button"
                class="border-preset"
                title={label}
                aria-label={label}
                data-command={`border.${preset}`}
                onMouseEnter={() => app.preview(`border.${preset}`)}
                onMouseLeave={() => app.endPreview()}
                onClick={() => {
                  app.update({ popover: null })
                  app.run(`border.${preset}`)
                }}
              >
                <Icon name={`border-${preset}`} />
              </button>
            ))}
          </div>
          <div class="menu-title">Linie</div>
          <div class="line-options">
            {([1, 2, 3] as const).map((width) => (
              <button
                key={width}
                type="button"
                class={line.width === width ? 'tool active' : 'tool'}
                onClick={() => change({ width })}
              >
                {width} px
              </button>
            ))}
          </div>
          <div class="line-options">
            {LINE_STYLES.map(([style, label]) => (
              <button
                key={style}
                type="button"
                class={line.style === style ? 'tool active' : 'tool'}
                title={label}
                aria-label={label}
                onClick={() => change({ style })}
              >
                <span class="line-sample" style={{ borderTopStyle: style }} />
              </button>
            ))}
          </div>
          <ColorPicker
            app={app}
            initial={line.color}
            onPick={(color) => color && change({ color })}
          />
          <MenuItem app={app} id="border.pen" />
          <MenuItem app={app} id="border.eraser" />
        </>
      )}
    </Popover>
  )
}

function BlockTools({ app, block }: { app: App; block: HTMLElement }) {
  const kind = blockKindOf(block)
  const button = (id: string) => <CommandButton app={app} id={id} />
  const names = {
    code: 'Code-Block',
    quote: 'Zitatblock',
    callout: 'Hinweis-Box',
    divider: 'Trennlinie',
    button: 'Button',
  }
  return (
    <>
      <span class="context-name">{kind ? names[kind] : 'Block'}</span>
      {kind === 'code' && (
        <label class="field">
          Sprache
          <select
            value={codeLanguageOf(block)}
            onChange={(event) => {
              app.run('block.codeLanguage', event.currentTarget.value)
              app.editor?.focus()
            }}
          >
            {CODE_LANGUAGES.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      {kind === 'quote' && (
        <div class="group">
          {QUOTE_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              class="swatch"
              style={{ backgroundColor: color }}
              title="Farbe des Balkens"
              aria-label={`Farbe des Balkens ${color}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => app.run('block.quoteColor', color)}
            />
          ))}
          <CommandButton app={app} id="block.quoteSource" text="Quelle" />
        </div>
      )}
      {kind === 'callout' && (
        <div class="group">
          {CALLOUTS.map(({ id, name, icon }) => (
            <button
              key={id}
              type="button"
              class={block.classList.contains(`callout-${id}`) ? 'tool active' : 'tool'}
              title={name}
              aria-label={name}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => app.run(`callout.${id}`)}
            >
              {icon}
            </button>
          ))}
        </div>
      )}
      {kind === 'button' && <CommandButton app={app} id="insert.button" text="Bearbeiten" />}
      <div class="group">
        {button('text.strike')}
        {button('text.code')}
        {button('text.clear')}
      </div>
      <div class="group">
        {button('block.remove')}
        {button('block.delete')}
      </div>
    </>
  )
}

function ImageTools({ app, image }: { app: App; image: HTMLImageElement }) {
  const button = (id: string) => <CommandButton app={app} id={id} />
  return (
    <>
      <span class="context-name">Bild</span>
      <div class="group">
        {[
          ['200', 'Klein'],
          ['400', 'Mittel'],
          ['600', 'Gross'],
          ['original', 'Originalgrösse'],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            class={`${Math.round(image.width)}` === value ? 'tool active' : 'tool'}
            aria-pressed={`${Math.round(image.width)}` === value}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => app.run('image.width', value)}
          >
            {label}
          </button>
        ))}
      </div>
      <div class="group">
        {button('image.float.none')}
        {button('image.float.left')}
        {button('image.float.right')}
      </div>
      <div class="group">
        {button('image.border')}
        {button('image.rounded')}
      </div>
      {canEditImage(image) && <ImageEditTools app={app} />}
      <label class="field image-alt" title="Text, der erscheint, falls das Bild fehlt">
        <Icon name="emoji" />
        Beschreibung
        <input
          type="text"
          value={image.alt}
          placeholder="falls Bild fehlt"
          onChange={(event) => app.run('image.alt', event.currentTarget.value)}
        />
      </label>
      <div class="group">{button('image.delete')}</div>
    </>
  )
}
