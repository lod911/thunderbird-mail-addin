// S10.1 im echten Thunderbird: Quick Actions als Knöpfe der obersten Symbolleiste. Der User setzt sie
// im Dialog «Symbolleiste anpassen»; sie überstehen Neustart, Update und Aus- und Einschalten.
// Mehr Neustarts, als Messung des Wettlaufs beim Start:
//   TB_RESTARTS=20 npm run test:tb quick-actions -- -t Neustart
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { packXpi } from '../../scripts/pack-xpi'
import type { MailAction } from '../../src/core/mail-actions/mail-actions'
import { MailClient } from './mail-client'
import { buildLanguagePack, switchLanguage, WRITE, writeLabel } from './second-language'
import {
  ADDON_DIR,
  ADDON_ID,
  ARTIFACTS_DIR,
  type RunningThunderbird,
  startThunderbird,
} from './thunderbird'

const RESTARTS = Number(process.env.TB_RESTARTS ?? 2)
const POLL = { timeout: 20_000 }

const action = (id: string, name: string, color: string): MailAction => ({
  id,
  name,
  color,
  accountId: 'account2',
  folderPath: `/${id}`,
})
const DONE = action('erledigt', 'Erledigt', '#1a7f37')
const TRICKY = action('sonder', '{ $x } "A" \\ <b>& ÄÖ 🎉 = .y', '#cf222e')

interface ToolbarButton {
  name: string
  title: string
  color: string
  icon: string
  disabled: boolean
}
interface PaletteEntry {
  id: string
  name: string
  color: string
  icon: string
  place: string
}

const RGB: Record<string, string> = {
  '#1a7f37': 'rgb(26, 127, 55)',
  '#cf222e': 'rgb(207, 34, 46)',
  '#0969da': 'rgb(9, 105, 218)',
}
const buttonOf = ({ name, color }: MailAction): ToolbarButton => ({
  name,
  title: name,
  color: RGB[color] ?? color,
  icon: expect.stringContaining('folder'),
  disabled: false,
})

const HELPERS = `
  const PREFIX = 'mail-addin-action-';
  const { getState, storeState } = ChromeUtils.importESModule('resource:///modules/CustomizationState.mjs');
  const mainWindows = () => [...Services.wm.getEnumerator('mail:3pane')];
  const shownItems = (win) =>
    [...win.document.querySelectorAll('#unifiedToolbarContent > li[item-id^="' + PREFIX + '"]')]
      .filter((li) => !li.hidden);
  const toolbarReady = (win) =>
    waitFor(() => win.document.readyState === 'complete' && win.gSpacesToolbar?.isLoaded
      && win.document.querySelector('#unifiedToolbarContent > li'), 'Symbolleiste');
  const look = (icon) => {
    const style = icon.ownerDocument.defaultView.getComputedStyle(icon);
    return { color: style.stroke, icon: style.content };
  };
`

class Toolbar {
  constructor(private readonly mail: MailClient) {}

  run<T>(body: string, args: unknown[] = []): Promise<T> {
    return this.mail.chrome<T>(`${HELPERS}\n${body}`, args)
  }

  /** Speichert wie das Add-in selbst, samt der Meldung an sein Hintergrundskript. */
  save(value: unknown): Promise<void> {
    return this.changeStorage('set({ mailActions: arguments[0] })', [value])
  }

  /** Als wäre noch nie etwas gespeichert worden */
  clearStorage(): Promise<void> {
    return this.changeStorage(`remove('mailActions')`)
  }

  private changeStorage(change: string, args: unknown[] = []): Promise<void> {
    return this.run(
      `
      const { extension } = WebExtensionPolicy.getByID('${ADDON_ID}');
      const { ExtensionStorageIDB } =
        ChromeUtils.importESModule('resource://gre/modules/ExtensionStorageIDB.sys.mjs');
      const db = await ExtensionStorageIDB.open(ExtensionStorageIDB.getStoragePrincipal(extension));
      const changes = await db.${change};
      if (changes) ExtensionStorageIDB.notifyListeners(extension.id, changes);
      `,
      args,
    )
  }

  /** Speichert und wartet, bis genau diese Knöpfe zu haben sind. */
  async offer(actions: MailAction[]): Promise<void> {
    await this.save(actions)
    await this.run(
      `
      const { default: items } =
        ChromeUtils.importESModule('resource:///modules/CustomizableItemsDetails.mjs');
      const [ids] = arguments;
      await waitFor(() => items.map(({ id }) => id).filter((id) => id.startsWith(PREFIX))
        .join() === ids.map((id) => PREFIX + id).join(), 'Angebot');
      `,
      [actions.map(({ id }) => id)],
    )
  }

