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

  it('zeigt Linus-Suche als eigene Gruppe im Dialog «Einstellungen»', async () => {
    await mail.openSettings()

    const shown = await mail.editorPage<{ groups: string[]; text: string }>(`
      const doc = content.document;
      const TAB = '.setd [role="tab"][id^="settings-tab-search-"]';
      for (let i = 0; i < 100 && !doc.querySelector(TAB); i++) {
        await new Promise((r) => setTimeout(r, 100));
      }
      const tab = doc.querySelector(TAB);
      if (!tab) throw new Error('Keine Gruppe für Linus-Suche');
      tab.click();
      await new Promise((r) => setTimeout(r, 300));
      const result = {
        groups: [...doc.querySelectorAll('.setd button.grp')].map((entry) => entry.textContent),
        text: doc.getElementById('settings-panel').textContent,
      };
      doc.querySelector('.setd [data-act="close"]').click();
      await new Promise((r) => setTimeout(r, 200));
      return result;
    `)

    expect(shown.groups.slice(0, 2)).toEqual(['Linus-Editor', 'Linus-Suche'])
    expect(shown.text).toContain('gehören zum Add-in Linus-Suche')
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
