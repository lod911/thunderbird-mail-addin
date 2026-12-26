import { Fragment } from 'preact'
import type { SiblingField, SiblingSettings } from '../../core/settings/siblings'

interface Props {
  group: SiblingSettings
  /** Ändert das Feld beim Add-in, dem es gehört */
  onChange: (key: string, value: string | boolean) => void
}

function Field({ field, onChange }: { field: SiblingField; onChange: Props['onChange'] }) {
  const set = (value: string | boolean) => onChange(field.key, value)
  if (field.kind === 'check') {
    return (
      <label class="check">
        <input
          type="checkbox"
          checked={field.value}
          disabled={field.disabled}
          onChange={(event) => set(event.currentTarget.checked)}
        />
        {field.label}
      </label>
    )
  }
  if (field.kind === 'color') {
    return (
      <div class="row">
        <label class="color-field">
          {field.label}
          <input
            type="color"
            value={field.value || '#000000'}
            disabled={field.disabled}
            // `change` kommt erst, wenn die Wahl steht: nicht bei jeder Bewegung fragen
            onChange={(event) => set(event.currentTarget.value)}
          />
        </label>
        {field.value === '' ? (
          <span class="hint">Vorgabe</span>
        ) : (
          <button type="button" disabled={field.disabled} onClick={() => set('')}>
            Vorgabe
          </button>
        )}
      </div>
    )
  }
  return (
    <label class="row">
      {field.label}
      <select
        value={field.value}
        disabled={field.disabled}
        onChange={(event) => set(event.currentTarget.value)}
      >
        {field.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

/** Die Einstellungen eines anderen Linus-Add-ins, so wie es sie selbst beschreibt. */
export function SiblingSettingsView({ group, onChange }: Props) {
  return (
    <div class="settings">
      {group.sections.map((section) => (
        <Fragment key={section.id}>
          <h2>{section.title}</h2>
          {section.fields.map((field) => (
            <Fragment key={field.key}>
              <Field field={field} onChange={onChange} />
              {field.hint && <p class="hint">{field.hint}</p>}
            </Fragment>
          ))}
        </Fragment>
      ))}
      <p class="hint">Diese Einstellungen gehören zu {group.name} und werden dort gespeichert.</p>
    </div>
  )
}