  /** Was der Dialog «Symbolleiste anpassen» im Bereich «E-Mail» anbietet. */
  offered(windowIndex = 0): Promise<PaletteEntry[]> {
    return this.run(
      `
      const win = mainWindows()[arguments[0]];
      await toolbarReady(win);
      await win.document.querySelector('unified-toolbar').showCustomization();
      const root = await waitFor(() =>
        win.document.querySelector('#unified-toolbar-customization-pane-mail')?.shadowRoot, 'Dialog');
      await waitFor(() => root.querySelector('.generic-palette li .preview-label')?.textContent,
        'Angebot im Dialog');
      await new Promise((r) => setTimeout(r, 700));
      const entries = [...root.querySelectorAll('li[item-id^="' + PREFIX + '"]')].map((li) => ({
        id: li.getAttribute('item-id').slice(PREFIX.length),
        name: li.querySelector('.preview-label').textContent,
        ...look(li.querySelector('.preview-icon')),
        place: li.closest('.generic-palette') ? 'Für alle Bereiche verfügbar'
          : li.closest('.space-specific-palette') ? 'Nur für diesen Bereich' : 'gesetzt',
      }));
      win.document.querySelector('#unifiedToolbarCustomizationCancel').click();
      await new Promise((r) => setTimeout(r, 300));
      return entries;
      `,
      [windowIndex],
    )
  }

  /** Setzt einen Knopf, wie der User: im Dialog hinzufügen und speichern. */
  place(id: string): Promise<void> {
    return this.run(
      `
      const win = mainWindows()[0];
      await toolbarReady(win);
      await win.document.querySelector('unified-toolbar').showCustomization();
      const pane = await waitFor(() =>
        win.document.querySelector('#unified-toolbar-customization-pane-mail'), 'Dialog');
      const li = await waitFor(() => pane.shadowRoot?.querySelector(
        '.generic-palette li[item-id="' + PREFIX + arguments[0] + '"]'), 'Knopf im Dialog');
      li.parentElement.primaryAction(li);
      await waitFor(() => pane.itemIds.includes(PREFIX + arguments[0]), 'Knopf im Ziel');
      win.document.querySelector('unified-toolbar-customization button[type="submit"]').click();
      await waitFor(() => shownItems(win).some((li) =>
        li.getAttribute('item-id') === PREFIX + arguments[0]), 'Knopf in der Leiste');
      `.replaceAll('arguments[0]', JSON.stringify(id)),
    )
  }

  /** Eigene Knöpfe in der Leiste; wartet, bis es so viele sind. */
  async buttons(count: number, windowIndex = 0): Promise<ToolbarButton[]> {
    return this.run(
      `
      const [count, index] = arguments;
      const win = await waitFor(() => mainWindows()[index], 'Hauptfenster');
      await toolbarReady(win);
      const drawn = () => shownItems(win).filter((li) => li.querySelector('button'));
      await waitFor(() => drawn().length === count, 'Knöpfe in der Leiste: ' + count).catch(() => {});
      await new Promise((r) => setTimeout(r, 300));
      return drawn().map((li) => {
        const button = li.querySelector('button');
        return {
          name: button.textContent.trim(),
          title: button.title,
          ...look(button.querySelector('.button-icon')),
          disabled: button.disabled,
        };
      });
      `,
      [count, windowIndex],
    )
  }

  /** Klickt den Knopf und liefert, was beim Hintergrundskript ankommt. */
  click(id: string, windowIndex: number): Promise<{ id: string; isClickedWindow: boolean }> {
    return this.run(
      `
      const [id, index] = arguments;
      const win = mainWindows()[index];
      const { extension } = WebExtensionPolicy.getByID('${ADDON_ID}');
      const windowId = extension.windowManager.getWrapper(win).id;
      win.document.querySelector(
        '#unifiedToolbarContent li[item-id="' + PREFIX + id + '"] button').click();
      const browser = await waitFor(() => extension.backgroundContext?.xulBrowser, 'Hintergrundskript');
      // Seine Meldungen liegen im Prozess, in dem es läuft
      const code = 'const storage = Cc["@mozilla.org/consoleAPI-storage;1"].getService(Ci.nsIConsoleAPIStorage);'
        + 'sendAsyncMessage("quick-action-clicks", storage.getEvents().map((e) => [...e.arguments])'
        + '.filter(([text]) => String(text).includes("Quick Action angeklickt")))';
      let clicks = [];
      browser.messageManager.addMessageListener('quick-action-clicks', ({ data }) => { clicks = data; });
      await waitFor(() => {
        browser.messageManager.loadFrameScript('data:,' + encodeURIComponent(code), false);
        return clicks.length;
      }, 'Klick im Hintergrundskript');
      const [, clickedId, clickedWindow] = clicks.at(-1);
      return { id: clickedId, isClickedWindow: clickedWindow === windowId };
      `,
      [id, windowIndex],
    )
  }

