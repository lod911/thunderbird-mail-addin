import { render } from 'preact'
import { useState } from 'preact/hooks'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { DEFAULT_MAIL_OPTIONS } from '../../core/content/mail-options'
import type { Recipient } from '../../core/recipients/recipient'
import '../editor.css'
import { MailHeader, type MailHeaderFields } from './MailHeader'
import type { RecipientEntry } from './recipient-entry'

const ANNA: Recipient = { kind: 'address', name: 'Anna Muster', email: 'anna@example.com' }
const BEAT: Recipient = { kind: 'address', name: '', email: 'beat@example.com' }
const INVALID: Recipient = { kind: 'address', name: '', email: 'carla@' }
const TEAM: Recipient = { kind: 'mailingList', id: 'l1', name: 'Team' }

const IDENTITIES = [
  { id: 'id1', label: 'Ich <ich@example.com>' },
  { id: 'id2', label: 'Info <info@example.com>' },
]

let root: HTMLElement
let fields: MailHeaderFields

function mount(initial: Partial<MailHeaderFields> = {}, Entry?: RecipientEntry) {
  const onChange = vi.fn()
  function Host() {
    const [state, setState] = useState<MailHeaderFields>({
      identityId: 'id1',
      to: [],
      cc: [],
      bcc: [],
      subject: '',
      ...DEFAULT_MAIL_OPTIONS,
      ...initial,
    })
    fields = state
    return (
      <MailHeader
        fields={state}
        identities={IDENTITIES}
        onChange={(patch) => {
          onChange(patch)
          setState((previous) => ({ ...previous, ...patch }))
        }}
        Entry={Entry}
      />
    )
  }
  root = document.createElement('div')
  document.body.append(root)
  render(<Host />, root)
  return { onChange }
}

afterEach(() => {
  render(null, root)
  root.remove()
})

function control(label: string): HTMLInputElement {
  const found = [...root.querySelectorAll('label')].find((l) => l.textContent === label)?.control
  if (!found) throw new Error(`Feld «${label}» fehlt`)
  return found as HTMLInputElement
}
const hasField = (label: string) =>
  [...root.querySelectorAll('label')].some((l) => l.textContent === label)

function button(name: string): HTMLButtonElement {
  const found = [...root.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  )
  if (!found) throw new Error(`Knopf «${name}» fehlt`)
  return found
}

async function type(label: string, keys: string) {
  await userEvent.click(control(label))
  await userEvent.keyboard(keys)
}

/** Echte Tasten: Nur so reicht Firefox die Zwischenablage durch. */
async function paste(text: string) {
  const provide = (event: ClipboardEvent) => {
    event.clipboardData?.setData('text/plain', text)
    event.preventDefault()
  }
  document.addEventListener('copy', provide, { once: true })
  await userEvent.keyboard('{Control>}c{/Control}{Control>}v{/Control}')
  document.removeEventListener('copy', provide)
}

