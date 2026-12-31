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
import { QuickActionBar } from './quick-action-bar'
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
const freeButtonOf = ({ name, color }: MailAction): ToolbarButton => ({
  name,
  title: name,
  color: RGB[color] ?? color,
  icon: expect.stringContaining('folder'),
  disabled: false,
})
/** Die Zielordner gibt es in diesem Profil nicht, die Knöpfe sind darum grau. */
const buttonOf = (action: MailAction): ToolbarButton => ({
  ...freeButtonOf(action),
  title: `«${action.name}» geht nicht: Den Zielordner gibt es nicht mehr.`,
  disabled: true,
})
/** Grau werden die Knöpfe erst, wenn das Hintergrundskript geantwortet hat. */
const expectButtons = (expected: ToolbarButton[], windowIndex = 0) =>
  expect.poll(() => toolbar.buttons(expected.length, windowIndex), POLL).toEqual(expected)

class Toolbar extends QuickActionBar {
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
      const button = drawnButton(win, id);
      // Grau, weil es den Zielordner nicht gibt; hier zählt nur, was ein Klick meldet
      button.removeAttribute('disabled');
      button.click();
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

  /** Belegung aller Bereiche, die der User geändert hat */
  layouts(): Promise<Record<string, string[]>> {
    return this.run('return getState();')
  }

  setLayouts(layouts: Record<string, string[]>): Promise<void> {
    return this.run('storeState(arguments[0]);', [layouts])
  }

