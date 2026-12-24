import { render } from 'preact'
import { useState } from 'preact/hooks'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import type { Recipient } from '../../core/recipients/recipient'
import { createSuggestInput } from './RecipientSuggestInput'
import type { RecipientSearch } from './recipient-entry'

const anna: Recipient = { kind: 'address', name: 'Anna Beispiel', email: 'anna@example.com' }
const beat: Recipient = { kind: 'address', name: 'Beat Anders', email: 'beat@example.com' }
const team: Recipient = { kind: 'mailingList', id: 'l1', name: 'Team Anlagen' }

let root: HTMLElement

/** Ersetzt den Kopfbereich: hält den Text und leert ihn nach der Wahl. */
function mount(search: RecipientSearch, existing: Recipient[] = []) {
  const spies = {
    onPick: vi.fn(),
    onKeyDown: vi.fn((event: KeyboardEvent) => event.key),
    onPaste: vi.fn(),
    onBlur: vi.fn(),
    onOuterKeyDown: vi.fn(),
  }
  const Entry = createSuggestInput(search)
  function Host() {
    const [value, setValue] = useState('')
    return (
      // biome-ignore lint/a11y/noStaticElementInteractions: steht für das Editor-Fenster
      <div onKeyDown={spies.onOuterKeyDown}>
        <Entry
          id="to"
          label="An"
          value={value}
          existing={existing}
          onInput={setValue}
          onPick={(recipient) => {
            spies.onPick(recipient)
            setValue('')
          }}
          onKeyDown={spies.onKeyDown}
          onPaste={spies.onPaste}
          onBlur={spies.onBlur}
        />
        <button type="button">Danach</button>
      </div>
    )
  }
  root = document.createElement('div')
  document.body.append(root)
  render(<Host />, root)
  input().focus()
  return spies
}

afterEach(() => {
  render(null, root)
  root.remove()
  vi.restoreAllMocks()
})

const input = () => root.querySelector('input') as HTMLInputElement
const list = () => root.querySelector('[role="listbox"]')
const options = () => [...root.querySelectorAll<HTMLElement>('[role="option"]')]
const active = () => {
  const id = input().getAttribute('aria-activedescendant')
  return id ? document.getElementById(id)?.querySelector('.name')?.textContent : null
}
const all: RecipientSearch = async () => [team, beat, anna]
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function typeAndWait(text: string, count = 3) {
  await userEvent.keyboard(text)
  await vi.waitFor(() => expect(options()).toHaveLength(count))
}

describe('Empfänger-Vorschläge: Suche', () => {
  it('schlägt beim Tippen Kontakte und Verteilerlisten vor, bester Treffer zuerst', async () => {
    mount(all)

    await typeAndWait('an')

    expect(options().map((option) => option.querySelector('.name')?.textContent)).toEqual([
      'Anna Beispiel',
      'Beat Anders',
      'Team Anlagen',
    ])
    expect(options()[0]?.textContent).toContain('anna@example.com')
    expect(options()[2]?.textContent).toContain('Verteilerliste')
  })

  it('sucht bei schnellem Tippen nur einmal, mit dem ganzen Text', async () => {
    const search = vi.fn(all)
    mount(search)

    for (const text of ['a', 'an', 'ann']) {
      input().value = text
      input().dispatchEvent(new InputEvent('input', { bubbles: true }))
    }
    await vi.waitFor(() => expect(options()).toHaveLength(1))

    expect(search.mock.calls).toEqual([['ann']])
  })

  it('verwirft die Antwort einer langsameren früheren Suche', async () => {
    const answers = new Map<string, (found: Recipient[]) => void>()
    mount((text) => new Promise((resolve) => answers.set(text, resolve)))

    await userEvent.keyboard('a')
    await vi.waitFor(() => expect(answers.has('a')).toBe(true))
    await userEvent.keyboard('n')
    await vi.waitFor(() => expect(answers.has('an')).toBe(true))
    answers.get('an')?.([anna])
    await vi.waitFor(() => expect(options()).toHaveLength(1))
    answers.get('a')?.([anna, beat, team])
    await pause(50)

    expect(options()).toHaveLength(1)
  })

  it('zeigt beim Weitertippen nie Vorschläge, die nicht mehr passen', async () => {
    let isFirst = true
    mount(() => {
      if (!isFirst) return new Promise(() => {})
      isFirst = false
      return all('')
    })
    await typeAndWait('an')

    await userEvent.keyboard('n')

    await vi.waitFor(() => expect(options()).toHaveLength(1))
    expect(active()).toBe('Anna Beispiel')
  })

  it('schlägt schon eingetragene Empfänger nicht vor', async () => {
    mount(all, [anna])

    await typeAndWait('an', 2)

    expect(list()?.textContent).not.toContain('anna@example.com')
  })

  it('bleibt bei einem Fehler der Suche benutzbar', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const search = vi.fn(all).mockRejectedValueOnce(new Error('Adressbuch gesperrt'))
    mount(search)

    await userEvent.keyboard('a')
    await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce())
    expect(list()).toBeNull()

    await typeAndWait('n')
  })

  it('zeigt ohne Treffer keine Liste', async () => {
    const search = vi.fn(all)
    mount(search)

    await userEvent.keyboard('xyz')
    await vi.waitFor(() => expect(search).toHaveBeenCalled())
    await pause(50)

    expect(list()).toBeNull()
    expect(input().getAttribute('aria-expanded')).toBe('false')
  })

  it('schliesst die Liste, wenn das Feld geleert wird', async () => {
    mount(all)
    await typeAndWait('a')

    await userEvent.keyboard('{Backspace}')

    await vi.waitFor(() => expect(list()).toBeNull())
  })
})