  /** Ruft die Schnittstelle im Hintergrundskript auf; von sich aus sperrt das Add-in noch nichts. */
  lock(windowIndex: number, reasons: Record<string, string>): Promise<void> {
    return this.run(
      `
      const [index, reasons] = arguments;
      const { extension } = WebExtensionPolicy.getByID('${ADDON_ID}');
      const windowId = extension.windowManager.getWrapper(mainWindows()[index]).id;
      await extension.wakeupBackground();
      const { messageManager } = extension.backgroundContext.xulBrowser;
      const answer = new Promise((resolve) =>
        messageManager.addMessageListener('quick-actions-locked', ({ data }) => resolve(data)));
      // Frame-Skripte liest Thunderbird nicht als UTF-8
      const call = JSON.stringify([windowId, reasons])
        .replace(/[\\u0080-\\uffff]/g, (c) => '\\\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
      messageManager.loadFrameScript('data:,' + encodeURIComponent(
        'content.wrappedJSObject.messenger.mailActions.lockButtons(...Cu.cloneInto(' + call + ', content))'
        + '.then(() => "", String).then((error) => sendAsyncMessage("quick-actions-locked", error))',
      ), false);
      const error = await answer;
      if (error) throw new Error(error);
      `,
      [windowIndex, reasons],
    )
  }

  /** «Entfernen» in der Add-on-Verwaltung: erst vorgemerkt mit «Rückgängig», dann endgültig */
  uninstall(step: 'uninstall(true)' | 'cancelUninstall()' | 'uninstall()'): Promise<void> {
    return this.run(`
      const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
      await (await AddonManager.getAddonByID('${ADDON_ID}')).${step};
      await new Promise((r) => setTimeout(r, 1000));
    `)
  }

  /** Belegung der Leiste im Bereich «E-Mail», wie Thunderbird sie speichert */
  layout(): Promise<string[]> {
    return this.run('return getState().mail ?? [];')
  }

  leftovers(): Promise<{ state: string; templates: number; items: number; pref: boolean }> {
    return this.run(`
      const [win] = mainWindows();
      return {
        state: Object.values(getState()).flat().filter((id) => id.startsWith(PREFIX)).join(),
        templates: win.document.querySelectorAll('template[id^="' + PREFIX + '"]').length,
        items: win.document.querySelectorAll('li[item-id^="' + PREFIX + '"]').length,
        pref: Services.prefs.prefHasUserValue('extensions.mail-addin.mailActions'),
      };
    `)
  }

  openSecondWindow(): Promise<void> {
    return this.run(`
      const [win] = mainWindows();
      win.openDialog('chrome://messenger/content/messenger.xhtml', '_blank', 'chrome,all,dialog=no', null);
      await toolbarReady(await waitFor(() => mainWindows()[1], 'zweites Hauptfenster'));
    `)
  }

  closeSecondWindow(): Promise<void> {
    return this.run(`
      const second = mainWindows()[1];
      second?.close();
      await waitFor(() => mainWindows().length === 1, 'zweites Hauptfenster zu');
    `)
  }

  /** Meldungen der Fehlerkonsole zu den Knöpfen */
  problems(): Promise<string[]> {
    return this.run(`
      const { ConsoleAPIStorage } = { ConsoleAPIStorage:
        Cc['@mozilla.org/consoleAPI-storage;1'].getService(Ci.nsIConsoleAPIStorage) };
      const api = ConsoleAPIStorage.getEvents()
        .filter(({ level }) => level === 'error')
        .map(({ arguments: parts }) => parts.map(String).join(' '));
      return [...api, ...Services.console.getMessageArray().map((m) => m.message ?? String(m))]
        .filter((text) => /Quick Action|mail-addin-action/.test(text));
    `)
  }
}