  /** Thunderbirds Belegung für einen Bereich, den der User nie geändert hat */
  defaultLayout(space: string): Promise<string[]> {
    return this.run(
      `return ChromeUtils.importESModule('resource:///modules/CustomizableItems.sys.mjs')
        .getDefaultItemIdsForSpace(arguments[0]);`,
      [space],
    )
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
      await expectButtons([buttonOf(DONE), buttonOf(TRICKY)])
    })

    it('zeigt ihn auch in einem zweiten Hauptfenster', async () => {
      await toolbar.openSecondWindow()

      await expectButtons([buttonOf(DONE), buttonOf(TRICKY)], 1)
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
        await expectButtons([buttonOf(renamed), buttonOf(TRICKY)], index)
        expect((await toolbar.offered(index)).map(({ name, color }) => [name, color])).toEqual([
          ['Abgelegt', RGB['#0969da']],
          [TRICKY.name, RGB[TRICKY.color]],
        ])
      }
    })

    it('behält Platz und Knopf beim Aus- und Einschalten des Add-ins', async () => {
      const layout = await toolbar.layout()

      await mail.setAddonEnabled(false)
      expect(await toolbar.leftovers()).toMatchObject({ templates: 0, items: 0 })
      await mail.setAddonEnabled(true)

      await expectButtons([buttonOf(DONE), buttonOf(TRICKY)])
      expect(await toolbar.layout()).toEqual(layout)
    })

    it('nimmt eine gelöschte Quick Action aus allen Hauptfenstern und aus der Belegung', async () => {
      await toolbar.openSecondWindow()
      await toolbar.buttons(2, 1)

      await toolbar.save([TRICKY])

      for (const index of [0, 1]) await expectButtons([buttonOf(TRICKY)], index)
      expect((await toolbar.offered()).map(({ id }) => id)).toEqual([TRICKY.id])
      expect(await toolbar.layout()).not.toContain(`mail-addin-action-${DONE.id}`)
    })

    it('übergeht kaputte Einträge im Speicher', async () => {
      await toolbar.save([TRICKY, { id: 'x', name: 7 }, null])

      await expect
        .poll(async () => (await toolbar.offered()).map(({ id }) => id), POLL)
        .toEqual([TRICKY.id])
      await expectButtons([buttonOf(TRICKY)])
    })

    it('behält Knöpfe und Plätze, wenn der Speicher unlesbar oder leer ist', async () => {
      await toolbar.offer([DONE])
      const layout = await toolbar.layout()

      for (const breakStorage of [() => toolbar.save('kaputt'), () => toolbar.clearStorage()]) {
        await breakStorage()
        await mail.setAddonEnabled(false)
        await mail.setAddonEnabled(true)
        // Das Hintergrundskript liest den Speicher erst nach dem Einschalten
        await new Promise((done) => setTimeout(done, 2000))

        // Ohne lesbare Quick Actions kennt das Add-in auch keinen Grund
        await expectButtons([freeButtonOf(DONE)])
        expect(await toolbar.layout()).toEqual(layout)
      }
    })
  })

  describe('mit gelöschter und zurückgeholter Quick Action', () => {
    const [done, tricky] = [DONE, TRICKY].map(({ id }) => `mail-addin-action-${id}`) as [
      string,
      string,
    ]
    afterEach(() => toolbar.closeSecondWindow())

    it('setzt ihren Knopf in allen Bereichen und Fenstern an dieselbe Stelle, auch nach dem Aufwachen', async () => {
      const layouts = {
        mail: ['spacer', 'search-bar', 'spacer', done, tricky],
        calendar: [done, 'search-bar'],
      }
      await toolbar.offer([DONE, TRICKY])
      await toolbar.setLayouts(layouts)
      await toolbar.openSecondWindow()
      await toolbar.offer([TRICKY])
      expect(await toolbar.layouts()).toEqual({
        mail: ['spacer', 'search-bar', 'spacer', tricky],
        calendar: ['search-bar'],
      })
      await mail.stopBackground()
      const renamed = { ...TRICKY, name: 'Umbenannt' }
      await toolbar.save([renamed])
      await expectButtons([buttonOf(renamed)])
      await mail.stopBackground()

      await toolbar.offer([DONE, renamed])

      expect(await toolbar.layouts()).toEqual(layouts)
      for (const index of [0, 1]) await expectButtons([buttonOf(DONE), buttonOf(renamed)], index)
    })

    it('setzt ihn in einer geänderten Leiste nach seinen früheren Nachbarn, sonst ans Ende', async () => {
      await toolbar.offer([DONE, TRICKY])
      await toolbar.setLayouts({
        mail: ['spacer', 'search-bar', done, tricky],
        calendar: ['search-bar', done, 'spacer'],
        tasks: ['search-bar', done],
      })
      await toolbar.offer([TRICKY])
      // Ohne Eintrag gilt für «Aufgaben» wieder Thunderbirds Standard
      await toolbar.setLayouts({ mail: [tricky, 'search-bar', 'spacer'], calendar: ['spacer'] })

      await toolbar.offer([DONE, TRICKY])

      const standard = await toolbar.defaultLayout('tasks')
      const afterSearch = standard.indexOf('search-bar') + 1
      expect(afterSearch).toBeGreaterThan(0)
      expect(await toolbar.layouts()).toEqual({
        mail: [tricky, 'search-bar', done, 'spacer'],
        calendar: ['spacer', done],
        tasks: standard.toSpliced(afterSearch, 0, done),
      })
    })

    describe('deren Knopf der User danach von Hand entfernt', () => {
      const withoutDone = { mail: ['search-bar', tricky] }
      beforeEach(async () => {
        const layouts = { mail: ['search-bar', done, tricky] }
        await toolbar.offer([DONE, TRICKY])
        await toolbar.setLayouts(layouts)
        await toolbar.offer([TRICKY])
        await toolbar.offer([DONE, TRICKY])
        expect(await toolbar.layouts()).toEqual(layouts)
        await toolbar.setLayouts(withoutDone)
      })

      it('setzt ihn bei der nächsten Änderung nicht wieder in die Leiste', async () => {
        const renamed = { ...TRICKY, name: 'Umbenannt' }
        await toolbar.save([DONE, renamed])
        await expect
          .poll(async () => (await toolbar.offered()).map(({ name }) => name), POLL)
          .toContain('Umbenannt')

        expect(await toolbar.layouts()).toEqual(withoutDone)
      })

      it('setzt ihn auch nach erneutem Löschen und Zurückholen nicht in die Leiste', async () => {
        await toolbar.offer([TRICKY])
        await toolbar.offer([DONE, TRICKY])

        expect(await toolbar.layouts()).toEqual(withoutDone)
      })
    })

    it('setzt ihn nicht in die Leiste, wenn er vor dem Löschen nicht dort war', async () => {
      const layouts = { mail: ['search-bar', tricky] }
      await toolbar.offer([DONE, TRICKY])
      await toolbar.setLayouts(layouts)

      await toolbar.offer([TRICKY])
      await toolbar.offer([DONE, TRICKY])

      expect(await toolbar.layouts()).toEqual(layouts)
    })
  })

  it('lässt beim Entfernen des Add-ins nichts in der Leiste zurück', async () => {
    await toolbar.offer([DONE])
    await toolbar.setLayouts({})
    await toolbar.place(DONE.id)

    await toolbar.uninstall('uninstall(true)')
    expect(await toolbar.leftovers()).toMatchObject({ templates: 0, items: 0 })
    await toolbar.uninstall('cancelUninstall()')
    await expectButtons([buttonOf(DONE)])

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

      await expectButtons([buttonOf(TRICKY), buttonOf(DONE)])
      expect(await toolbar.layout()).toEqual(layout)
      expect(await toolbar.problems()).toEqual([])
    },
  )

  it('starten auch mit unlesbar gemerkten Knöpfen und stehen danach wieder da', async () => {
    await start({ loadDevBuild: false, profileDir })
    await toolbar.run(`Services.prefs.setStringPref('extensions.mail-addin.mailActions', '[{');`)
    await stop()

    await start({ loadDevBuild: false, profileDir })

    await expectButtons([buttonOf(TRICKY), buttonOf(DONE)])
  })

  it('stehen nach einem Update des Add-ins am selben Platz', async () => {
    await start({ loadDevBuild: false, profileDir })
    await toolbar.buttons(2)

    await install(file('neu'))

    await expectButtons([buttonOf(TRICKY), buttonOf(DONE)])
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