describe('MailHeader', () => {
  it('zeigt Absender, Empfänger und Betreff', () => {
    mount({ identityId: 'id2', to: [ANNA, BEAT], subject: 'Hallo' })

    expect(control('Absender').value).toBe('id2')
    // Name und Adresse stehen da, nicht nur der Name (S9.12)
    expect(button('Anna Muster <anna@example.com>').textContent).toBe(
      'Anna Muster <anna@example.com>',
    )
    expect(button('Anna Muster <anna@example.com>').title).toBe('Anna Muster <anna@example.com>')
    expect(button('beat@example.com').textContent).toBe('beat@example.com')
    expect(button('beat@example.com').title).toBe('beat@example.com')
    expect(control('Betreff').value).toBe('Hallo')
  })

  it('meldet Absenderwechsel und Betreff', async () => {
    const { onChange } = mount()

    await userEvent.selectOptions(control('Absender'), 'id2')
    await type('Betreff', 'Hi')

    expect(onChange.mock.calls).toEqual([
      [{ identityId: 'id2' }],
      [{ subject: 'H' }],
      [{ subject: 'Hi' }],
    ])
  })

  describe('Cc und Bcc', () => {
    it('erscheinen erst auf Knopfdruck, mit dem Cursor im neuen Feld', async () => {
      mount()
      expect(hasField('Cc')).toBe(false)
      expect(hasField('Bcc')).toBe(false)

      await userEvent.click(button('Bcc'))
      expect(document.activeElement).toBe(control('Bcc'))
      expect(hasField('Cc')).toBe(false)

      await userEvent.click(button('Cc'))
      await userEvent.keyboard('beat@example.com{Enter}')
      expect(fields.cc).toEqual([BEAT])
      expect(root.querySelector('.mail-header-more')).toBeNull()
    })

    it('erscheinen von selbst, wenn sie Einträge haben, ohne den Fokus zu holen', () => {
      mount({ cc: [ANNA] })

      expect(hasField('Cc')).toBe(true)
      expect(hasField('Bcc')).toBe(false)
      expect(document.activeElement).toBe(document.body)
    })

    it('bleiben stehen, wenn der letzte Eintrag zum Bearbeiten zurückgeholt wird', async () => {
      mount({ cc: [BEAT] })

      await userEvent.dblClick(button('beat@example.com'))

      expect(fields.cc).toEqual([])
      expect(control('Cc').value).toBe('beat@example.com')
    })
  })

  describe('Eintragen', () => {
    it.each(['{Enter}', ',', ';', '{Tab}'])('mit %s', async (key) => {
      mount()

      await type('An', `Anna Muster <anna@example.com>${key}`)

      expect(fields.to).toEqual([ANNA])
      expect(control('An').value).toBe('')
    })

    it('Tab geht danach normal weiter', async () => {
      mount({ cc: [ANNA], bcc: [ANNA] })

      await type('An', 'beat@example.com{Tab}')

      expect(document.activeElement).not.toBe(control('An'))
      expect(document.activeElement).not.toBe(document.body)
    })

    it('beim Verlassen des Felds', async () => {
      mount()

      await type('An', 'beat@example.com')
      await userEvent.click(control('Betreff'))

      expect(fields.to).toEqual([BEAT])
    })

    it('nicht, wenn nur das Fenster den Fokus verliert', async () => {
      mount()

      await type('An', 'bea')
      control('An').dispatchEvent(new FocusEvent('blur'))

      expect(fields.to).toEqual([])
      expect(control('An').value).toBe('bea')
    })

    it('nicht bei Kürzeln wie Ctrl+Enter', async () => {
      mount()

      await type('An', 'beat@example.com{Control>}{Enter}{/Control}')

      expect(fields.to).toEqual([])
    })

    it('nicht mit Enter, das nur eine IME-Eingabe abschliesst', async () => {
      mount()

      await type('An', 'beat@example.com')
      control('An').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }),
      )

      expect(fields.to).toEqual([])
      expect(control('An').value).toBe('beat@example.com')
    })

    it('trennt innerhalb offener Anführungszeichen nicht', async () => {
      mount()

      await type('An', '"Muster, Anna; Bern" <anna@example.com>,')

      expect(fields.to).toEqual([{ ...ANNA, name: 'Muster, Anna; Bern' }])
    })

    it('schluckt Trennzeichen im leeren Feld', async () => {
      const { onChange } = mount()

      await type('An', ',;{Enter}')

      expect(control('An').value).toBe('')
      expect(onChange).not.toHaveBeenCalled()
    })

    it('lässt Doppelte im selben Feld weg, in einem anderen Feld nicht', async () => {
      const { onChange } = mount({ to: [ANNA], cc: [BEAT] })

      await type('An', 'ANNA@example.com{Enter}')
      expect(onChange).not.toHaveBeenCalled()
      expect(control('An').value).toBe('')

      await type('Cc', 'anna@example.com{Enter}')
      expect(fields.cc).toHaveLength(2)
    })
  })

  describe('Einfügen', () => {
    it('trägt mehrere Adressen auf einmal ein und lässt Getipptes stehen', async () => {
      mount({ to: [ANNA] })
      await type('An', 'car')

      await paste('Anna Muster <anna@example.com>; beat@example.com\nbeat@example.com\ncarla@')

      expect(fields.to).toEqual([ANNA, BEAT, INVALID])
      expect(control('An').value).toBe('car')
    })

    it.each(['beat@example.com', 'Muster, Anna'])('überlässt dem Feld: %s', async (text) => {
      const { onChange } = mount()
      await type('An', 'x ')

      await paste(text)

      expect(control('An').value).toBe(`x ${text}`)
      expect(onChange).not.toHaveBeenCalled()
    })
  })

  describe('Entfernen', () => {
    it('mit dem Knopf; der Fokus bleibt im Feld', async () => {
      mount({ to: [ANNA, BEAT] })

      await userEvent.click(button('Anna Muster entfernen'))

      expect(fields.to).toEqual([BEAT])
      expect(document.activeElement).toBe(control('An'))
    })

    it('mit der Rücktaste nur im leeren Feld', async () => {
      mount({ to: [ANNA, BEAT] })

      await type('An', 'x{Backspace}')
      expect(fields.to).toEqual([ANNA, BEAT])

      await userEvent.keyboard('{Backspace}')
      expect(fields.to).toEqual([ANNA])
    })

    it('nicht durch die gehaltene Rücktaste, die eben noch Text löschte', () => {
      const { onChange } = mount({ to: [ANNA] })

      control('An').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Backspace', repeat: true, bubbles: true }),
      )

      expect(onChange).not.toHaveBeenCalled()
    })

    it('verliert nichts, wenn das Verlassen des Felds im selben Moment etwas einträgt', async () => {
      mount({ to: [ANNA] })
      await type('An', 'beat@example.com')

      // Ohne Neuzeichnen dazwischen, wie beim Antippen auf einem Touchpad
      const remove = button('Anna Muster entfernen')
      control('An').blur()
      remove.click()

      await vi.waitFor(() => expect(fields.to).toEqual([BEAT]))
    })
  })

  describe('Bearbeiten', () => {
    it('holt den Eintrag mit Doppelklick als Text zurück', async () => {
      mount({ to: [ANNA, INVALID] })

      await userEvent.dblClick(button('carla@, ungültige Adresse'))
      expect(fields.to).toEqual([ANNA])
      await userEvent.keyboard('example.com{Enter}')

      expect(fields.to).toEqual([ANNA, { ...BEAT, email: 'carla@example.com' }])
    })

    it('trägt vorher ein, was schon im Feld steht', async () => {
      mount({ to: [ANNA] })
      await type('An', 'beat@example.com')

      control('An').setSelectionRange(0, 0)
      await userEvent.keyboard('{ArrowLeft}{Enter}')

      expect(fields.to).toEqual([BEAT])
      expect(control('An').value).toBe('Anna Muster <anna@example.com>')
    })

    it('lässt Verteilerlisten stehen', async () => {
      const { onChange } = mount({ to: [TEAM] })

      await userEvent.dblClick(button('Team, Verteilerliste'))

      expect(onChange).not.toHaveBeenCalled()
    })
  })

  describe('Tastatur', () => {
    it('erreicht Einträge mit Pfeiltasten, Enter bearbeitet, Entf entfernt', async () => {
      mount({ to: [ANNA, BEAT, TEAM] })

      await type('An', '{ArrowLeft}')
      expect(document.activeElement).toBe(button('Team, Verteilerliste'))
      await userEvent.keyboard('{ArrowLeft}{ArrowLeft}{ArrowLeft}')
      expect(document.activeElement).toBe(button('Anna Muster <anna@example.com>'))

      await userEvent.keyboard('{Delete}')
      expect(fields.to).toEqual([BEAT, TEAM])
      expect(document.activeElement).toBe(button('beat@example.com'))

      await userEvent.keyboard('{ArrowRight}{Backspace}')
      expect(fields.to).toEqual([BEAT])
      expect(document.activeElement).toBe(button('beat@example.com'))

      await userEvent.keyboard('{Enter}')
      expect(fields.to).toEqual([])
      expect(control('An').value).toBe('beat@example.com')
      expect(document.activeElement).toBe(control('An'))
    })

    it('braucht je Feld nur einen Halt für alle Einträge, auch wenn das Feld scrollt', async () => {
      const many = Array.from({ length: 60 }, (_, index): Recipient => {
        return { kind: 'address', name: '', email: `person${index}@example.com` }
      })
      mount({ to: [...many, TEAM] })

      control('Absender').focus()
      await userEvent.keyboard('{Tab}')
      expect(document.activeElement).toBe(button('Team, Verteilerliste'))
      await userEvent.keyboard('{Tab}')
      expect(document.activeElement).toBe(control('An'))
    })
  })

  it('kennzeichnet Ungültiges und Verteilerlisten nicht nur mit Farbe', () => {
    mount({ to: [ANNA, INVALID, TEAM] })

    const [anna, invalid, team] = root.querySelectorAll('.recipient')
    expect(anna?.querySelector('.recipient-mark, .recipient-kind')).toBeNull()
    expect(invalid?.querySelector('.recipient-mark svg')).not.toBeNull()
    expect(button('carla@, ungültige Adresse').title).toContain('Ungültige Adresse')
    expect(team?.querySelector('.recipient-kind')?.textContent).toBe('Liste')
    expect(button('Team entfernen')).toBeTruthy()
  })

  it('kommt mit derselben Adresse mehrfach im selben Feld zurecht', async () => {
    mount({ to: [ANNA, { ...ANNA, name: 'Anna 2' }] })

    await userEvent.click(button('Anna 2 entfernen'))

    expect(fields.to).toEqual([ANNA])
  })

  it('trägt ein, was ein anderes Textfeld vorschlägt, und leert es', async () => {
    const existing = vi.fn()
    const Entry: RecipientEntry = (props) => {
      existing(props.existing)
      return (
        <>
          <input
            id={props.id}
            ref={props.inputRef}
            value={props.value}
            onInput={(event) => props.onInput(event.currentTarget.value)}
            onKeyDown={props.onKeyDown}
            onPaste={props.onPaste}
            onBlur={props.onBlur}
          />
          <button
            type="button"
            aria-label={`Vorschlag ${props.label}`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => props.onPick(TEAM)}
          />
        </>
      )
    }
    mount({ to: [ANNA], cc: [BEAT] }, Entry)
    expect(existing).toHaveBeenLastCalledWith([ANNA, BEAT])

    await type('An', 'Te')
    await userEvent.click(button('Vorschlag An'))
    await userEvent.click(control('Betreff'))

    expect(fields.to).toEqual([ANNA, TEAM])
    expect(control('An').value).toBe('')
  })
})
