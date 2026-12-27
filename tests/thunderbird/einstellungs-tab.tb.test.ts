// Der Schraubenschlüssel in Thunderbirds Add-on-Verwaltung öffnet einen eigenen Tab, der nur den
// Dialog «Einstellungen» zeigt (`options_ui`). Der Test nimmt denselben Weg wie die
// Add-on-Verwaltung: die Seite aus den Angaben des Add-ons, als Tab des Hauptfensters.
import fs from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const MAIL_ID = 'mail-addin@lod911'
const VERSION = JSON.parse(fs.readFileSync('package.json', 'utf8')).version as string

let tb: RunningThunderbird
let mail: MailClient

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function until<T>(what: string, check: () => Promise<T | null | false>): Promise<T> {
  const deadline = Date.now() + 20_000
  for (;;) {
    const value = await check().catch(() => null)
    if (value) return value
    if (Date.now() > deadline) throw new Error(`Zeit abgelaufen: ${what}`)
    await sleep(150)
  }
}

const TABMAIL = `Services.wm.getMostRecentWindow('mail:3pane').document.getElementById('tabmail')`
const currentUrl = () =>
  mail.chrome<string>(`return ${TABMAIL}.currentTabInfo.browser?.currentURI?.spec ?? '';`)
const isSettingsTab = async () => (await currentUrl()).endsWith('/settings/settings.html')

/**
 * Skript in der Seite des gezeigten Tabs. Sie läuft in einem eigenen Prozess; hinein führt nur
 * ein Frame-Skript. `content` ist das Fenster der Seite.
 */
const inTab = <T>(body: string) =>
  mail.chrome<T>(
    `const [pageBody] = arguments;
     const mainWin = Services.wm.getMostRecentWindow('mail:3pane');
     const mm = ${TABMAIL}.currentTabInfo.browser.messageManager;
     const topic = 'test:' + Math.random().toString(36).slice(2);
     const result = await new Promise((resolve) => {
       const timer = mainWin.setTimeout(() => resolve({ ok: false, error: 'keine Antwort' }), 10000);
       mm.addMessageListener(topic, function listener(message) {
         mm.removeMessageListener(topic, listener);
         mainWin.clearTimeout(timer);
         resolve(message.data);
       });
       const code = '(async () => {' + pageBody + '})().then('
         + '(value) => sendAsyncMessage(' + JSON.stringify(topic) + ', { ok: true, value: JSON.stringify(value ?? null) }),'
         + '(error) => sendAsyncMessage(' + JSON.stringify(topic) + ', { ok: false, error: String(error && error.message || error) }))';
       mm.loadFrameScript('data:,' + encodeURIComponent(code), false);
     });
     if (!result.ok) throw new Error('Fehler in der Seite: ' + result.error);
     return JSON.parse(result.value);`,
    [body],
  )
const texts = (selector: string) =>
  inTab<string[]>(
    `return [...content.document.querySelectorAll(${JSON.stringify(selector)})].map((each) => each.textContent);`,
  )
const click = (selector: string) =>
  inTab<boolean>(
    `const found = content.document.querySelector(${JSON.stringify(selector)});
     found?.click();
     return Boolean(found);`,
  )

beforeAll(async () => {
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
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
      [MAIL_ID],
    )
    expect(options.url).toMatch(/\/settings\/settings\.html$/)
    expect(options.inTab).toBe(true)
  })

  it('öffnet nur den Dialog, mit Linus-Editor zuoberst, ohne Verfassen-Fenster', async () => {
    await mail.chrome(
      `const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
       const addon = await AddonManager.getAddonByID(arguments[0]);
       const { extension } = WebExtensionPolicy.getByID(arguments[0]);
       Services.wm.getMostRecentWindow('mail:3pane').switchToTabHavingURI(addon.optionsURL, true, {
         triggeringPrincipal: extension.principal,
       });`,
      [MAIL_ID],
    )
    await until('Tab «Einstellungen»', isSettingsTab)
    await until('Dialog', async () => (await texts('.lsd.page .setd h2')).includes('Einstellungen'))

    expect(await texts('.setd .setn .grp')).toEqual(['Linus-Editor'])
    expect(await texts('.setd .setn [role="tab"]')).toEqual([
      'Arbeitsweise',
      'Text',
      'Antworten und Senden',
      'Bilder und Sicherung',
      'Übertragen',
      'Über',
    ])
    expect(
      await mail.chrome<number>(`return [...Services.wm.getEnumerator('msgcompose')].length;`),
    ).toBe(0)
    // Über dem Dialog steht keine Zeile mit der Adresse moz-extension://…
    await until('Adresszeile ausgeblendet', async () => {
      const isShown = await mail.chrome<boolean>(
        `const toolbox = ${TABMAIL}.currentTabInfo.browser
           .closest('.contentTabInstance')?.querySelector('.contentTabToolbox');
         return Boolean(toolbox) && toolbox.getBoundingClientRect().height > 0;`,
      )
      return !isShown
    })
  })

  it('speichert eine Änderung: «Editor und Thunderbird-Fenster» gilt danach', async () => {
    await inTab(
      `const select = content.document.querySelector('.setd [data-row="workMode"] select');
       select.value = 'sideBySide';
       select.dispatchEvent(new content.Event('change', { bubbles: true }));`,
    )
    const stored = await until('gespeicherte Arbeitsweise', () =>
      inTab<string | null>(
        `const all = await content.wrappedJSObject.messenger.storage.local.get(null);
         const found = Object.values(all).find((value) => value && value.workMode);
         return found?.workMode === 'sideBySide' ? 'sideBySide' : null;`,
      ),
    )
    expect(stored).toBe('sideBySide')
  })

  it('zeigt unter «Über» die installierte Version', async () => {
    await click('.setd #settings-tab-about')
    const panel = await until('«Über»', async () => {
      const [text = ''] = await texts('.setd .abt .apan')
      return text.includes('Based on Linus-Mail,') ? text : null
    })
    expect(panel).toContain(`Version ${VERSION}`)
  })

  it('schliesst den Tab mit «Schliessen»', async () => {
    await click('.setd .shead .ib')
    await until('Tab zu', async () => !(await isSettingsTab()))
  })
})
