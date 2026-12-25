import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { shortcutsOf } from '../../core/commands/registry'
import { formatShortcut } from '../../core/commands/shortcut'
import { formatDateTime } from '../../core/content/reply-header'
import {
  BUTTON_STYLES,
  type ButtonStyle,
  createButton,
  readButton,
} from '../../editor-module/blocks/blocks'
import type { Condition } from '../../editor-module/table/content'
import { captureLayout } from '../../editor-module/table/layouts'
import type { App, Dialog } from '../app'
import { LIGHT_COLORS } from '../commands/color-names'
import { completeUrl, currentLink, setButton, setLink } from '../commands/insert'
import { applyCondition, insertTable } from '../commands/tables'
import { CheckFindingList } from './CheckFindingList'
import { DiffView } from './DiffView'
import { useDraggable } from './drag-dialog'
import { Icon } from './Icon'
import { LayoutSample } from './LayoutGallery'
import { QuestionDialog } from './QuestionDialog'
import { SettingsTabs } from './SettingsTabs'

interface FormDialogProps {
  app: App
  title: string
  submitLabel?: string
  canSubmit?: boolean
  onSubmit?: () => void
  class?: string
  children: ComponentChildren
}

/** Modaler Dialog mit Formular: Enter bestätigt, Escape schliesst, der Text behält den Fokus. */
function FormDialog({
  app,
  title,
  submitLabel,
  canSubmit = true,
  onSubmit,
  class: className = '',
  children,
}: FormDialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  useDraggable(ref)
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    dialog?.querySelector<HTMLInputElement>('[data-autofocus]')?.select()
    return () => {
      dialog?.close()
      app.editor?.focus()
    }
  }, [app])
  const close = () => {
    app.endPreview()
    app.update({ dialog: null })
  }
  return (
    <dialog
      ref={ref}
      class={`question form ${className}`}
      aria-labelledby="dialog-title"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!canSubmit) return
          close()
          onSubmit?.()
        }}
      >
        <h1 id="dialog-title">{title}</h1>
        {children}
        <div class="answers">
          <button type="button" onClick={close}>
            {onSubmit ? 'Abbrechen' : 'Schliessen'}
          </button>
          {onSubmit && (
            <button type="submit" class="primary" disabled={!canSubmit}>
              {submitLabel ?? 'OK'}
            </button>
          )}
        </div>
      </form>
    </dialog>
  )
}