describe('Empfänger-Vorschläge: Tastatur', () => {
  it.each(['Enter', 'Tab'])('übernimmt mit %s den ersten Treffer', async (key) => {
    const { onPick, onKeyDown } = mount(all)
    await typeAndWait('an')
    onKeyDown.mockClear()

    await userEvent.keyboard(`{${key}}`)

    expect(onPick.mock.calls).toEqual([[anna]])
    expect(onKeyDown).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(input())
    await vi.waitFor(() => expect(list()).toBeNull())
  })

  it('bewegt sich mit den Pfeilen und läuft an den Enden um', async () => {
    const { onPick } = mount(all)
    await typeAndWait('an')
    expect(active()).toBe('Anna Beispiel')

    await userEvent.keyboard('{ArrowUp}')
    await vi.waitFor(() => expect(active()).toBe('Team Anlagen'))
    await userEvent.keyboard('{ArrowDown}')
    await vi.waitFor(() => expect(active()).toBe('Anna Beispiel'))
    await userEvent.keyboard('{ArrowDown}')
    await vi.waitFor(() => expect(active()).toBe('Beat Anders'))
    await userEvent.keyboard('{Enter}')

    expect(onPick.mock.calls).toEqual([[beat]])
  })

  it('schliesst mit Escape nur die Liste, erst das zweite Escape geht weiter', async () => {
    const { onKeyDown, onOuterKeyDown } = mount(all)
    await typeAndWait('an')
    onKeyDown.mockClear()
    onOuterKeyDown.mockClear()

    await userEvent.keyboard('{Escape}')
    await vi.waitFor(() => expect(list()).toBeNull())
    expect(onKeyDown).not.toHaveBeenCalled()
    expect(onOuterKeyDown).not.toHaveBeenCalled()
    expect(input().value).toBe('an')

    await userEvent.keyboard('{Escape}')
    expect(onKeyDown).toHaveBeenCalledOnce()
    expect(onOuterKeyDown).toHaveBeenCalledOnce()
  })

  it('merkt bei einer vollständigen Adresse nichts vor, damit Enter die getippte einträgt', async () => {
    const other: Recipient = { kind: 'address', name: 'Anna', email: 'anna@example.community' }
    const { onPick, onKeyDown } = mount(async () => [other])
    await typeAndWait('anna@example.com', 1)
    expect(active()).toBeNull()

    await userEvent.keyboard('{Enter}')
    expect(onPick).not.toHaveBeenCalled()
    expect(onKeyDown).toHaveLastReturnedWith('Enter')

    await userEvent.keyboard('{ArrowDown}')
    await vi.waitFor(() => expect(active()).toBe('Anna'))
    await userEvent.keyboard('{Enter}')
    expect(onPick.mock.calls).toEqual([[other]])
  })

  it('reicht Tasten weiter, die die Liste nicht braucht', async () => {
    const { onPick, onKeyDown } = mount(all)

    await userEvent.keyboard('{Enter}{ArrowDown}{Backspace}')
    expect(onKeyDown.mock.results.map(({ value }) => value)).toEqual([
      'Enter',
      'ArrowDown',
      'Backspace',
    ])

    await typeAndWait('an')
    onKeyDown.mockClear()
    // Ctrl+Enter ist «Senden», Umschalt+Tab geht ein Feld zurück
    await userEvent.keyboard('{Control>}{Enter}{/Control}{Shift>}{Tab}{/Shift}')
    expect(onPick).not.toHaveBeenCalled()
    expect(onKeyDown).toHaveBeenCalledWith(expect.objectContaining({ key: 'Enter' }))
    expect(onKeyDown).toHaveBeenCalledWith(expect.objectContaining({ key: 'Tab' }))
  })

  it('fängt während der Eingabe über eine IME nichts ab', async () => {
    const { onPick, onKeyDown } = mount(all)
    await typeAndWait('an')
    onKeyDown.mockClear()

    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      isComposing: true,
      bubbles: true,
      cancelable: true,
    })
    input().dispatchEvent(event)

    expect(event.defaultPrevented).toBe(false)
    expect(onPick).not.toHaveBeenCalled()
    expect(onKeyDown).toHaveBeenCalledOnce()
  })

  it('behält eine mit den Pfeilen getroffene Wahl, wenn die Suche nachliefert', async () => {
    const answers: ((found: Recipient[]) => void)[] = []
    const { onPick } = mount(() => new Promise((resolve) => answers.push(resolve)))
    await userEvent.keyboard('a')
    await vi.waitFor(() => expect(answers).toHaveLength(1))
    answers[0]?.([beat, team])
    await vi.waitFor(() => expect(options()).toHaveLength(2))

    await userEvent.keyboard('n')
    await userEvent.keyboard('{ArrowDown}')
    await vi.waitFor(() => expect(active()).toBe('Team Anlagen'))
    await vi.waitFor(() => expect(answers).toHaveLength(2))
    answers[1]?.([anna, beat, team])
    await vi.waitFor(() => expect(options()).toHaveLength(3))
    await userEvent.keyboard('{Enter}')

    expect(onPick.mock.calls).toEqual([[team]])
  })
})

