// Die Quick Actions im Befehlsmenü des Editors. Verschoben wird im Hauptfenster; hier zählt, was das
// Menü zeigt und was es verlangt.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import { closeApp, fakeServices, nextFrame, openApp } from '../../../tests/support/app'
import { hoverOver, mouseAway } from '../../../tests/support/pointer'
import { byTitle } from '../../core/commands/siblings'
import { DEFAULT_SETTINGS } from '../../core/settings/settings'
import type {
  QuickActionMenu,
  QuickActionRun,
  QuickActionRunAnswer,
} from '../../linus-common/quick-action-commands'

afterEach(closeApp)

const MENU: QuickActionMenu = {
  windowId: 7,
  selection: 'abc123',
  actions: [
    { id: 'a-1', name: 'Rechnungen', color: '#1a7f37', detail: 'Büro' },
    { id: 'b-2', name: 'Offerten', color: '#6f42c1', detail: 'Büro' },
    {
      id: 'c-3',
      name: 'Belege',
      color: '#cf222e',
      detail: 'Zielordner fehlt',
      hint: '«Belege» geht nicht: Den Zielordner gibt es nicht mehr.',
      blocked: true,
    },
  ],
}

async function open({
  load = async (): Promise<QuickActionMenu | null> => MENU,
  answer = { ok: true } as QuickActionRunAnswer,
  recentCommands = [] as string[],
} = {}) {
  const quickActionCommands = {
    load: vi.fn(load),
    run: vi.fn(async (_run: QuickActionRun) => answer),
  }
  const services = { ...fakeServices(), quickActionCommands }
  const opened = await openApp('<p>Hallo|</p>', {
    services,
    settings: { ...DEFAULT_SETTINGS, recentCommands },
  })
  const openMenu = async () => {
    await userEvent.keyboard('{Control>}{Shift>}p{/Shift}{/Control}')
    await nextFrame()
    await nextFrame()
  }
  await openMenu()
  const lines = () => [...opened.container.querySelectorAll<HTMLElement>('.palette .entry')]
  const labelOf = (line: Element | null) => line?.querySelector('.menu-label')?.textContent ?? ''
  const labels = () => lines().map(labelOf)
  const line = (label: string) => {
    const found = lines().find((each) => labelOf(each) === label)
    if (!found) throw new Error(`Keine Zeile «${label}»`)
    return found
  }
  const chosen = () => labelOf(opened.container.querySelector('.palette .entry.active'))
  const quickActions = () => labels().filter((label) => label.startsWith('Quick Action: '))
  const recent = () => vi.mocked(services.saveSettings).mock.lastCall?.[0].recentCommands
  return { ...opened, quickActionCommands, openMenu, labels, line, chosen, quickActions, recent }
}

/** Das Menü, bevor die Auskunft da ist; «Offerten» lief zuletzt */
async function openBefore() {
  let answer: (menu: QuickActionMenu) => void = () => {}
  const opened = await open({
    load: () =>
      new Promise((resolve) => {
        answer = resolve
      }),
    recentCommands: ['quick-action:b-2'],
  })
  const arrive = async () => {
    answer(MENU)
    await nextFrame()
    await nextFrame()
  }
  return { ...opened, arrive }
}

/** Bis die kurze Sperre vorbei ist, die auf nachkommende Zeilen folgt */
const afterArrival = () => new Promise((resolve) => setTimeout(resolve, 600))