export function Dialogs({ app }: { app: App }) {
  const { dialog } = app.view
  if (!dialog) return null
  const isSending = app.purpose === 'send'
  const cancel = () => app.update({ dialog: null })
  switch (dialog.kind) {
    case 'table':
      return <TableDialog app={app} initial={dialog} />
    case 'link':
      return <LinkDialog app={app} />
    case 'button':
      return <ButtonDialog app={app} block={dialog.block} />
    case 'divider':
      return <DividerDialog app={app} />
    case 'condition':
      return <ConditionDialog app={app} />
    case 'layoutName':
      return <LayoutNameDialog app={app} />
    case 'settings':
      return (
        <FormDialog app={app} title="Einstellungen" class="wide">
          <SettingsTabs app={app} />
        </FormDialog>
      )
    case 'shortcuts':
      return <ShortcutsDialog app={app} />
    case 'recovery':
      return <RecoveryDialog app={app} />
    case 'findings':
      return <FindingsDialog app={app} dialog={dialog} />
    case 'conflict':
      return (
        <QuestionDialog
          title="Die Mail wurde inzwischen geändert"
          text={`Seit der Editor offen ist, wurde der Text im Thunderbird-Fenster geändert. Wenn du jetzt ${isSending ? 'sendest' : 'übernimmst'}, gehen diese Änderungen verloren.`}
          cancelLabel="Abbrechen"
          onCancel={cancel}
          answers={[
            {
              label: isSending ? 'Trotzdem senden' : 'Trotzdem übernehmen',
              onSelect: () => void app.confirmApply({ overwrite: true }),
            },
          ]}
        />
      )
    case 'sendCheck':
      return (
        <QuestionDialog
          title="Diese Mail kommt vielleicht nicht gut an"
          cancelLabel="Zurück zur Mail"
          onCancel={cancel}
          answers={[
            {
              label: 'Trotzdem senden',
              onSelect: () => void app.confirmApply({ isChecked: true }),
            },
          ]}
        >
          <CheckFindingList findings={dialog.findings} />
        </QuestionDialog>
      )
    case 'difference':
      return (
        <QuestionDialog
          title="Thunderbird hat deinen Text verändert"
          text="Die Mail ist noch nicht gesendet. Wenn du trotzdem sendest, geht sie so hinaus, wie sie jetzt in Thunderbird steht."
          class="difference"
          cancelLabel="Abbrechen"
          onCancel={cancel}
          answers={[{ label: 'Trotzdem senden', onSelect: () => void app.sendAsIs() }]}
        >
          <DiffView
            before={dialog.expected}
            after={dialog.actual}
            beforeLabel="So hast du es geschrieben"
            afterLabel="So steht es in Thunderbird"
          />
        </QuestionDialog>
      )
    case 'incomplete':
      return (
        <QuestionDialog
          title="Editor trotzdem schliessen?"
          text="Dein letzter Stand liess sich nicht ins Thunderbird-Fenster übertragen. Wenn du jetzt schliesst, geht er verloren."
          cancelLabel="Weiter bearbeiten"
          onCancel={cancel}
          answers={[
            {
              label: 'Trotzdem schliessen',
              onSelect: () => void app.services.continueInCompose?.(),
            },
          ]}
        />
      )
    case 'close':
      if (isSending) {
        return (
          <QuestionDialog
            title="Entwurf speichern?"
            text={
              app.draft
                ? 'Seit dem letzten Entwurf hast du die Mail geändert.'
                : 'Deine Mail ist noch nicht gesendet und nirgends gespeichert.'
            }
            cancelLabel="Weiterschreiben"
            onCancel={cancel}
            answers={[
              { label: 'Verwerfen', onSelect: () => void app.discard(dialog.isQuitting) },
              {
                label: 'Entwurf speichern',
                onSelect: () => void app.saveDraftAndClose(dialog.isQuitting),
                isPrimary: true,
              },
            ]}
          />
        )
      }
      return (
        <QuestionDialog
          title="Änderungen übernehmen?"
          text="Du hast den Text geändert, aber noch nicht in die Mail übernommen."
          cancelLabel="Weiter bearbeiten"
          onCancel={() => app.update({ dialog: null })}
          answers={[
            { label: 'Verwerfen', onSelect: () => app.services.closeWindow() },
            { label: 'Übernehmen', onSelect: () => void app.apply(), isPrimary: true },
          ]}
        />
      )
    case 'composeClosed':
      return (
        <QuestionDialog
          title="Das Thunderbird-Fenster ist geschlossen"
          text="Dein Text wurde noch nicht übernommen. Du kannst ihn in einer neuen Mail weiterverwenden."
          cancelLabel="Hier weiter bearbeiten"
          onCancel={() => app.update({ dialog: null })}
          answers={[
            { label: 'Verwerfen', onSelect: () => app.services.closeWindow() },
            {
              label: 'Als neue Mail öffnen',
              onSelect: () => void app.services.openAsNewMail(app.finalHtml()),
              isPrimary: true,
            },
          ]}
        />
      )
  }
}

function Stepper({
  label,
  value,
  max,
  onChange,
}: {
  label: string
  value: number
  max: number
  onChange: (value: number) => void
}) {
  const set = (next: number) => onChange(Math.max(1, Math.min(max, next || 1)))
  return (
    <div class="stepper">
      <span>{label}</span>
      <button type="button" aria-label={`Weniger ${label}`} onClick={() => set(value - 1)}>
        <Icon name="minus" />
      </button>
      <input
        type="number"
        min={1}
        max={max}
        value={value}
        aria-label={label}
        data-autofocus={label === 'Spalten' ? '' : undefined}
        onInput={(event) => set(event.currentTarget.valueAsNumber)}
      />
      <button type="button" aria-label={`Mehr ${label}`} onClick={() => set(value + 1)}>
        <Icon name="plus" />
      </button>
    </div>
  )
}

