// Der Schraubenschlüssel in Thunderbirds Add-on-Verwaltung öffnet einen eigenen Tab, der nur den
// Dialog «Einstellungen» zeigt (`options_ui`). Der Test nimmt denselben Weg wie die
// Add-on-Verwaltung: die Seite aus den Angaben des Add-ons, als Tab des Hauptfensters.
import fs from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { SettingsTab, until } from './settings-tab'
import { ADDON_ID, type RunningThunderbird, startThunderbird } from './thunderbird'

const VERSION = JSON.parse(fs.readFileSync('package.json', 'utf8')).version as string

let tb: RunningThunderbird
let mail: MailClient
let tab: SettingsTab

beforeAll(async () => {
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  tab = new SettingsTab(mail)
})

afterAll(async () => {
  await tb?.stop()
})

describe('Tab «Einstellungen» über den Schraubenschlüssel', () => {
  it('die Add-on-Verwaltung kennt die Seite als eigenen Tab', async () => {
    const options = await mail.chrome<{ url: string; inTab: boolean }>(
      `const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
       const addon = await AddonManager.getAddonByID(arguments[0]);
       return { url: addon.optionsURL, inTab: addon.optionsType === AddonManager.OPTIONS_TYPE_TAB };`,
      [ADDON_ID],
    )
    expect(options.url).toMatch(/\/settings\/settings\.html$/)
    expect(options.inTab).toBe(true)
  })

  it('öffnet nur den Dialog, mit Linus-Mail zuoberst, ohne Verfassen-Fenster', async () => {
    await tab.open()

    expect(await tab.texts('.setd .setn .grp')).toEqual(['Linus-Mail'])
    expect(await tab.texts('.setd .setn .subgrp')).toEqual(['Linus-Editor'])
    expect(await tab.texts('.setd .setn [role="tab"]')).toEqual([
      'Arbeitsweise',
      'Text',
      'Antworten und Senden',
      'Bilder und Sicherung',
      'Übertragen',
      'Quick Actions',
      'Über',
    ])
    expect(
      await mail.chrome<number>(`return [...Services.wm.getEnumerator('msgcompose')].length;`),
    ).toBe(0)
    // Über dem Dialog steht keine Zeile mit der Adresse moz-extension://…
    await until('Adresszeile ausgeblendet', async () => !(await tab.hasAddressBar()))
  })

  it('speichert eine Änderung: «Editor und Thunderbird-Fenster» gilt danach', async () => {
    await tab.run(
      `const select = content.document.querySelector('.setd [data-row="workMode"] select');
       select.value = 'sideBySide';
       select.dispatchEvent(new content.Event('change', { bubbles: true }));`,
    )
    const stored = await until('gespeicherte Arbeitsweise', () =>
      tab.run<string | null>(
        `const all = await content.wrappedJSObject.messenger.storage.local.get(null);
         const found = Object.values(all).find((value) => value && value.workMode);
         return found?.workMode === 'sideBySide' ? 'sideBySide' : null;`,
      ),
    )
    expect(stored).toBe('sideBySide')
  })

  it('zeigt unter «Über» die installierte Version', async () => {
    await tab.click('.setd #settings-tab-about')
    const panel = await until('«Über»', async () => {
      const [text = ''] = await tab.texts('.setd .abt .apan')
      return text.includes('Based on Linus-Mail,') ? text : null
    })
    expect(panel).toContain(`Version ${VERSION}`)
  })

  it('schliesst den Tab mit «Schliessen»', async () => {
    await tab.click('.setd .shead .ib')
    await until('Tab zu', async () => !(await tab.isShown()))
  })
})
