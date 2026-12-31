import type { MailClient } from './mail-client'
import { ADDON_ID } from './thunderbird'

const TABMAIL = `Services.wm.getMostRecentWindow('mail:3pane').document.getElementById('tabmail')`

export async function until<T>(what: string, check: () => Promise<T | null | false>): Promise<T> {
  const deadline = Date.now() + 20_000
  for (;;) {
    const value = await check().catch(() => null)
    if (value) return value
    if (Date.now() > deadline) throw new Error(`Zeit abgelaufen: ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
}

/** Der Tab «Einstellungen», wie ihn der Schraubenschlüssel in der Add-on-Verwaltung öffnet */
export class SettingsTab {
  constructor(private readonly mail: MailClient) {}

  async open(): Promise<void> {
    await this.mail.chrome(
      `const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
       const addon = await AddonManager.getAddonByID(arguments[0]);
       const { extension } = WebExtensionPolicy.getByID(arguments[0]);
       Services.wm.getMostRecentWindow('mail:3pane').switchToTabHavingURI(addon.optionsURL, true, {
         triggeringPrincipal: extension.principal,
       });`,
      [ADDON_ID],
    )
    await until('Tab «Einstellungen»', () => this.isShown())
    await until('Dialog', async () =>
      (await this.texts('.lsd.page .setd h2')).includes('Einstellungen'),
    )
  }

  async isShown(): Promise<boolean> {
    const url = await this.mail.chrome<string>(
      `return ${TABMAIL}.currentTabInfo.browser?.currentURI?.spec ?? '';`,
    )
    return url.endsWith('/settings/settings.html')
  }

  hasAddressBar(): Promise<boolean> {
    return this.mail.chrome<boolean>(
      `const toolbox = ${TABMAIL}.currentTabInfo.browser
         .closest('.contentTabInstance')?.querySelector('.contentTabToolbox');
       return Boolean(toolbox) && toolbox.getBoundingClientRect().height > 0;`,
    )
  }

  /**
   * Skript in der Seite des gezeigten Tabs. Sie läuft in einem eigenen Prozess; hinein führt nur
   * ein Frame-Skript. `content` ist das Fenster der Seite.
   */
  run<T>(body: string): Promise<T> {
    return this.mail.chrome<T>(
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
         // Ohne Zeichensatz läse Thunderbird Umlaute falsch
         mm.loadFrameScript('data:text/javascript;charset=utf-8,' + encodeURIComponent(code), false);
       });
       if (!result.ok) throw new Error('Fehler in der Seite: ' + result.error);
       return JSON.parse(result.value);`,
      [body],
    )
  }

  texts(selector: string): Promise<string[]> {
    return this.run(
      `return [...content.document.querySelectorAll(${JSON.stringify(selector)})].map((each) => each.textContent);`,
    )
  }

  /** Klickt, sobald es das Element gibt */
  async click(selector: string): Promise<void> {
    await until(selector, () =>
      this.run<boolean>(
        `const found = content.document.querySelector(${JSON.stringify(selector)});
         found?.click();
         return Boolean(found);`,
      ),
    )
  }

  async type(selector: string, text: string): Promise<void> {
    await this.run(
      `const field = content.document.querySelector(${JSON.stringify(selector)});
       field.value = ${JSON.stringify(text)};
       field.dispatchEvent(new content.Event('input', { bubbles: true }));`,
    )
  }
}