describe('Empfänger-Vorschläge: Enter oder Tab vor der Antwort', () => {
  /** Die Suche antwortet erst auf Zuruf. */
  function mountSlow() {
    let answer: (found: Recipient[]) => void = () => {}
    const search = vi.fn(() => new Promise<Recipient[]>((resolve) => (answer = resolve)))
    return { ...mount(search), search, answer: (found: Recipient[]) => answer(found) }
  }

  it.each(['Enter', 'Tab'])('wartet nach %s und trägt den ersten Treffer ein', async (key) => {
    const { search, answer, onPick, onKeyDown, onBlur } = mountSlow()

    await userEvent.keyboard(`an{${key}}`)
    // Ohne die übliche Wartezeit nach der letzten Taste
    expect(search.mock.calls).toEqual([['an']])
    expect(onKeyDown).not.toHaveBeenCalledWith(expect.objectContaining({ key }))
    answer([team, beat, anna])

    await vi.waitFor(() => expect(onPick.mock.calls).toEqual([[anna]]))
    expect(onBlur).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(key === 'Tab' ? root.querySelector('button') : input())
    await pause(200)
    expect(search).toHaveBeenCalledOnce()
    expect(list()).toBeNull()
  })

  it.each(['Enter', 'Tab'])('reicht %s nach, wenn es keinen Treffer gibt', async (key) => {
    const { answer, onPick, onKeyDown } = mountSlow()
    await userEvent.keyboard(`xy{${key}}`)
    onKeyDown.mockClear()

    answer([])

    await vi.waitFor(() => expect(onKeyDown.mock.results).toMatchObject([{ value: key }]))
    expect(onPick).not.toHaveBeenCalled()
  })

  it('trägt nichts ein, wenn inzwischen weitergetippt wurde', async () => {
    const { answer, onPick, onKeyDown } = mountSlow()
    await userEvent.keyboard('an{Enter}')
    await userEvent.keyboard('n')
    onKeyDown.mockClear()

    answer([anna])
    await pause(50)

    expect(onPick).not.toHaveBeenCalled()
    expect(onKeyDown).not.toHaveBeenCalled()
  })

  it('wartet bei einer vollständigen Adresse nicht', async () => {
    const { onKeyDown } = mountSlow()
    await userEvent.keyboard('neu@example.com{Enter}')
    expect(onKeyDown).toHaveLastReturnedWith('Enter')
  })
})

