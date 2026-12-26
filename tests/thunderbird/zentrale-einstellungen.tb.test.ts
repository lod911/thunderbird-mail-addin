// Zentrale Einstellungen im echten Thunderbird: Der Dialog des Editors zeigt auch die Einstellungen
// von Linus-Kalender und ändert sie dort. Läuft nur, wenn LINUS_CALENDAR_DIST auf einen Build von
// Linus-Kalender zeigt (dessen Ordner `dist`):
//   LINUS_CALENDAR_DIST=/pfad/zu/thunderbird-calendar-addin/dist npx vitest run --project thunderbird zentrale-einstellungen
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const CALENDAR_DIST = process.env.LINUS_CALENDAR_DIST ?? ''
const hasCalendar = CALENDAR_DIST !== '' && fs.existsSync(path.join(CALENDAR_DIST, 'manifest.json'))
const TAB = 'tab-calendar-addin@lod911'

let tb: RunningThunderbird
let mail: MailClient

interface Shown {
  tabs: string[]
  titles: string[]
  /** Erster Haken, der sich ändern lässt */
  check: { label: string; checked: boolean } | null
  text: string
}

/** Öffnet die Lasche von Linus-Kalender, sobald es sie gibt, und liest, was darin steht. */
const showCalendar = () =>
  mail.editorPage<Shown>(`
    const doc = content.document;
    for (let i = 0; i < 100 && !doc.getElementById('${TAB}'); i++) {
      await new Promise((r) => setTimeout(r, 100));
    }
    const tab = doc.getElementById('${TAB}');
    if (!tab) throw new Error('Keine Lasche für Linus-Kalender');
    tab.click();
    await new Promise((r) => setTimeout(r, 300));
    const panel = doc.getElementById('settings-panel');
    const box = panel.querySelector('label.check input:not(:disabled)');
    return {
      tabs: [...doc.querySelectorAll('[role="tab"]')].map((entry) => entry.textContent),
      titles: [...panel.querySelectorAll('h2')].map((entry) => entry.textContent),
      check: box && { label: box.parentElement.textContent, checked: box.checked },
      text: panel.textContent,
    };
  `)

/** Klickt den Haken mit dieser Beschriftung und wartet, bis der Kalender den neuen Stand nennt. */
const toggle = (label: string, expected: boolean) =>
  mail.editorPage<boolean>(`
    const doc = content.document;
    const find = () =>
      [...doc.querySelectorAll('#settings-panel label.check')]
        .find((entry) => entry.textContent === ${JSON.stringify(label)})
        ?.querySelector('input');
    find().click();
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 100));
      if (find()?.checked === ${expected}) return true;
    }
    return false;
  `)

const openSettings = () => mail.runCommand('Einstellungen …')
const closeSettings = () =>
  mail.editorPage(`
    const buttons = [...content.document.querySelectorAll('dialog[open] .answers button')];
    buttons.find((button) => button.textContent === 'Schliessen').click();
    await new Promise((r) => setTimeout(r, 200));
  `)

describe.runIf(hasCalendar)('Zentrale Einstellungen mit Linus-Kalender', () => {
  beforeAll(async () => {
    tb = await startThunderbird({ extraAddons: [CALENDAR_DIST] })
    mail = new MailClient(tb.marionette)
    await mail.init()
    await mail.addDefaultAccount()
    await mail.setWorkMode('editorOnly')
    await mail.clickNewButton()
    expect(await mail.waitForEditor()).toBe(1)
    await openSettings()
  })
  afterAll(async () => {
    await tb?.stop()
  })

  it('zeigt Linus-Kalender als eigene Lasche neben den Einstellungen des Editors', async () => {
    const shown = await showCalendar()

    expect(shown.tabs.slice(0, 2)).toEqual(['Linus-Editor', 'Linus-Kalender'])
    expect(shown.titles.length).toBeGreaterThan(0)
    expect(shown.text).toContain('gehören zu Linus-Kalender')
    expect(shown.check).not.toBeNull()
  })

  it('ändert einen Haken beim Kalender; der Kalender behält ihn und nennt ihn beim nächsten Öffnen', async () => {
    const before = (await showCalendar()).check
    if (!before) throw new Error('Linus-Kalender zeigt keinen Haken')

    expect(await toggle(before.label, !before.checked)).toBe(true)
    await closeSettings()
    await openSettings()
    const after = (await showCalendar()).check

    expect(after).toEqual({ label: before.label, checked: !before.checked })
    // Wieder herstellen, damit der Lauf nichts hinterlässt
    expect(await toggle(before.label, before.checked)).toBe(true)
  })

  it('zeigt im Befehlsmenü des Editors die Befehle von Linus-Kalender', async () => {
    await closeSettings()

    const foreign = await mail.editorPage<string[]>(`
      const doc = content.document;
      doc.querySelector('[data-command="view.palette"]').click();
      for (let i = 0; i < 50; i++) {
        await new Promise((r) => setTimeout(r, 100));
        const entries = [...doc.querySelectorAll('.palette .entry')].filter((entry) =>
          entry.querySelector('.origin'),
        );
        if (entries.length > 0) {
          return entries.map(
            (entry) =>
              entry.querySelector('.origin').textContent +
              ': ' +
              entry.querySelector('.menu-label').textContent,
          );
        }
      }
      return [];
    `)

    expect(foreign).toContain('Linus-Kalender: Linus-Aufgaben öffnen')
    expect(foreign).toContain('Linus-Kalender: Neuer Termin …')
  })
})
