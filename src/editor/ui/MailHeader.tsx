import type { ComponentChildren, TargetedKeyboardEvent } from 'preact'
import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { MailOptions } from '../../core/content/mail-options'
import {
  type AddressRecipient,
  formatRecipient,
  isSameRecipient,
  isValidEmail,
  parseRecipients,
} from '../../core/recipients/parse-recipients'
import type { Recipient } from '../../core/recipients/recipient'
import { Icon } from './Icon'
import type { RecipientEntry, RecipientEntryProps } from './recipient-entry'
import './mail-header.css'

export interface MailHeaderFields extends MailOptions {
  identityId: string
  to: Recipient[]
  cc: Recipient[]
  bcc: Recipient[]
  subject: string
}

export interface MailHeaderIdentity {
  id: string
  label: string
}

export interface MailHeaderProps {
  fields: MailHeaderFields
  identities: readonly MailHeaderIdentity[]
  /** Nur die geänderten Felder */
  onChange(patch: Partial<MailHeaderFields>): void
  /** Textfeld für neue Empfänger; ohne Angabe eines ohne Vorschläge */
  Entry?: RecipientEntry
  /** Cursor beim Öffnen ins Feld «An» */
  focusTo?: boolean
  /** Erhält eine Funktion, die Getipptes auch ohne Verlassen des Felds einträgt */
  commitRef?: { current: (() => void) | null }
  /** Menü «Optionen», rechts neben dem Absender */
  optionsMenu?: ComponentChildren
  /** Knöpfe neben dem Betreff */
  actions?: ComponentChildren
  /** Weitere Zeilen unter dem Betreff */
  children?: ComponentChildren
}

const OPTIONAL_ROWS = [
  { field: 'cc', label: 'Cc' },
  { field: 'bcc', label: 'Bcc' },
] as const