let tb: RunningThunderbird | null = null
let mail: MailClient
let toolbar: Toolbar

async function start(options: Parameters<typeof startThunderbird>[0]): Promise<void> {
  tb = await startThunderbird(options)
  mail = new MailClient(tb.marionette)
  await mail.init()
  toolbar = new Toolbar(mail)
}
async function stop(): Promise<void> {
  await tb?.stop()
  tb = null
}

describe('Quick Actions im laufenden Thunderbird', () => {
  beforeAll(() => start({}))
  afterAll(stop)

  it('bietet jede Quick Action im Anpassen-Dialog für alle Bereiche an, mit Name und Farbe', async () => {
    await toolbar.save([DONE, TRICKY])

    await expect
      .poll(() => toolbar.offered(), POLL)
      .toEqual(
        [DONE, TRICKY].map(({ id, name, color }) => ({
          id,
          name,
          color: RGB[color],
          icon: expect.stringContaining('folder'),
          place: 'Für alle Bereiche verfügbar',
        })),
      )
    expect(await toolbar.buttons(0)).toEqual([])
  })

  describe('mit gesetztem Knopf', () => {
    beforeAll(async () => {
      await toolbar.offer([DONE, TRICKY])
      await toolbar.place(DONE.id)
      await toolbar.place(TRICKY.id)
    })
    beforeEach(() => toolbar.offer([DONE, TRICKY]))
    afterEach(() => toolbar.closeSecondWindow())

    it('zeigt ihn mit Ordnersymbol, Farbe und wörtlichem Namen in der Leiste', async () => {
      expect(await toolbar.buttons(2)).toEqual([buttonOf(DONE), buttonOf(TRICKY)])
    })

    it('zeigt ihn auch in einem zweiten Hauptfenster', async () => {
      await toolbar.openSecondWindow()

      expect(await toolbar.buttons(2, 1)).toEqual([buttonOf(DONE), buttonOf(TRICKY)])
    })

    it('meldet den Klick mit Kennung und Hauptfenster, auch einem schlafenden Hintergrundskript', async () => {
      await toolbar.openSecondWindow()
      await toolbar.buttons(2, 1)
      await mail.stopBackground()

      expect(await toolbar.click(DONE.id, 1)).toEqual({ id: DONE.id, isClickedWindow: true })
    })

    it('benennt und färbt ohne Neustart in allen Hauptfenstern um', async () => {
      await toolbar.openSecondWindow()
      const renamed = { ...DONE, name: 'Abgelegt', color: '#0969da' }

      await toolbar.save([renamed, TRICKY])

      for (const index of [0, 1]) {
        await expect
          .poll(() => toolbar.buttons(2, index), POLL)
          .toEqual([buttonOf(renamed), buttonOf(TRICKY)])
        expect((await toolbar.offered(index)).map(({ name, color }) => [name, color])).toEqual([
          ['Abgelegt', RGB['#0969da']],
          [TRICKY.name, RGB[TRICKY.color]],
        ])
      }
    })

    it('sperrt einen Knopf nur im gemeinten Hauptfenster und zeigt den Grund im Tooltip', async () => {
      await toolbar.openSecondWindow()
      await toolbar.buttons(2, 1)

      await toolbar.lock(1, { [DONE.id]: 'Keine Mail gewählt' })

      expect(await toolbar.buttons(2, 1)).toEqual([
        { ...buttonOf(DONE), title: 'Keine Mail gewählt', disabled: true },
        buttonOf(TRICKY),
      ])
      expect(await toolbar.buttons(2, 0)).toEqual([buttonOf(DONE), buttonOf(TRICKY)])

      await toolbar.lock(1, {})
      expect(await toolbar.buttons(2, 1)).toEqual([buttonOf(DONE), buttonOf(TRICKY)])
    })

    it('behält Platz und Knopf beim Aus- und Einschalten des Add-ins', async () => {
      const layout = await toolbar.layout()

      await mail.setAddonEnabled(false)
      expect(await toolbar.leftovers()).toMatchObject({ templates: 0, items: 0 })
      await mail.setAddonEnabled(true)

      expect(await toolbar.buttons(2)).toEqual([buttonOf(DONE), buttonOf(TRICKY)])
      expect(await toolbar.layout()).toEqual(layout)
    })

    it('nimmt eine gelöschte Quick Action aus allen Hauptfenstern und aus der Belegung', async () => {
      await toolbar.openSecondWindow()
      await toolbar.buttons(2, 1)

      await toolbar.save([TRICKY])

      await expect.poll(() => toolbar.buttons(1, 0), POLL).toEqual([buttonOf(TRICKY)])
      expect(await toolbar.buttons(1, 1)).toEqual([buttonOf(TRICKY)])
      expect((await toolbar.offered()).map(({ id }) => id)).toEqual([TRICKY.id])
      expect(await toolbar.layout()).not.toContain(`mail-addin-action-${DONE.id}`)
    })

    it('übergeht kaputte Einträge im Speicher', async () => {
      await toolbar.save([TRICKY, { id: 'x', name: 7 }, null])

      await expect
        .poll(async () => (await toolbar.offered()).map(({ id }) => id), POLL)
        .toEqual([TRICKY.id])
      expect(await toolbar.buttons(1)).toEqual([buttonOf(TRICKY)])
    })

    it('behält Knöpfe und Plätze, wenn der Speicher unlesbar oder leer ist', async () => {
      await toolbar.offer([DONE])
      await toolbar.place(DONE.id)
      const layout = await toolbar.layout()

      for (const breakStorage of [() => toolbar.save('kaputt'), () => toolbar.clearStorage()]) {
        await breakStorage()
        await mail.setAddonEnabled(false)
        await mail.setAddonEnabled(true)
        // Das Hintergrundskript liest den Speicher erst nach dem Einschalten
        await new Promise((done) => setTimeout(done, 2000))

        expect(await toolbar.buttons(1)).toEqual([buttonOf(DONE)])
        expect(await toolbar.layout()).toEqual(layout)
      }
    })
  })

  it('lässt beim Entfernen des Add-ins nichts in der Leiste zurück', async () => {
    await toolbar.offer([])
    await toolbar.offer([DONE])
    await toolbar.place(DONE.id)

    await toolbar.uninstall('uninstall(true)')
    expect(await toolbar.leftovers()).toMatchObject({ templates: 0, items: 0 })
    await toolbar.uninstall('cancelUninstall()')
    expect(await toolbar.buttons(1)).toEqual([buttonOf(DONE)])

    await toolbar.uninstall('uninstall(true)')
    await toolbar.uninstall('uninstall()')

    expect(await toolbar.leftovers()).toEqual({ state: '', templates: 0, items: 0, pref: false })
    expect(await toolbar.offered()).toEqual([])
  })
})

