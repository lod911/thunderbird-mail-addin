import type { MailAction } from '../../src/core/mail-actions/mail-actions'
import type { MailClient } from './mail-client'
import { ADDON_ID } from './thunderbird'

const HELPERS = `
  const PREFIX = 'mail-addin-action-';
  const { getState, storeState } = ChromeUtils.importESModule('resource:///modules/CustomizationState.mjs');
  const mainWindows = () => [...Services.wm.getEnumerator('mail:3pane')];
  const shownItems = (win) =>
    [...win.document.querySelectorAll('#unifiedToolbarContent > li[item-id^="' + PREFIX + '"]')]
      .filter((li) => !li.hidden);
  const drawnButton = (win, id) => win.document.querySelector(
    '#unifiedToolbarContent li[item-id="' + PREFIX + id + '"] button');
  const toolbarReady =(win) =>
    waitFor(() => win.document.readyState === 'complete' && win.gSpacesToolbar?.isLoaded
      && win.document.querySelector('#unifiedToolbarContent > li'), 'Symbolleiste');
  const look = (icon) => {
    const style = icon.ownerDocument.defaultView.getComputedStyle(icon);
    return { color: style.stroke, icon: style.content };
  };
`

/** Quick Actions speichern und als Knöpfe in die oberste Symbolleiste setzen, wie der User */
export class QuickActionBar {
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

  /** Was gerade gespeichert ist */
  saved(): Promise<MailAction[]> {
    return this.run(`
      const { extension } = WebExtensionPolicy.getByID('${ADDON_ID}');
      const { ExtensionStorageIDB } =
        ChromeUtils.importESModule('resource://gre/modules/ExtensionStorageIDB.sys.mjs');
      const db = await ExtensionStorageIDB.open(ExtensionStorageIDB.getStoragePrincipal(extension));
      return (await db.get('mailActions')).mailActions;
    `)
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

  /** Setzt einen Knopf, wie der User: im Dialog hinzufügen und speichern. */
  place(id: string): Promise<void> {
    return this.run(
      `
      const [id] = arguments;
      const [win] = mainWindows();
      await toolbarReady(win);
      await win.document.querySelector('unified-toolbar').showCustomization();
      const pane = await waitFor(() =>
        win.document.querySelector('#unified-toolbar-customization-pane-mail'), 'Dialog');
      const li = await waitFor(() => pane.shadowRoot?.querySelector(
        '.generic-palette li[item-id="' + PREFIX + id + '"]'), 'Knopf im Dialog');
      li.parentElement.primaryAction(li);
      await waitFor(() => pane.itemIds.includes(PREFIX + id), 'Knopf im Ziel');
      win.document.querySelector('unified-toolbar-customization button[type="submit"]').click();
      await waitFor(() => shownItems(win).some((li) =>
        li.getAttribute('item-id') === PREFIX + id), 'Knopf in der Leiste');
      `,
      [id],
    )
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
}