function TableDialog({ app, initial }: { app: App; initial: { rows: number; cols: number } }) {
  const [rows, setRows] = useState(initial.rows)
  const [cols, setCols] = useState(initial.cols)
  const [header, setHeader] = useState(true)
  const layout = app.tableLayout
  return (
    <FormDialog
      app={app}
      title="Tabelle einfügen"
      submitLabel="Einfügen"
      onSubmit={() => insertTable(app, rows, cols, header)}
    >
      <div class="columns">
        <div>
          <Stepper label="Spalten" value={cols} max={20} onChange={setCols} />
          <Stepper label="Zeilen" value={rows} max={100} onChange={setRows} />
          <label class="check">
            <input
              type="checkbox"
              checked={header}
              onChange={(event) => setHeader(event.currentTarget.checked)}
            />
            Kopfzeile
          </label>
        </div>
        <div class="table-sample" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
          {Array.from({ length: Math.min(rows, 12) * cols }, (_, index) => {
            const row = Math.floor(index / cols)
            const isHeader = header && row === 0
            return (
              <span
                key={index}
                style={{
                  background: isHeader
                    ? layout.header.background || '#dde3ea'
                    : layout.rows[(row - (header ? 1 : 0)) % 2] || '#ffffff',
                }}
              />
            )
          })}
        </div>
      </div>
      <div class="menu-title">Layout</div>
      <div class="layouts">
        {app.layouts.map((entry) => (
          <button
            key={entry.id}
            type="button"
            class={entry === layout ? 'layout active' : 'layout'}
            onClick={() => app.changeSettings({ tableLayout: entry.id })}
          >
            <LayoutSample layout={entry} />
            {entry.name}
          </button>
        ))}
      </div>
    </FormDialog>
  )
}

function LinkDialog({ app }: { app: App }) {
  const existing = currentLink(app)
  const selected = app.editor?.selectedTexts().length ? String(document.getSelection() ?? '') : ''
  const [text, setText] = useState((existing?.textContent ?? selected).trim())
  const [url, setUrl] = useState(existing?.getAttribute('href') ?? (completeUrl(selected) || ''))
  const complete = completeUrl(url)
  return (
    <FormDialog
      app={app}
      title={existing ? 'Link bearbeiten' : 'Link einfügen'}
      submitLabel={existing ? 'Ändern' : 'Einfügen'}
      canSubmit={complete !== null}
      onSubmit={() => complete && setLink(app, complete, text.trim())}
    >
      <label class="row">
        Adresse
        <input
          type="text"
          value={url}
          data-autofocus
          placeholder="https://… oder name@firma.ch"
          onInput={(event) => setUrl(event.currentTarget.value)}
        />
      </label>
      <label class="row">
        Text
        <input
          type="text"
          value={text}
          placeholder="Angezeigter Text"
          onInput={(event) => setText(event.currentTarget.value)}
        />
      </label>
      <p class="hint">
        {url && !complete
          ? 'Das ist keine gültige Adresse.'
          : complete && complete !== url
            ? `Wird zu ${complete}`
            : 'Geprüft wird nur, wenn du auf «Im Browser öffnen» klickst.'}
      </p>
      <button
        type="button"
        class="link-check"
        disabled={!complete}
        onClick={() => complete && app.services.openLink(complete)}
      >
        Im Browser öffnen und prüfen
      </button>
    </FormDialog>
  )
}

function ButtonDialog({ app, block }: { app: App; block: HTMLElement | null }) {
  const existing = block && readButton(block)
  const [text, setText] = useState(existing?.text ?? '')
  const [url, setUrl] = useState(existing?.url ?? '')
  const [style, setStyle] = useState<ButtonStyle>(
    existing?.style ?? (BUTTON_STYLES[0] as ButtonStyle),
  )
  const [align, setAlign] = useState(block?.getAttribute('align') ?? 'left')
  const sampleRef = useRef<HTMLDivElement>(null)
  const complete = completeUrl(url)
  useEffect(() => {
    const sample = createButton(text || 'Button', 'about:blank', style)
    if (align !== 'left') sample.setAttribute('align', align)
    sampleRef.current?.replaceChildren(sample)
  }, [text, style, align])
  return (
    <FormDialog
      app={app}
      title={existing ? 'Button bearbeiten' : 'Button einfügen'}
      submitLabel={existing ? 'Ändern' : 'Einfügen'}
      canSubmit={complete !== null && text.trim() !== ''}
      onSubmit={() => complete && setButton(app, block, text.trim(), complete, style, align)}
    >
      <label class="row">
        Text
        <input
          type="text"
          value={text}
          data-autofocus
          placeholder="z. B. Termin bestätigen"
          onInput={(event) => setText(event.currentTarget.value)}
        />
      </label>
      <label class="row">
        Adresse
        <input
          type="text"
          value={url}
          placeholder="https://…"
          onInput={(event) => setUrl(event.currentTarget.value)}
        />
      </label>
      <div class="row">
        Stil
        <div class="choices">
          {BUTTON_STYLES.map((entry) => (
            <button
              key={entry.id}
              type="button"
              class={entry === style ? 'choice active' : 'choice'}
              style={{
                background: entry.background,
                color: entry.color,
                borderColor: entry.border,
              }}
              onClick={() => setStyle(entry)}
            >
              {entry.name}
            </button>
          ))}
        </div>
      </div>
      <label class="row">
        Platz
        <select value={align} onChange={(event) => setAlign(event.currentTarget.value)}>
          <option value="left">Links</option>
          <option value="center">Mitte</option>
          <option value="right">Rechts</option>
        </select>
      </label>
      <div class="sample paper" ref={sampleRef} />
    </FormDialog>
  )
}