describe('Gesetzte Knöpfe nach Neustart und Update', () => {
  const file = (version: string) => path.join(ARTIFACTS_DIR, `quick-actions-${version}.xpi`)
  let profileDir: string
  let layout: string[]

  const install = (xpi: string) =>
    tb?.marionette.send('Addon:Install', { path: xpi, temporary: false })

  beforeAll(async () => {
    await packXpi(ADDON_DIR, file('alt'))
    const nextDir = path.join(ARTIFACTS_DIR, 'quick-actions-neu')
    fs.cpSync(ADDON_DIR, nextDir, { recursive: true })
    const manifestFile = path.join(nextDir, 'manifest.json')
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
    fs.writeFileSync(manifestFile, JSON.stringify({ ...manifest, version: '99.0.0' }))
    await packXpi(nextDir, file('neu'))

    await start({ loadDevBuild: false })
    profileDir = tb?.profileDir ?? ''
    await install(file('alt'))
    await toolbar.offer([DONE, TRICKY])
    await toolbar.place(TRICKY.id)
    await toolbar.place(DONE.id)
    layout = await toolbar.layout()
    await stop()
  })
  afterEach(stop)

  it.each(Array.from({ length: RESTARTS }, (_, index) => index + 1))(
    'stehen nach Neustart %i am selben Platz, mit Symbol und Name',
    async () => {
      await start({ loadDevBuild: false, profileDir })

      expect(await toolbar.buttons(2)).toEqual([buttonOf(TRICKY), buttonOf(DONE)])
      expect(await toolbar.layout()).toEqual(layout)
      expect(await toolbar.problems()).toEqual([])
    },
  )

  it('starten auch mit unlesbar gemerkten Knöpfen und stehen danach wieder da', async () => {
    await start({ loadDevBuild: false, profileDir })
    await toolbar.run(`Services.prefs.setStringPref('extensions.mail-addin.mailActions', '[{');`)
    await stop()

    await start({ loadDevBuild: false, profileDir })

    expect(await toolbar.buttons(2)).toEqual([buttonOf(TRICKY), buttonOf(DONE)])
  })

  it('stehen nach einem Update des Add-ins am selben Platz', async () => {
    await start({ loadDevBuild: false, profileDir })
    await toolbar.buttons(2)

    await install(file('neu'))

    expect(await toolbar.buttons(2)).toEqual([buttonOf(TRICKY), buttonOf(DONE)])
    expect(await toolbar.layout()).toEqual(layout)
  })
})

