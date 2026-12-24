import { lineToCss } from '../../editor-module/table/cell-style'
import { layoutOf, type TableLayout } from '../../editor-module/table/layouts'
import type { App } from '../app'
import { MenuItem } from './controls'
import { Icon } from './Icon'

const ROWS = 4
const COLUMNS = 3

/** Kleines Abbild einer Tabelle in diesem Layout. */
export function LayoutSample({ layout }: { layout: TableLayout }) {
  return (
    <span class="layout-sample" aria-hidden="true">
      {Array.from({ length: ROWS * COLUMNS }, (_, index) => {
        const row = Math.floor(index / COLUMNS)
        const col = index % COLUMNS
        const isHeader = row === 0
        const below =
          row === ROWS - 1 ? layout.outer : isHeader ? layout.header.line : layout.horizontal
        return (
          <span
            key={index}
            style={{
              background:
                (isHeader ? layout.header.background : layout.rows[(row - 1) % 2]) || '#ffffff',
              color: (isHeader && layout.header.color) || '#57606a',
              borderTop: row === 0 ? lineToCss(layout.outer) : undefined,
              borderBottom: lineToCss(below),
              borderLeft: col === 0 ? lineToCss(layout.outer) : undefined,
              borderRight: lineToCss(col === COLUMNS - 1 ? layout.outer : layout.vertical),
            }}
          >
            <i />
          </span>
        )
      })}
    </span>
  )
}

/** Layouts und Hausstile; Darüberfahren zeigt die Wirkung an der Tabelle. */
export function LayoutGallery({ app }: { app: App }) {
  const { customLayouts } = app.settings
  const current = app.table && layoutOf(app.table.table, app.layouts)
  return (
    <div class="layout-gallery">
      <div class="layouts">
        {app.layouts.map((layout) => {
          const isCustom = customLayouts.includes(layout)
          return (
            <div key={layout.id} class="layout-entry">
              <button
                type="button"
                class={layout.id === current?.id ? 'layout active' : 'layout'}
                data-layout={layout.id}
                onMouseEnter={() => app.preview('table.layout', layout.id)}
                onMouseLeave={() => app.endPreview()}
                onClick={() => {
                  app.update({ popover: null })
                  app.run('table.layout', layout.id)
                  app.changeSettings({ tableLayout: layout.id })
                }}
              >
                <LayoutSample layout={layout} />
                {layout.name}
              </button>
              {isCustom && (
                <button
                  type="button"
                  class="tool remove"
                  title={`Hausstil «${layout.name}» löschen`}
                  aria-label={`Hausstil «${layout.name}» löschen`}
                  onClick={() =>
                    app.changeSettings({
                      customLayouts: customLayouts.filter(({ id }) => id !== layout.id),
                    })
                  }
                >
                  <Icon name="close" />
                </button>
              )}
            </div>
          )
        })}
      </div>
      <MenuItem app={app} id="table.saveLayout" />
    </div>
  )
}