describe('Empfänger-Vorschläge: Maus und Fokus', () => {
  it('wählt per Klick, ohne dass das Feld den Fokus verliert', async () => {
    const { onPick, onBlur } = mount(all)
    await typeAndWait('an')

    await userEvent.click(options()[1] as HTMLElement)

    expect(onPick.mock.calls).toEqual([[beat]])
    expect(onBlur).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(input())
  })

  it('schliesst beim Verlassen die Liste und meldet es', async () => {
    const { onBlur } = mount(all)
    await typeAndWait('an')

    root.querySelector('button')?.focus()

    expect(onBlur).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(list()).toBeNull())
  })

  it('öffnet nach dem Verlassen nichts mehr, wenn die Suche spät antwortet', async () => {
    let answer: (found: Recipient[]) => void = () => {}
    const search = vi.fn(() => new Promise<Recipient[]>((resolve) => (answer = resolve)))
    mount(search)
    await userEvent.keyboard('an')
    await vi.waitFor(() => expect(search).toHaveBeenCalled())

    root.querySelector('button')?.focus()
    answer([anna])
    await pause(50)

    expect(list()).toBeNull()
  })
})

describe('Empfänger-Vorschläge: Darstellung', () => {
  it('folgt dem ARIA-Muster Combobox mit Listbox', async () => {
    mount(all)
    expect(input().getAttribute('role')).toBe('combobox')
    expect(input().getAttribute('aria-label')).toBe('An')
    expect(input().getAttribute('aria-expanded')).toBe('false')

    await typeAndWait('an')

    expect(input().getAttribute('aria-expanded')).toBe('true')
    expect(input().getAttribute('aria-controls')).toBe(list()?.id)
    expect(options().map((option) => option.getAttribute('aria-selected'))).toEqual([
      'true',
      'false',
      'false',
    ])
  })

  it('hebt die getroffene Stelle hervor und setzt nie HTML aus Kontakten ein', async () => {
    const evil: Recipient = {
      kind: 'address',
      name: '<img src=x> Anna',
      email: 'evil@example.com',
    }
    mount(async () => [evil])

    await typeAndWait('ann', 1)

    expect(root.querySelector('img')).toBeNull()
    expect(options()[0]?.querySelector('.name')?.textContent).toBe('<img src=x> Anna')
    expect(options()[0]?.querySelector('mark')?.textContent).toBe('Ann')
  })

  const many = Array.from(
    { length: 8 },
    (_, i): Recipient => ({
      kind: 'address',
      name: `Anna ${i} Beispiel mit einem ziemlich langen Namen`,
      email: `anna.${i}.beispiel.mit.langem.namen@example.com`,
    }),
  )
  /** Liegt die ganze Liste sichtbar im Fenster, oben wie unten? */
  const expectFullyVisible = () => {
    const box = list()?.getBoundingClientRect() as DOMRect
    expect(box.left).toBeGreaterThanOrEqual(0)
    expect(box.right).toBeLessThanOrEqual(innerWidth)
    expect(box.top).toBeGreaterThanOrEqual(0)
    expect(box.bottom).toBeLessThanOrEqual(innerHeight)
    for (const y of [box.top + 6, box.bottom - 6]) {
      expect(list()?.contains(document.elementFromPoint(box.left + 6, y))).toBe(true)
    }
    return box
  }

  it('wird von einem scrollenden Empfängerfeld nicht abgeschnitten', async () => {
    mount(async () => many)
    root.style.cssText = 'height: 30px; overflow-y: auto; position: absolute; inset: 0 0 auto'

    await typeAndWait('anna', 8)

    expect(expectFullyVisible().height).toBeGreaterThan(150)
  })

  it.each([
    { where: 'unten rechts', css: 'position: fixed; bottom: 0; right: 0; width: 90px' },
    { where: 'im schmalen Fenster', css: 'position: fixed; top: 60px; left: 0', width: 260 },
    { where: 'im niedrigen Fenster', css: 'position: fixed; top: 40px; left: 0', height: 200 },
  ])('bleibt ganz im Fenster: $where', async ({ css, width = 600, height = 500 }) => {
    const before = { width: innerWidth, height: innerHeight }
    await page.viewport(width, height)
    try {
      mount(async () => many)
      root.style.cssText = css

      await typeAndWait('anna', 8)

      const box = expectFullyVisible()
      const field = input().getBoundingClientRect()
      expect(box.bottom <= field.top || box.top >= field.bottom).toBe(true)
    } finally {
      await page.viewport(before.width, before.height)
    }
  })

  it('legt die Liste über den übrigen Inhalt, ohne ihn zu verschieben', async () => {
    mount(all)
    const button = root.querySelector('button') as HTMLElement
    const before = button.getBoundingClientRect().top

    await typeAndWait('an')

    expect(button.getBoundingClientRect().top).toBe(before)
    const { left, top } = (options()[0] as HTMLElement).getBoundingClientRect()
    expect(list()?.contains(document.elementFromPoint(left + 5, top + 5))).toBe(true)
  })
})