describe('Unlesbar gemerkte Knöpfe', () => {
  const PREF = 'extensions.mail-addin.mailActions'
  const remembered = () => toolbar.run<string>(`return Services.prefs.getStringPref('${PREF}', '')`)
  afterEach(stop)

  it('melden sich nur einmal, auch wenn es keine Quick Actions gibt', async () => {
    const xpi = path.join(ARTIFACTS_DIR, 'quick-actions-gemerkt.xpi')
    await packXpi(ADDON_DIR, xpi)
    await start({ loadDevBuild: false })
    const profileDir = tb?.profileDir
    await tb?.marionette.send('Addon:Install', { path: xpi, temporary: false })
    await toolbar.save([])
    await toolbar.run(`Services.prefs.setStringPref('${PREF}', '[{');`)
    await stop()

    await start({ loadDevBuild: false, profileDir })
    expect((await toolbar.problems()).join('\n')).toContain('nicht lesbar')
    await expect.poll(remembered, POLL).toBe('[]')
    await stop()

    await start({ loadDevBuild: false, profileDir })
    await toolbar.buttons(0)
    expect(await toolbar.problems()).toEqual([])
  })
})

describe('Thunderbird in einer zweiten Sprache', () => {
  const install = (xpi: string, temporary: boolean) =>
    tb?.marionette.send('Addon:Install', { path: xpi, temporary })
  const offeredNames = async () => (await toolbar.offered()).map(({ name }) => name)

  beforeEach(() => start({ loadDevBuild: false }))
  afterEach(stop)

  it('behält seine eigenen Texte, mit und ohne Quick Actions, auch nach einem Neustart', async () => {
    const xpi = path.join(ARTIFACTS_DIR, 'quick-actions-sprache.xpi')
    await packXpi(ADDON_DIR, xpi)
    await install(await buildLanguagePack(mail), false)
    await switchLanguage(mail, 'second')
    expect(await writeLabel(mail)).toBe(WRITE.second)

    await install(xpi, false)
    expect(await writeLabel(mail)).toBe(WRITE.second)

    await toolbar.offer([DONE])
    expect(await writeLabel(mail)).toBe(WRITE.second)
    expect(await offeredNames()).toEqual([DONE.name])

    const profileDir = tb?.profileDir
    await stop()
    await start({ loadDevBuild: false, profileDir })
    expect(await writeLabel(mail)).toBe(WRITE.second)
    expect(await offeredNames()).toEqual([DONE.name])
  })

  it('wechselt sie auch, wenn die Sprache erst nach dem Add-in dazukommt', async () => {
    await install(ADDON_DIR, true)
    await toolbar.offer([DONE])
    await install(await buildLanguagePack(mail), false)

    await switchLanguage(mail, 'second')
    expect(await writeLabel(mail)).toBe(WRITE.second)
    expect(await offeredNames()).toEqual([DONE.name])

    await switchLanguage(mail, 'english')
    expect(await writeLabel(mail)).toBe(WRITE.english)
    expect(await offeredNames()).toEqual([DONE.name])
  })
})

describe('Scheitert das Einsetzen der Knöpfe', () => {
  afterAll(stop)

  it('läuft Linus-Mail weiter, und der Grund steht in der Fehlerkonsole', async () => {
    await start({ loadDevBuild: false })
    await toolbar.run(`
      Object.freeze(ChromeUtils.importESModule('resource:///modules/CustomizableItemsDetails.mjs').default);
    `)

    await tb?.marionette.send('Addon:Install', { path: ADDON_DIR, temporary: true })
    await toolbar.save([DONE])

    await expect
      .poll(async () => (await toolbar.problems()).join('\n'), POLL)
      .toMatch(/Quick Actions .*TypeError/)
    await mail.addDefaultAccount()
    await mail.openCompose('new')
    await mail.openEditor('button')
    expect(await mail.editorWindowCount()).toBe(1)
  })
})