function DividerDialog({ app }: { app: App }) {
  const [text, setText] = useState('')
  return (
    <FormDialog
      app={app}
      title="Trennlinie mit Text"
      submitLabel="Einfügen"
      canSubmit={text.trim() !== ''}
      onSubmit={() => app.run('rule.text', text.trim())}
    >
      <label class="row">
        Text
        <input
          type="text"
          value={text}
          data-autofocus
          onInput={(event) => setText(event.currentTarget.value)}
        />
      </label>
    </FormDialog>
  )
}

const CONDITIONS: { kind: Condition['kind']; label: string; hasValue: boolean }[] = [
  { kind: 'contains', label: 'Text enthält', hasValue: true },
  { kind: 'equals', label: 'ist genau', hasValue: true },
  { kind: 'greater', label: 'Zahl ist grösser als', hasValue: true },
  { kind: 'less', label: 'Zahl ist kleiner als', hasValue: true },
  { kind: 'negative', label: 'Zahl ist negativ', hasValue: false },
  { kind: 'empty', label: 'Zelle ist leer', hasValue: false },
  { kind: 'duplicate', label: 'Wert kommt mehrfach vor', hasValue: false },
]

function ConditionDialog({ app }: { app: App }) {
  const [kind, setKind] = useState<Condition['kind']>('contains')
  const [value, setValue] = useState('')
  const [color, setColor] = useState('#ffd7d5')
  const [count, setCount] = useState(0)
  const hasValue = CONDITIONS.find((entry) => entry.kind === kind)?.hasValue === true
  useEffect(() => {
    setCount(applyCondition(app, { kind, value }, color, true))
    return () => app.endPreview()
  }, [app, kind, value, color])
  return (
    <FormDialog
      app={app}
      title="Bedingte Formatierung"
      submitLabel="Einfärben"
      canSubmit={count > 0}
      onSubmit={() => applyCondition(app, { kind, value }, color)}
    >
      <p class="hint">
        Färbt {(app.table?.cells.length ?? 0) > 1 ? 'in den markierten Zellen' : 'in dieser Spalte'}{' '}
        jede Zelle ein, auf die die Regel zutrifft.
      </p>
      <label class="row">
        Regel
        <select
          value={kind}
          onChange={(event) => setKind(event.currentTarget.value as Condition['kind'])}
        >
          {CONDITIONS.map((entry) => (
            <option key={entry.kind} value={entry.kind}>
              {entry.label}
            </option>
          ))}
        </select>
      </label>
      {hasValue && (
        <label class="row">
          Wert
          <input
            type="text"
            value={value}
            data-autofocus
            onInput={(event) => setValue(event.currentTarget.value)}
          />
        </label>
      )}
      <div class="row">
        Farbe
        <div class="swatches">
          {LIGHT_COLORS.map(({ name, value: hex }) => (
            <button
              key={hex}
              type="button"
              class={hex === color ? 'swatch active' : 'swatch'}
              style={{ backgroundColor: hex }}
              title={name}
              aria-label={name}
              onClick={() => setColor(hex)}
            />
          ))}
        </div>
      </div>
      <p class="hint">{count === 1 ? '1 Zelle passt.' : `${count} Zellen passen.`}</p>
    </FormDialog>
  )
}

