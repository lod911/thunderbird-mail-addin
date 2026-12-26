// Linus-Editor zusammen mit Linus-Suche im echten Thunderbird: Einstellungs- und Befehls-Gespräch
// mit dem echten Add-in. Läuft nur, wenn LINUS_SEARCH_DIST auf einen Build von Linus-Suche zeigt
// (dessen Ordner `dist`):
//   LINUS_SEARCH_DIST=/pfad/zu/thunderbird-search-addin/dist npx vitest run --project thunderbird linus-suche
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const SEARCH_DIST = process.env.LINUS_SEARCH_DIST ?? ''
const hasSearch = SEARCH_DIST !== '' && fs.existsSync(path.join(SEARCH_DIST, 'manifest.json'))
const TAB = 'tab-search-addin@lod911'

let tb: RunningThunderbird
let mail: MailClient

describe.runIf(hasSearch)('Linus-Editor neben Linus-Suche', () => {
  beforeAll(async () => {
    tb = await startThunderbird({ extraAddons: [SEARCH_DIST] })
    mail = new MailClient(tb.marionette)
    await mail.init()
    await mail.addDefaultAccount()
    await mail.setWorkMode('editorOnly')
    await mail.clickNewButton()
    expect(await mail.waitForEditor()).toBe(1)
  })
  afterAll(async () => {
    await tb?.stop()
  })

  it('zeigt Linus-Suche als eigene Lasche im Dialog «Einstellungen»', async () => {
    await mail.runCommand('Einstellungen …')

    const shown = await mail.editorPage<{ tabs: string[]; text: string }>(`
      const doc = content.document;
      for (let i = 0; i < 100 && !doc.getElementById('${TAB}'); i++) {
        await new Promise((r) => setTimeout(r, 100));
      }
      const tab = doc.getElementById('${TAB}');
      if (!tab) throw new Error('Keine Lasche für Linus-Suche');
      tab.click();
      await new Promise((r) => setTimeout(r, 300));
      const result = {
        tabs: [...doc.querySelectorAll('[role="tab"]')].map((entry) => entry.textContent),
        text: doc.getElementById('settings-panel').textContent,
      };
      const buttons = [...doc.querySelectorAll('dialog[open] .answers button')];
      buttons.find((button) => button.textContent === 'Schliessen').click();
      await new Promise((r) => setTimeout(r, 200));
      return result;
    `)

    expect(shown.tabs.slice(0, 2)).toEqual(['Linus-Editor', 'Linus-Suche'])
    expect(shown.text).toContain('gehören zu Linus-Suche')
  })

  it('zeigt im Befehlsmenü des Editors die vier Befehle von Linus-Suche', async () => {
    const origins = await mail.editorPage<string[]>(`
      const doc = content.document;
      doc.querySelector('[data-command="view.palette"]').click();
      for (let i = 0; i < 50; i++) {
        await new Promise((r) => setTimeout(r, 100));
        const origins = [...doc.querySelectorAll('.palette .entry .origin')];
        if (origins.length > 0) return origins.map((origin) => origin.textContent);
      }
      return [];
    `)

    expect(origins).toEqual(['Linus-Suche', 'Linus-Suche', 'Linus-Suche', 'Linus-Suche'])
  })
})