/** Absender, Empfänger und Betreff der Mail. Kennt weder Thunderbird noch den übrigen Editor. */
export function MailHeader({
  fields,
  identities,
  onChange,
  Entry = PlainRecipientEntry,
  focusTo,
  commitRef,
  optionsMenu,
  actions,
  children,
}: MailHeaderProps) {
  const id = useId()
  const commits = useRef(new Set<() => void>()).current
  useLayoutEffect(() => {
    if (!commitRef) return
    commitRef.current = () => {
      for (const commit of commits) commit()
    }
    return () => {
      commitRef.current = null
    }
  }, [commitRef, commits])
  const [opened, setOpened] = useState<'cc' | 'bcc' | null>(null)
  // Einmal sichtbar bleibt sichtbar: Sonst verschwände das Feld, während man darin den letzten
  // Eintrag bearbeitet
  const visible = useRef(new Set<'cc' | 'bcc'>()).current
  if (opened) visible.add(opened)
  for (const { field } of OPTIONAL_ROWS) if (fields[field].length > 0) visible.add(field)

  const existing = [...fields.to, ...fields.cc, ...fields.bcc]
  const hidden = OPTIONAL_ROWS.filter(({ field }) => !visible.has(field))

  return (
    <section class="mail-header" aria-label="Kopfbereich der Mail">
      <div class="mail-header-row">
        <label for={`${id}-identity`}>Absender</label>
        <select
          id={`${id}-identity`}
          value={fields.identityId}
          onChange={(event) => onChange({ identityId: event.currentTarget.value })}
        >
          {identities.map((identity) => (
            <option key={identity.id} value={identity.id}>
              {identity.label}
            </option>
          ))}
        </select>
        {optionsMenu}
      </div>
      <div class="mail-header-row">
        <RecipientField
          id={`${id}-to`}
          label="An"
          recipients={fields.to}
          existing={existing}
          onChange={(to) => onChange({ to })}
          Entry={Entry}
          commits={commits}
          focusOnMount={focusTo}
        />
        {hidden.length > 0 && (
          <div class="mail-header-more">
            {hidden.map(({ field, label }) => (
              <button
                key={field}
                type="button"
                title={`Feld ${label} anzeigen`}
                onClick={() => setOpened(field)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      {OPTIONAL_ROWS.filter(({ field }) => visible.has(field)).map(({ field, label }) => (
        <div class="mail-header-row" key={field}>
          <RecipientField
            id={`${id}-${field}`}
            label={label}
            recipients={fields[field]}
            existing={existing}
            onChange={(recipients) => onChange({ [field]: recipients })}
            Entry={Entry}
            commits={commits}
            focusOnMount={opened === field}
          />
        </div>
      ))}
      <div class="mail-header-row">
        <label for={`${id}-subject`}>Betreff</label>
        <input
          id={`${id}-subject`}
          type="text"
          autocomplete="off"
          value={fields.subject}
          onInput={(event) => onChange({ subject: event.currentTarget.value })}
        />
        {actions && <div class="mail-header-actions">{actions}</div>}
      </div>
      {children}
    </section>
  )
}

interface RecipientFieldProps {
  id: string
  label: string
  recipients: Recipient[]
  existing: readonly Recipient[]
  onChange(recipients: Recipient[]): void
  Entry: RecipientEntry
  /** Hier meldet das Feld seine Funktion zum Eintragen an */
  commits: Set<() => void>
  focusOnMount?: boolean
}

function RecipientField({
  id,
  label,
  recipients,
  existing,
  onChange,
  Entry,
  commits,
  focusOnMount,
}: RecipientFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const [text, showText] = useState('')
  // Verlassen des Felds und Klick auf «entfernen» können vor dem nächsten Neuzeichnen
  // aufeinanderfolgen; beide müssen den neusten Stand sehen, sonst geht ein Empfänger verloren.
  const latestText = useRef('')
  const latest = useRef({ prop: recipients, value: recipients })
  if (latest.current.prop !== recipients) latest.current = { prop: recipients, value: recipients }

  useLayoutEffect(() => {
    if (focusOnMount) inputRef.current?.focus()
  }, [focusOnMount])

  const setText = (value: string) => {
    latestText.current = value
    showText(value)
  }

  const update = (kept: Recipient[], added: Recipient[] = []) => {
    const next = [...kept]
    for (const recipient of added) {
      if (!next.some((other) => isSameRecipient(other, recipient))) next.push(recipient)
    }
    const { value } = latest.current
    if (next.length === value.length && next.every((entry, index) => entry === value[index])) return
    latest.current.value = next
    onChange(next)
  }

  const commitText = () => {
    const added = parseRecipients(latestText.current)
    setText('')
    update(latest.current.value, added)
  }

  useLayoutEffect(() => {
    commits.add(commitText)
    return () => {
      commits.delete(commitText)
    }
  })

  const without = (recipient: Recipient) =>
    latest.current.value.filter((other) => other !== recipient)

  const edit = (recipient: AddressRecipient) => {
    update(without(recipient), parseRecipients(latestText.current))
    setText(formatRecipient(recipient))
    inputRef.current?.focus()
  }

  const chips = () => [
    ...(listRef.current?.querySelectorAll<HTMLButtonElement>('.recipient-name') ?? []),
  ]

  const onEntryKeyDown = (event: KeyboardEvent) => {
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
    const caret = inputRef.current?.selectionStart ?? latestText.current.length
    const isAtStart = caret === 0 && (inputRef.current?.selectionEnd ?? 0) === 0
    switch (event.key) {
      case 'Enter':
        event.preventDefault()
        commitText()
        break
      case 'Tab':
        commitText()
        break
      case ',':
      case ';':
        if (hasOpenQuote(latestText.current.slice(0, caret))) break
        event.preventDefault()
        commitText()
        break
      case 'Backspace':
        // Gehalten löscht die Rücktaste nur den Text, nicht gleich alle Empfänger dahinter
        if (latestText.current === '' && !event.repeat) update(latest.current.value.slice(0, -1))
        break
      case 'ArrowLeft':
        if (isAtStart && !event.shiftKey) chips().at(-1)?.focus()
        break
    }
  }

  const onPaste = (event: ClipboardEvent) => {
    const pasted = parseRecipients(event.clipboardData?.getData('text/plain') ?? '')
    // Einzelnes lässt sich im Textfeld noch ergänzen
    if (pasted.length < 2 || !pasted.some(({ email }) => isValidEmail(email))) return
    event.preventDefault()
    update(latest.current.value, pasted)
  }

  const onBlur = (event: FocusEvent) => {
    // Beim Wechsel in ein anderes Fenster bleibt das Feld das aktive Element: Man will vielleicht
    // nur eine Adresse kopieren
    if (event.target !== document.activeElement) commitText()
  }

  const onChipKeyDown = (
    event: TargetedKeyboardEvent<HTMLButtonElement>,
    recipient: Recipient,
  ): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const all = chips()
    const index = all.indexOf(event.currentTarget)
    switch (event.key) {
      case 'ArrowLeft':
        all[index - 1]?.focus()
        break
      case 'ArrowRight':
        ;(all[index + 1] ?? inputRef.current)?.focus()
        break
      case 'Delete':
      case 'Backspace':
        if (event.repeat) break
        ;(all[index + 1] ?? all[index - 1] ?? inputRef.current)?.focus()
        update(without(recipient))
        break
      default:
        return
    }
    event.preventDefault()
  }

  const keys = keysOf(recipients)
  return (
    <>
      <label for={id}>{label}</label>
      {/* tabIndex: Firefox macht scrollende Bereiche sonst zu einem zusätzlichen Halt */}
      <div class="recipients" tabIndex={-1}>
        {recipients.length > 0 && (
          <ul ref={listRef} aria-label={`Empfänger ${label}`}>
            {recipients.map((recipient, index) => (
              <RecipientChip
                key={keys[index]}
                recipient={recipient}
                isTabStop={index === recipients.length - 1}
                onEdit={() => {
                  if (recipient.kind === 'address') edit(recipient)
                }}
                onRemove={() => {
                  update(without(recipient))
                  inputRef.current?.focus()
                }}
                onKeyDown={(event) => onChipKeyDown(event, recipient)}
              />
            ))}
          </ul>
        )}
        <div class="recipient-entry">
          <Entry
            id={id}
            label={label}
            value={text}
            existing={existing}
            inputRef={inputRef}
            onInput={setText}
            onPick={(recipient) => {
              setText('')
              update(latest.current.value, [recipient])
            }}
            onKeyDown={onEntryKeyDown}
            onPaste={onPaste}
            onBlur={onBlur}
          />
        </div>
      </div>
    </>
  )
}

interface RecipientChipProps {
  recipient: Recipient
  /** Nur einer je Feld: Sonst bräuchte es bei vielen Empfängern ebenso viele Tabs zum Betreff */
  isTabStop: boolean
  onEdit(): void
  onRemove(): void
  onKeyDown(event: TargetedKeyboardEvent<HTMLButtonElement>): void
}

function RecipientChip({ recipient, isTabStop, onEdit, onRemove, onKeyDown }: RecipientChipProps) {
  const isList = recipient.kind === 'mailingList'
  const isInvalid = !isList && !isValidEmail(recipient.email)
  const label = isList ? recipient.name : recipient.name || recipient.email
  const address = isList ? recipient.name : formatRecipient(recipient)
  // Gezeigt wird die ganze Angabe «Name <adresse>»; die Adresse steht etwas zurückhaltender da
  const cut = !isList && recipient.name ? address.lastIndexOf(' <') : -1
  const shownName = cut === -1 ? address : address.slice(0, cut)
  const shownAddress = cut === -1 ? '' : address.slice(cut)
  const kind = isList ? 'Verteilerliste' : isInvalid ? 'ungültige Adresse' : null
  const tooltip = isList ? 'Verteilerliste: ' : isInvalid ? 'Ungültige Adresse: ' : ''

  return (
    <li class={isInvalid ? 'recipient invalid' : 'recipient'}>
      <button
        type="button"
        class="recipient-name"
        title={tooltip + address}
        aria-label={kind ? `${label}, ${kind}` : address}
        aria-keyshortcuts={isList ? 'Delete' : 'Enter Delete'}
        tabIndex={isTabStop ? 0 : -1}
        onDblClick={onEdit}
        onClick={(event) => {
          // detail 0: mit Enter oder Leertaste ausgelöst; ein einfacher Mausklick wählt nur aus
          if (event.detail === 0) onEdit()
        }}
        onKeyDown={onKeyDown}
      >
        {isInvalid && (
          <span class="recipient-mark">
            <Icon name="warning" />
          </span>
        )}
        {isList && <span class="recipient-kind">Liste</span>}
        <span class="recipient-label">
          {shownName}
          {shownAddress && <span class="recipient-address">{shownAddress}</span>}
        </span>
      </button>
      <button
        type="button"
        class="recipient-remove"
        title="Entfernen"
        aria-label={`${label} entfernen`}
        tabIndex={-1}
        onClick={onRemove}
      >
        <Icon name="close" />
      </button>
    </li>
  )
}

function PlainRecipientEntry({
  id,
  value,
  inputRef,
  onInput,
  onKeyDown,
  onPaste,
  onBlur,
}: RecipientEntryProps) {
  return (
    <input
      id={id}
      ref={inputRef}
      type="text"
      autocomplete="off"
      spellcheck={false}
      value={value}
      onInput={(event) => onInput(event.currentTarget.value)}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onBlur={onBlur}
    />
  )
}

function hasOpenQuote(text: string): boolean {
  const quotes = text.replace(/\\./g, '').match(/"/g) ?? []
  return quotes.length % 2 === 1
}

/** Eine Mail kann dieselbe Adresse mehrfach enthalten; Preact braucht trotzdem eindeutige Schlüssel. */
function keysOf(recipients: readonly Recipient[]): string[] {
  const seen = new Map<string, number>()
  return recipients.map((recipient) => {
    const base = recipient.kind === 'address' ? recipient.email : `list ${recipient.id}`
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    return `${base} ${count}`
  })
}