describe('Quick Actions im Befehlsmenü des Editors', () => {
  it('stehen bei den eigenen Befehlen, mit Ordnersymbol und Konto', async () => {
    const { container, labels, line, quickActions, quickActionCommands } = await open()

    expect(quickActions()).toEqual([
      'Quick Action: Belege',
      'Quick Action: Offerten',
      'Quick Action: Rechnungen',
    ])
    expect(labels()).toEqual(byTitle(labels(), (label) => label))
    expect(container.querySelectorAll('.palette .group')).toHaveLength(1)
    // Der Editor ist kein Hauptfenster: Welches gilt, entscheidet Linus-Mail
    expect(quickActionCommands.load.mock.calls).toEqual([[null]])
    const free = line('Quick Action: Offerten')
    expect(free.querySelector('.detail')?.textContent).toBe('Büro')
    expect(free.getAttribute('aria-disabled')).toBeNull()
    const icon = free.querySelector('svg.qicon')
    expect(icon && getComputedStyle(icon).color).toBe('rgb(111, 66, 193)')
  })

  it('verlangen genau das, was beim Öffnen markiert war, und schliessen das Menü', async () => {
    const { container, line, quickActionCommands, recent } = await open()

    line('Quick Action: Offerten').click()
    await nextFrame()

    expect(quickActionCommands.run.mock.calls).toEqual([
      [{ id: 'b-2', windowId: 7, selection: 'abc123' }],
    ])
    expect(container.querySelector('.palette')).toBeNull()
    expect(recent()?.[0]).toBe('quick-action:b-2')
  })

  it('sagen, warum nichts verschoben wurde', async () => {
    const message = '«Offerten» geht nicht: Inzwischen ist etwas anderes markiert.'
    const { app, line } = await open({ answer: { ok: false, message } })

    line('Quick Action: Offerten').click()

    await vi.waitFor(() => expect(app.view.message).toEqual({ text: message, isError: true }))
  })

  it('sind gesperrt grau, nennen den Grund und lassen sich nicht ausführen', async () => {
    const { container, line, chosen, quickActionCommands, recent } = await open()
    const blocked = line('Quick Action: Belege')
    expect(blocked.getAttribute('aria-disabled')).toBe('true')
    expect(blocked.querySelector('.detail')?.textContent).toBe('Zielordner fehlt')
    expect(blocked.title).toBe('«Belege» geht nicht: Den Zielordner gibt es nicht mehr.')
    const colorOf = (label: string) => {
      const name = line(label).querySelector('.menu-label')
      return name && getComputedStyle(name).color
    }
    expect(colorOf('Quick Action: Belege')).not.toBe(colorOf('Quick Action: Offerten'))

    blocked.click()
    await userEvent.keyboard('quick action belege')
    await nextFrame()
    expect(chosen()).toBe('')
    await userEvent.keyboard('{ArrowDown}')
    await nextFrame()
    expect(chosen()).toBe('Quick Action: Belege')
    await userEvent.keyboard('{Enter}')
    await nextFrame()

    expect(quickActionCommands.run).not.toHaveBeenCalled()
    expect(recent()).toEqual(['view.palette'])
    expect(container.querySelector('.palette')).not.toBeNull()
  })

  it('stehen beim Suchen gesperrt zuletzt', async () => {
    const { chosen, quickActions } = await open()
    await userEvent.keyboard('quick action')
    await nextFrame()
    expect(quickActions()).toEqual([
      'Quick Action: Offerten',
      'Quick Action: Rechnungen',
      'Quick Action: Belege',
    ])
    expect(chosen()).toBe('Quick Action: Offerten')
    await userEvent.keyboard('{ArrowDown}')
    await nextFrame()
    expect(chosen()).toBe('Quick Action: Rechnungen')
  })

  it('gelten als zuletzt verwendet; eine gelöschte verschwindet', async () => {
    const { labels } = await open({ recentCommands: ['quick-action:weg', 'quick-action:b-2'] })
    expect(labels()[0]).toBe('Quick Action: Offerten')
    expect(labels().filter((label) => label === 'Quick Action: Offerten')).toHaveLength(1)
  })

  it('laufen mit Enter nicht, solange keine Zeile gewählt ist', async () => {
    const { container, labels, chosen, quickActionCommands } = await open({
      recentCommands: ['quick-action:b-2'],
    })
    expect(labels()[0]).toBe('Quick Action: Offerten')
    expect(chosen()).toBe('')

    await userEvent.keyboard('{Enter}')
    await nextFrame()
    expect(quickActionCommands.run).not.toHaveBeenCalled()
    expect(container.querySelector('.palette')).not.toBeNull()

    await userEvent.keyboard('{ArrowDown}')
    await nextFrame()
    expect(chosen()).toBe('Quick Action: Offerten')
    await userEvent.keyboard('{Enter}')
    await nextFrame()
    expect(quickActionCommands.run).toHaveBeenCalledTimes(1)
  })

  it('laufen mit Enter nicht, wenn nur die Maus über ihnen steht', async () => {
    const { container, line, chosen, quickActionCommands } = await open()
    await afterArrival()

    await hoverOver(line('Quick Action: Offerten'))
    await nextFrame()

    expect(chosen()).toBe('')
    expect(
      container.querySelector('.palette input')?.getAttribute('aria-activedescendant'),
    ).toBeNull()
    await userEvent.keyboard('{Enter}')
    await nextFrame()
    expect(quickActionCommands.run).not.toHaveBeenCalled()
    expect(container.querySelector('.palette')).not.toBeNull()
    await mouseAway()
  })

  it('bleibt die mit den Pfeiltasten gewählte Zeile gewählt, wenn die Maus sich bewegt', async () => {
    const { line, chosen, quickActionCommands } = await open()
    await afterArrival()
    await userEvent.keyboard('quick action{ArrowDown}')
    await nextFrame()
    expect(chosen()).toBe('Quick Action: Rechnungen')

    await hoverOver(line('Quick Action: Offerten'))
    await nextFrame()

    expect(chosen()).toBe('Quick Action: Rechnungen')
    // Die Zeile unter der Maus ist hervorgehoben, aber schwächer als die gewählte
    const backgrounds = ['Rechnungen', 'Offerten', 'Belege'].map(
      (name) => getComputedStyle(line(`Quick Action: ${name}`)).backgroundColor,
    )
    expect(new Set(backgrounds).size).toBe(3)
    await userEvent.keyboard('{Enter}')
    await nextFrame()
    expect(quickActionCommands.run.mock.calls).toEqual([
      [{ id: 'a-1', windowId: 7, selection: 'abc123' }],
    ])
    await mouseAway()
  })

  it('überspringen gesperrt den ersten Pfeil nach unten', async () => {
    const { labels, chosen } = await open({ recentCommands: ['quick-action:c-3'] })
    expect(labels()[0]).toBe('Quick Action: Belege')

    await userEvent.keyboard('{ArrowDown}')
    await nextFrame()

    expect(chosen()).toBe(labels()[1])
  })

  it('kommen sie spät, ist das Menü schon da und weiterhin keine Zeile gewählt', async () => {
    const { container, labels, chosen, quickActions, quickActionCommands, arrive } =
      await openBefore()
    expect(quickActions()).toEqual([])
    expect(chosen()).toBe('')

    await arrive()

    expect(labels()[0]).toBe('Quick Action: Offerten')
    expect(chosen()).toBe('')
    await userEvent.keyboard('{Enter}')
    await nextFrame()
    expect(quickActionCommands.run).not.toHaveBeenCalled()
    expect(container.querySelector('.palette')).not.toBeNull()
  })

  it('kommen sie spät, bleibt die mit den Pfeiltasten gewählte Zeile gewählt', async () => {
    const { labels, chosen, quickActionCommands, arrive } = await openBefore()
    await userEvent.keyboard('{ArrowDown}')
    await nextFrame()
    const before = chosen()
    expect(before).toBe(labels()[0])

    await arrive()

    // Gemerkt ist der Befehl, nicht die Stelle: Sonst verschöbe Enter jetzt Mails
    expect(labels()[0]).toBe('Quick Action: Offerten')
    expect(chosen()).toBe(before)
    await userEvent.keyboard('{Enter}')
    await nextFrame()
    expect(quickActionCommands.run).not.toHaveBeenCalled()
  })

  it('kommen sie erst nach dem Tippen, bleibt der eben noch oberste Treffer gewählt', async () => {
    const { labels, chosen, quickActionCommands, arrive } = await openBefore()
    await userEvent.keyboard('of')
    await nextFrame()
    const before = chosen()
    expect(before).not.toBe('')
    expect(before).toBe(labels()[0])

    await arrive()

    expect(labels()[0]).toBe('Quick Action: Offerten')
    expect(chosen()).toBe(before)

    // Der nächste Buchstabe wählt wieder die oberste
    await userEvent.keyboard('f')
    await nextFrame()
    expect(chosen()).toBe('Quick Action: Offerten')
    expect(quickActionCommands.run).not.toHaveBeenCalled()
  })

  it('kommen sie erst nach dem Tippen und gab es bis dahin keinen Treffer, ist die oberste gewählt', async () => {
    const { container, labels, chosen, quickActionCommands, arrive } = await openBefore()
    await userEvent.keyboard('quick action{Enter}')
    await nextFrame()
    expect(labels()).toEqual([])
    expect(container.querySelector('.palette')).not.toBeNull()

    await arrive()

    expect(chosen()).toBe('Quick Action: Offerten')
    await userEvent.keyboard('{Enter}')
    await nextFrame()
    expect(quickActionCommands.run.mock.calls).toEqual([
      [{ id: 'b-2', windowId: 7, selection: 'abc123' }],
    ])
  })

  it('schieben sie sich unter die Maus, gilt ein Klick erst einen Augenblick später', async () => {
    const { labels, line, chosen, quickActionCommands, arrive } = await openBefore()
    const before = chosen()
    const { left, top, height } = line(labels()[0] ?? '').getBoundingClientRect()
    const underMouse = () => {
      const found = document.elementFromPoint(left + 20, top + height / 2)?.closest('.entry')
      if (!found) throw new Error('Keine Zeile unter der Maus')
      return found
    }
    const click = async () => {
      for (const type of ['pointermove', 'mousemove', 'pointerdown', 'pointerup', 'click']) {
        underMouse().dispatchEvent(new PointerEvent(type, { bubbles: true, detail: 1 }))
      }
      await nextFrame()
    }

    await arrive()
    expect(underMouse()).toBe(line('Quick Action: Offerten'))
    await click()

    expect(quickActionCommands.run).not.toHaveBeenCalled()
    expect(chosen()).toBe(before)

    await new Promise((resolve) => setTimeout(resolve, 600))
    await click()
    expect(quickActionCommands.run).toHaveBeenCalledTimes(1)
  })

  it('zeigen nie die Markierung vom letzten Öffnen', async () => {
    let isFirst = true
    const { container, quickActions, openMenu, quickActionCommands } = await open({
      load: () => {
        const answer = isFirst ? Promise.resolve(MENU) : new Promise<QuickActionMenu>(() => {})
        isFirst = false
        return answer
      },
    })
    expect(quickActions()).toHaveLength(3)

    await userEvent.keyboard('{Escape}')
    await nextFrame()
    expect(container.querySelector('.palette')).toBeNull()
    await openMenu()
    expect(quickActionCommands.load).toHaveBeenCalledTimes(2)

    expect(quickActions()).toEqual([])
  })

  it('fehlen, wenn es keine gibt oder die Frage scheitert', async () => {
    const none = await open({ load: async () => null })
    expect(none.quickActions()).toEqual([])
    const broken = await open({ load: () => Promise.reject(new Error('kaputt')) })
    expect(broken.quickActions()).toEqual([])
    expect(broken.labels().length).toBeGreaterThan(10)
  })

  it('lange Namen und Gründe bleiben in ihrer Zeile', async () => {
    const [first] = MENU.actions
    if (!first) throw new Error('Keine Quick Action')
    const name = 'Sehr langer Name mit 30 Zeichen'.slice(0, 30)
    const detail =
      'Nur für Mails aus einem Konto mit einem ausgesprochen langen Namen, der weitergeht'
    const { line, labels } = await open({
      load: async () => ({ ...MENU, actions: [{ ...first, name, detail, blocked: true }] }),
    })
    const row = line(`Quick Action: ${name}`)
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth)
    expect(row.offsetHeight).toBe(line(labels()[0] ?? '').offsetHeight)
    const label = row.querySelector<HTMLElement>('.menu-label')
    expect(label?.scrollWidth).toBeLessThanOrEqual(label?.clientWidth ?? 0)
  })
})