function LayoutNameDialog({ app }: { app: App }) {
  const [name, setName] = useState('')
  return (
    <FormDialog
      app={app}
      title="Als Hausstil speichern"
      submitLabel="Speichern"
      canSubmit={name.trim() !== '' && app.table !== null}
      onSubmit={() => {
        const { table, settings } = app
        if (!table) return
        const layout = captureLayout(table.table, `own-${Date.now()}`, name.trim())
        app.changeSettings({
          customLayouts: [
            ...settings.customLayouts.filter((entry) => entry.name !== layout.name),
            layout,
          ],
          tableLayout: layout.id,
        })
        app.showMessage(`Hausstil «${layout.name}» gespeichert.`)
      }}
    >
      <p class="hint">Merkt sich Farben und Linien der aktuellen Tabelle.</p>
      <label class="row">
        Name
        <input
          type="text"
          value={name}
          data-autofocus
          maxLength={40}
          onInput={(event) => setName(event.currentTarget.value)}
        />
      </label>
    </FormDialog>
  )
}

function ShortcutsDialog({ app }: { app: App }) {
  const commands = app.commands.all().filter((command) => {
    // «Übernehmen» und «Senden» schliessen sich aus: nur zeigen, was es hier gibt
    const isOffered = !command.id.startsWith('file.') || (command.isEnabled?.(app) ?? true)
    return isOffered && shortcutsOf(command).length > 0
  })
  return (
    <FormDialog app={app} title="Tastenkürzel" class="wide">
      <ul class="shortcuts">
        {commands.map((command) => (
          <li key={command.id}>
            <span>{command.label}</span>
            <span>
              {shortcutsOf(command).map((shortcut) => (
                <kbd key={shortcut}>{formatShortcut(shortcut)}</kbd>
              ))}
            </span>
          </li>
        ))}
        <li>
          <span>In Tabellen: nächste / vorherige Zelle</span>
          <span>
            <kbd>Tab</kbd>
            <kbd>Umschalt+Tab</kbd>
          </span>
        </li>
        <li>
          <span>In Tabellen: Zelle markieren, bewegen, bearbeiten</span>
          <span>
            <kbd>Esc</kbd>
            <kbd>Pfeiltasten</kbd>
            <kbd>F2</kbd>
          </span>
        </li>
      </ul>
    </FormDialog>
  )
}

function RecoveryDialog({ app }: { app: App }) {
  return (
    <FormDialog app={app} title="Gesicherte Texte" class="wide">
      {app.snapshots.length === 0 && <p>Keine Texte mehr vorhanden.</p>}
      <ul class="recovery">
        {app.snapshots.map(({ id, savedAt, subject, preview, html }) => (
          <li key={id}>
            <div>
              <strong>{subject || 'Ohne Betreff'}</strong>{' '}
              <time>{formatDateTime(new Date(savedAt))}</time>
              <p>{preview || 'Kein Text'}</p>
            </div>
            <button
              type="button"
              class="primary"
              onClick={() => {
                app.update({ dialog: null })
                app.replaceContent(html, 'recover')
                app.discardSnapshot(id)
              }}
            >
              Hier einsetzen
            </button>
            <button type="button" onClick={() => app.discardSnapshot(id)}>
              Löschen
            </button>
          </li>
        ))}
      </ul>
      <p class="hint">
        «Hier einsetzen» ersetzt den Text in diesem Fenster; Rückgängig holt ihn zurück.
      </p>
    </FormDialog>
  )
}

function FindingsDialog({
  app,
  dialog: { findings },
}: {
  app: App
  dialog: Extract<Dialog, { kind: 'findings' }>
}) {
  const [selected, setSelected] = useState(
    () => new Set(findings.filter((finding) => finding.selected).map(({ id }) => id)),
  )
  const toggle = (id: number) => {
    const next = new Set(selected)
    if (!next.delete(id)) next.add(id)
    setSelected(next)
  }
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const element = ref.current
    element?.showModal()
    return () => element?.close()
  }, [])
  const cancel = () => app.update({ dialog: null })
  return (
    <dialog
      ref={ref}
      class="question form wide"
      aria-labelledby="dialog-title"
      onCancel={(event) => {
        event.preventDefault()
        cancel()
      }}
    >
      <h1 id="dialog-title">Das HTML enthält heikle Stellen</h1>
      <p>Angehakte Stellen werden bereinigt, die anderen bleiben, wie sie sind.</p>
      <ul class="findings">
        {findings.map(({ id, text, detail, action }) => (
          <li key={id}>
            <label class="check">
              <input type="checkbox" checked={selected.has(id)} onChange={() => toggle(id)} />
              <span>
                {text} – {action}
                <code>{detail}</code>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div class="answers">
        <button type="button" onClick={cancel}>
          Abbrechen
        </button>
        <button type="button" class="primary" onClick={() => void app.applyFindings(selected)}>
          Übernehmen
        </button>
      </div>
    </dialog>
  )
}
