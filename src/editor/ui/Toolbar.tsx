import { CALLOUTS, createRule, RULES } from '../../editor-module/blocks/blocks'
import { FONT_SIZES, FONTS } from '../../editor-module/format/styles'
import type { App } from '../app'
import { alignmentOf, currentParagraphStyle, paragraphStyles } from '../commands/blocks'
import { ColorButton } from './ColorPicker'
import { CommandButton, MenuItem, Popover } from './controls'
import { EmojiPicker } from './EmojiPicker'

const firstFont = (family: string) =>
  (family.split(',')[0] ?? '').trim().replace(/^["']|["']$/g, '')

const toPoints = (size: string): string =>
  size.endsWith('px') ? `${Math.round(Number.parseFloat(size) * 7.5) / 10}pt` : size

/** Schrift an der Cursorstelle; ohne eigene Angabe gilt, was der Absatz zeigt. */
function shownFont(app: App): { font: string; size: string } {
  const { editor, settings } = app
  const styles = editor?.inlineFormat.styles ?? {}
  const [block] = editor?.blocks ?? []
  const computed = block ? getComputedStyle(block) : null
  return {
    font: firstFont(styles['font-family'] ?? computed?.fontFamily ?? settings.font),
    size: toPoints(styles['font-size'] ?? computed?.fontSize ?? settings.fontSize),
  }
}

/** Hauptleiste: die häufigsten Funktionen, immer am selben Ort. */
export function Toolbar({ app }: { app: App }) {
  const { editor } = app
  const { font, size } = shownFont(app)
  const style = editor && currentParagraphStyle(editor)
  const isDisabled = editor === null || app.view.mode === 'html'
  const button = (id: string) => <CommandButton app={app} id={id} />

  return (
    <div class="toolbar" role="toolbar" aria-label="Hauptleiste">
      <div class="group">
        {button('edit.undo')}
        {button('edit.redo')}
        <CommandButton
          app={app}
          id="format.painter"
          onDblClick={() => app.run('format.painter', 'lock')}
        />
      </div>
      <div class="group">
        <Popover
          app={app}
          id="style"
          title="Formatvorlage"
          class="style-select"
          disabled={isDisabled}
          text={paragraphStyles.find(({ id }) => id === style?.id)?.label ?? 'Eigenes'}
        >
          {() =>
            paragraphStyles.map(({ id, label, tag, style: css }) => (
              <MenuItem key={id} app={app} id={`style.${id}`}>
                <span
                  class="menu-label"
                  style={`${css ?? ''}; margin: 0; ${tag === 'p' ? '' : 'font-size: 1.2em;'}`}
                >
                  {label}
                </span>
              </MenuItem>
            ))
          }
        </Popover>
        <Popover
          app={app}
          id="font"
          title="Schriftart"
          class="font-select"
          disabled={isDisabled}
          text={font}
        >
          {() => (
            <>
              <MenuItem app={app} id="text.font" argument="">
                <span class="menu-label">Standard ({app.settings.font})</span>
              </MenuItem>
              {FONTS.map(({ name, stack, safe }) => (
                <MenuItem key={name} app={app} id="text.font" argument={stack}>
                  <span class="menu-label" style={{ fontFamily: stack }}>
                    {name}
                  </span>
                  {!safe && (
                    <small title="Fehlt auf manchen Geräten; dann gilt die Ersatzschrift">
                      mit Ersatz
                    </small>
                  )}
                </MenuItem>
              ))}
            </>
          )}
        </Popover>
        <Popover
          app={app}
          id="size"
          title="Schriftgrösse"
          class="size-select"
          disabled={isDisabled}
          text={size.replace('pt', '')}
        >
          {() => (
            <>
              <MenuItem app={app} id="text.size" argument="">
                <span class="menu-label">Standard ({app.settings.fontSize.replace('pt', '')})</span>
              </MenuItem>
              {FONT_SIZES.map((value) => (
                <MenuItem key={value} app={app} id="text.size" argument={value}>
                  <span class="menu-label">{value.replace('pt', '')}</span>
                </MenuItem>
              ))}
            </>
          )}
        </Popover>
      </div>
      <div class="group">
        {button('text.bold')}
        {button('text.italic')}
        {button('text.underline')}
        <ColorButton
          app={app}
          command="text.color"
          initial="#cf222e"
          noneLabel="Automatisch"
          current={() => app.editor?.inlineFormat.styles.color}
        />
        <ColorButton
          app={app}
          command="text.marker"
          initial="#fff2a8"
          noneLabel="Kein Marker"
          current={() => app.editor?.inlineFormat.styles['background-color']}
        />
      </div>
      <div class="group">
        <Popover
          app={app}
          id="align"
          title="Ausrichtung"
          icon={alignmentOf(editor)}
          disabled={isDisabled}
        >
          {() =>
            ['left', 'center', 'right', 'justify'].map((align) => (
              <MenuItem key={align} app={app} id={`align.${align}`} />
            ))
          }
        </Popover>
        {button('list.bullet')}
        {button('list.number')}
        {button('list.check')}
      </div>
      <div class="group">
        {button('table.insert')}
        {button('insert.link')}
        {button('insert.image')}
        <Popover app={app} id="insert" title="Einfügen" text="Einfügen" disabled={isDisabled}>
          {() => (
            <>
              <MenuItem app={app} id="insert.button" />
              <MenuItem app={app} id="block.code" />
              <MenuItem app={app} id="block.quote" />
              {app.services.findTime && <MenuItem app={app} id="insert.findTime" />}
              <div class="menu-title">Hinweis-Box</div>
              {CALLOUTS.map(({ id, name, icon, background, accent }) => (
                <MenuItem key={id} app={app} id={`callout.${id}`}>
                  <span
                    class="menu-label callout-sample"
                    style={{ background, borderLeft: `4px solid ${accent}` }}
                  >
                    {icon} {name}
                  </span>
                </MenuItem>
              ))}
              <div class="menu-title">Trennlinie</div>
              {RULES.map((rule) => (
                <MenuItem key={rule.id} app={app} id={`rule.${rule.id}`}>
                  <span
                    class="menu-label rule-sample"
                    title={rule.name}
                    style={createRule(rule, '7px 0px').getAttribute('style') ?? ''}
                  />
                </MenuItem>
              ))}
              <MenuItem app={app} id="rule.text" />
              <MenuItem app={app} id="insert.date" />
            </>
          )}
        </Popover>
        <Popover app={app} id="emoji" title="Emoji einfügen" icon="emoji" disabled={isDisabled}>
          {() => <EmojiPicker app={app} />}
        </Popover>
      </div>
      <div class="group end">
        {button('view.palette')}
        {button('view.preview')}
        {button('view.split')}
        {button('view.html')}
        {button('view.settings')}
      </div>
    </div>
  )
}
