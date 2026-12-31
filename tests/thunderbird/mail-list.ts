import { expect } from 'vitest'
import type { MailAction } from '../../src/core/mail-actions/mail-actions'
import type { MailActionMenuState } from '../../src/platform/mail-action-buttons'
import { QuickActionBar } from './quick-action-bar'
import { ADDON_ID } from './thunderbird'

/** Testkonto des Wegwerf-Profils */
export const ACCOUNT = 'account2'
export const LOCAL_FOLDERS = 'account1'
export const ACTION_ID = 'archiv'

/** Quick Action der Tests; das Ziel gibt jeder Test selbst an */
export const ACTION: MailAction = {
  id: ACTION_ID,
  name: 'Archiv',
  color: '#1a7f37',
  accountId: ACCOUNT,
  folderPath: '/fehlt',
}

/** Zustände ihres Knopfs */
export const FREE = { title: 'Archiv', disabled: false }
export const grey = (reason: string) => ({
  title: `«Archiv» geht nicht: ${reason}`,
  disabled: true,
})
export const FOLDER_MISSING = grey('Den Zielordner gibt es nicht mehr.')
export const OTHER_ACCOUNT = grey('Der Zielordner liegt in einem anderen Konto.')

const HELPERS = `
  const rootOf = (account) => MailServices.accounts.getAccount(account).incomingServer.rootFolder;
  // «Kunden/Muster» ist der Ordner «Muster» in «Kunden», '' das Konto selbst
  const folderOf = (path, account = '${ACCOUNT}') => path.split('/').filter(Boolean)
    .reduce((parent, name) => parent.getChildNamed(name), rootOf(account));
  const about3PaneOf = (index) =>
    mainWindows()[index].document.getElementById('tabmail').currentAbout3Pane;
  const subjectsOf = (folder) => [...folder.messages]
    .map((header) => header.mime2DecodedSubject + (header.isRead ? '' : ' (ungelesen)')).sort();
`

export interface TestMail {
  subject: string
  /** Betreff der Mail, auf die sie antwortet */
  answers?: string
}

/** Quelltext der Mail; die Stelle in der Liste bestimmt das Datum. */
export const sourceOf = ({ subject, answers }: TestMail, i: number): string =>
  [
    `Message-ID: <${subject}@example.com>`,
    `Date: ${new Date(Date.UTC(2026, 0, 1, 8, i)).toUTCString()}`,
    'From: Anna Beispiel <anna@example.com>',
    'To: Ben Muster <ben.muster@example.com>',
    `Subject: ${subject}`,
    ...(answers ? [`References: <${answers}@example.com>`] : []),
    'Content-Type: text/plain; charset=utf-8',
    '',
    `Text von ${subject}`,
    '',
  ].join('\r\n')

/** Mailliste der Hauptfenster und die Knöpfe der Quick Actions, bedient wie vom User */
export class MailList extends QuickActionBar {
  /** Konto, in dem Ordner ohne nähere Angabe liegen */
  account = ACCOUNT

  override run<T>(body: string, args: unknown[] = []): Promise<T> {
    return super.run<T>(`${HELPERS}\n${body}`, args)
  }

  /** Legt einen Ordner mit diesen Mails an, alle ungelesen, die erste am ältesten. */
  createFolder(name: string, mails: TestMail[] = [], account = this.account): Promise<void> {
    return this.run(
      `
      const [path, sources, account] = arguments;
      const end = path.lastIndexOf('/');
      const folder = folderOf(path.slice(0, Math.max(end, 0)), account)
        .QueryInterface(Ci.nsIMsgLocalMailFolder).createLocalSubfolder(path.slice(end + 1));
      folder.QueryInterface(Ci.nsIMsgLocalMailFolder);
      for (const source of sources) folder.addMessage(source);
      `,
      [name, mails.map(sourceOf), account],
    )
  }

  /** Richtet ein Konto auf dem lokalen IMAP-Testserver ein und ergibt seine Kennung. */
  addImapAccount(port: number): Promise<string> {
    return this.run(
      `
      const [port] = arguments;
      const { accounts } = MailServices;
      const server = accounts.createIncomingServer('testkonto-' + port, '127.0.0.1', 'imap');
      server.port = port;
      server.socketType = Ci.nsMsgSocketType.plain;
      server.authMethod = Ci.nsMsgAuthMethod.passwordCleartext;
      server.password = 'testwert';
      server.QueryInterface(Ci.nsIImapIncomingServer).offlineDownload = false;
      const account = accounts.createAccount();
      account.incomingServer = server;
      const identity = accounts.createIdentity();
      identity.email = 'testkonto@example.org';
      account.addIdentity(identity);
      return account.key;
      `,
      [port],
    )
  }

  /** Thunderbird sucht auf dem IMAP-Server nach neuen Ordnern. */
  discover(names: string[]): Promise<void> {
    return this.run(
      `
      const [account, names] = arguments;
      const root = rootOf(account);
      root.server.performExpand(mainWindows()[0].msgWindow);
      await waitFor(() => names.every((name) => root.containsChildNamed(name)), 'Ordner vom Server');
      `,
      [this.account, names],
    )
  }

  /** Zeigt den Ordner im Hauptfenster, nach Datum, die älteste Mail zuoberst, Threads zugeklappt. */
  async open(name: string, { windowIndex = 0, account = this.account } = {}): Promise<void> {
    await this.run(
      `
      const [name, index, account] = arguments;
      const pane = await waitFor(() => about3PaneOf(index)?.gViewWrapper !== undefined && about3PaneOf(index),
        'Mailansicht');
      const folder = folderOf(name, account);
      pane.displayFolder(folder.URI);
      await waitFor(() => pane.gFolder?.URI === folder.URI && pane.gDBView, 'Ordner ' + name);
      await new Promise((r) => setTimeout(r, 500));
      pane.gViewWrapper.showThreaded = true;
      pane.sortController.sortAscending();
      pane.gDBView.doCommand(Ci.nsMsgViewCommandType.collapseAll);
      await new Promise((r) => setTimeout(r, 300));
      `,
      [name, windowIndex, account],
    )
  }

  /** Markiert Mails in der Liste; ein zugeklappter Thread zählt als eine Zeile. */
  select(subjects: string[], windowIndex = 0): Promise<void> {
    return this.run(
      `
      const [subjects, index] = arguments;
      const pane = about3PaneOf(index);
      const rows = Array.from({ length: pane.gDBView.rowCount },
        (_, row) => pane.gDBView.getMsgHdrAt(row).mime2DecodedSubject);
      const wanted = subjects.map((subject) => rows.indexOf(subject));
      if (wanted.includes(-1)) throw new Error('Nicht in der Liste: ' + rows.join());
      pane.threadTree.selectedIndices = wanted;
      await new Promise((r) => setTimeout(r, 500));
      `,
      [subjects, windowIndex],
    )
  }

  selected(windowIndex = 0): Promise<string[]> {
    return this.run(
      `return about3PaneOf(arguments[0]).gDBView.getSelectedMsgHdrs()
        .map((header) => header.mime2DecodedSubject);`,
      [windowIndex],
    )
  }

  /** Klickt den Knopf, sobald er frei ist, `times` Mal unmittelbar hintereinander. */
  press({ windowIndex = 0, times = 1 } = {}): Promise<void> {
    return this.run(
      `
      const [id, index, times] = arguments;
      const button = await waitFor(() => mainWindows()[index].document.querySelector(
        '#unifiedToolbarContent li[item-id="' + PREFIX + id + '"] button:not([disabled])'), 'freier Knopf');
      for (let i = 0; i < times; i++) button.click();
      `,
      [ACTION_ID, windowIndex, times],
    )
  }

  /**
   * Klickt den grauen Knopf, als wäre er noch frei: Zwischen einer Änderung und dem Nachführen des
   * Knopfs kann der User klicken, und dann zählt allein die Prüfung beim Klick.
   */
  async pressOutdated(windowIndex = 0): Promise<void> {
    await expect
      .poll(() => this.button(windowIndex), { timeout: 10_000 })
      .toMatchObject({ disabled: true })
    await this.run(
      `
      const [id, index] = arguments;
      const button = drawnButton(mainWindows()[index], id);
      button.removeAttribute('disabled');
      button.click();
      button.setAttribute('disabled', '');
      `,
      [ACTION_ID, windowIndex],
    )
  }

  /** Wartet, bis der Knopf für die neue Auswahl nachgeführt und frei ist. */
  untilFree(windowIndex = 0): Promise<void> {
    return expect
      .poll(() => this.button(windowIndex), { timeout: 10_000 })
      .toMatchObject({ disabled: false })
  }

  /** Zustand des Knopfs; in Laschen, deren Leiste ihn nicht zeigt, jener der Vorlage */
  button(windowIndex = 0): Promise<{ title: string; disabled: boolean }> {
    return this.run(
      `
      const [id, index] = arguments;
      const win = mainWindows()[index];
      const button = drawnButton(win, id)
        ?? win.document.getElementById(PREFIX + id + '-template').content.firstElementChild;
      return { title: button.getAttribute('title'), disabled: button.hasAttribute('disabled') };
      `,
      [ACTION_ID, windowIndex],
    )
  }

  isButtonShown(): Promise<boolean> {
    return this.run(
      `return shownItems(mainWindows()[0]).some((li) =>
        li.getAttribute('item-id') === PREFIX + arguments[0] && li.getBoundingClientRect().width > 0);`,
      [ACTION_ID],
    )
  }

  /** Ruft das Experiment aus dem Hintergrundskript auf, wie das Befehlsmenü */
  private callFromBackground<T>(name: string, ...args: unknown[]): Promise<T> {
    return this.run(
      `
      const { extension } = WebExtensionPolicy.getByID('${ADDON_ID}');
      await extension.wakeupBackground();
      const { messageManager } = extension.backgroundContext.xulBrowser;
      const answer = new Promise((resolve) => {
        messageManager.addMessageListener('mail-actions-answer', function listener({ data }) {
          messageManager.removeMessageListener('mail-actions-answer', listener);
          resolve(data);
        });
      });
      const [name, args] = arguments;
      messageManager.loadFrameScript('data:,' + encodeURIComponent(
        '(async () => content.wrappedJSObject.messenger.mailActions.' + name
        + '(...Cu.cloneInto(' + JSON.stringify(args) + ', content)))()'
        + '.then((r) => JSON.stringify(r), (e) => JSON.stringify({ error: String(e) }))'
        + '.then((text) => sendAsyncMessage("mail-actions-answer", text))',
      ), false);
      return JSON.parse(await answer);
      `,
      [name, args],
    )
  }

  windowId(windowIndex: number): Promise<number> {
    return this.run(
      `return WebExtensionPolicy.getByID('${ADDON_ID}').extension
        .windowManager.getWrapper(mainWindows()[arguments[0]]).id;`,
      [windowIndex],
    )
  }

  /** Was das Befehlsmenü über ein Fenster erfährt; `null`: Es kam aus keinem Hauptfenster */
  menuState(windowId: number | null): Promise<MailActionMenuState | null> {
    return this.callFromBackground('getMenuState', windowId)
  }

  /** Führt eine Quick Action aus dem Befehlsmenü aus */
  runFromMenu(id: string, windowId: number, selection: string): Promise<string | null> {
    return this.callFromBackground('runAction', id, windowId, selection)
  }

  /** Öffnet die Mail in einem eigenen Tab, wie nach einem Doppelklick. */
  openInTab(folder: string, subject: string): Promise<void> {
    return this.run(
      `
      const [name, subject] = arguments;
      const tabmail = mainWindows()[0].document.getElementById('tabmail');
      const header = [...folderOf(name).messages].find((h) => h.mime2DecodedSubject === subject);
      tabmail.openTab('mailMessageTab', { messageURI: header.folder.getUriForMsg(header) });
      await waitFor(() => tabmail.currentTabInfo.mode.name === 'mailMessageTab'
        && tabmail.currentAboutMessage?.gMessage, 'Mail im eigenen Tab');
      await new Promise((r) => setTimeout(r, 500));
      `,
      [folder, subject],
    )
  }

  openTabWithoutMails(): Promise<void> {
    return this.run(`
      mainWindows()[0].document.getElementById('tabmail')
        .openTab('contentTab', { url: 'about:blank' });
    `)
  }

  closeOtherTabs(): Promise<void> {
    return this.run(`
      const tabmail = mainWindows()[0].document.getElementById('tabmail');
      tabmail.closeOtherTabs(tabmail.tabInfo[0]);
      await waitFor(() => tabmail.currentTabInfo === tabmail.tabInfo[0], 'erster Tab');
    `)
  }

  renameFolder(name: string, newName: string, account = this.account): Promise<void> {
    return this.run(
      'folderOf(arguments[0], arguments[2]).rename(arguments[1], mainWindows()[0].msgWindow);',
      [name, newName, account],
    )
  }

  /** Verschiebt den Ordner samt Unterordnern, wie mit der Maus; '' ist das Konto selbst. */
  moveFolder(path: string, target: string, targetAccount = this.account): Promise<void> {
    return this.run(
      `
      const [path, target, targetAccount, account] = arguments;
      await new Promise((resolve, reject) => MailServices.copy.copyFolder(
        folderOf(path, account), folderOf(target, targetAccount), true, {
          QueryInterface: ChromeUtils.generateQI(['nsIMsgCopyServiceListener']),
          onStartCopy() {},
          onProgress() {},
          setMessageKey() {},
          getMessageId() {},
          onStopCopy: (status) => Components.isSuccessCode(status)
            ? resolve() : reject(new Error('Ordner nicht verschoben: ' + status)),
        }, mainWindows()[0].msgWindow));
      `,
      [path, target, targetAccount, this.account],
    )
  }

  /** Löscht den Ordner wie der User und ergibt seinen Pfad im Papierkorb. */
  trashFolder(path: string): Promise<string> {
    return this.run(
      `
      const [path, account] = arguments;
      const folder = folderOf(path, account);
      const trash = rootOf(account).getFolderWithFlags(Ci.nsMsgFolderFlags.Trash);
      folder.deleteSelf(mainWindows()[0].msgWindow);
      await waitFor(() => trash.containsChildNamed(folder.name), 'Ordner im Papierkorb');
      return trash.name + '/' + folder.name;
      `,
      [path, this.account],
    )
  }

  removeAccount(account: string): Promise<void> {
    return this.run(
      'MailServices.accounts.removeAccount(MailServices.accounts.getAccount(arguments[0]), false);',
      [account],
    )
  }

  /** Ein weiteres Konto ohne Server, mit eigenen Ordnern auf diesem Computer */
  addLocalAccount(name: string): Promise<string> {
    return this.run(
      `
      const { accounts } = MailServices;
      const server = accounts.createIncomingServer(arguments[0], arguments[0] + '.example', 'none');
      const account = accounts.createAccount();
      account.incomingServer = server;
      return account.key;
      `,
      [name],
    )
  }

  /** Endgültig, nicht in den Papierkorb */
  deleteFolder(name: string): Promise<void> {
    return this.run(`
      const folder = folderOf(${JSON.stringify(name)});
      folder.parent.propagateDelete(folder, true);
    `)
  }

  /** Blättert mit der Pfeiltaste und misst, wie lange das Add-in dabei die Oberfläche aufhält. */
  pageDownBy(count: number): Promise<{ checks: number; longestMs: number; totalMs: number }> {
    return this.run(
      `
      const [count] = arguments;
      const { extension } = WebExtensionPolicy.getByID('${ADDON_ID}');
      const api = extension.apiManager.getAPI('mailActions', extension, 'addon_parent');
      const pane = about3PaneOf(0);
      const times = [];
      const { refresh } = api;
      api.refresh = function (...args) {
        const start = pane.performance.now();
        refresh.apply(this, args);
        times.push(pane.performance.now() - start);
      };
      try {
        const table = pane.threadTree.table.body;
        table.focus();
        for (let i = 0; i < count; i++) {
          for (const type of ['keydown', 'keyup'])
            table.dispatchEvent(new pane.KeyboardEvent(type, { key: 'ArrowDown', code: 'ArrowDown', bubbles: true, cancelable: true }));
          // So schnell wiederholt eine gehaltene Taste
          await new Promise((r) => setTimeout(r, 33));
        }
        await new Promise((r) => setTimeout(r, 1000));
      } finally {
        delete api.refresh;
      }
      const round = (ms) => Math.round(ms * 100) / 100;
      return {
        checks: times.length,
        longestMs: round(Math.max(0, ...times)),
        totalMs: round(times.reduce((sum, ms) => sum + ms, 0)),
      };
      `,
      [count],
    )
  }

  /** Betreffe im Ordner; ungelesene tragen einen Zusatz */
  contents(name: string, account = this.account): Promise<string[]> {
    return this.run('return subjectsOf(folderOf(...arguments));', [name, account])
  }

  /** Sonst hielte der nächste Test eine alte Meldung für seine eigene. */
  dismissNotices(): Promise<void> {
    return this.run('mainWindows()[0].specialTabs.msgNotificationBar.removeAllNotifications(true);')
  }

  /** Meldungen unten im Hauptfenster */
  notices(windowIndex = 0): Promise<string[]> {
    return this.run(
      `return [...mainWindows()[arguments[0]].document
        .querySelectorAll('#messenger-notification-bottom notification-message')]
        .map((notice) => notice.messageText.textContent.trim());`,
      [windowIndex],
    )
  }

  undoSteps(): Promise<number> {
    return this.run('return MailServices.txns.transactionManager.numberOfUndoItems;')
  }

  undo(): Promise<void> {
    return this.run(`
      about3PaneOf(0).threadTree.focus();
      mainWindows()[0].goDoCommand('cmd_undo');
    `)
  }

  /** Klick, den Thunderbird als zweiten eines Doppelklicks meldet */
  async pressAsSecondClick(): Promise<void> {
    await this.untilFree()
    await this.run(
      `
      const [win] = mainWindows();
      drawnButton(win, arguments[0])
        .dispatchEvent(new win.MouseEvent('click', { bubbles: true, detail: 2 }));
      `,
      [ACTION_ID],
    )
  }

  /** Klickt und tut gleich danach, noch im selben Augenblick, etwas anderes. */
  async pressAndThen(work: string, args: unknown[] = []): Promise<void> {
    await this.untilFree()
    await this.run(
      `
      const [id, ...args] = arguments;
      const { extension } = WebExtensionPolicy.getByID('${ADDON_ID}');
      const pane = about3PaneOf(0);
      drawnButton(mainWindows()[0], id).click();
      ${work}
      `,
      [ACTION_ID, ...args],
    )
  }

  /** Das Hintergrundskript schläft, wie 30 Sekunden nach seiner letzten Arbeit. */
  async stopBackground(): Promise<void> {
    await this.run(
      `await WebExtensionPolicy.getByID('${ADDON_ID}').extension.terminateBackground();`,
    )
    // Thunderbird lässt es laufen, solange es noch etwas zu tun hat, und sagt es nicht
    expect(await this.backgroundState()).toBe('stopped')
  }

  backgroundState(): Promise<string> {
    return this.run(`return WebExtensionPolicy.getByID('${ADDON_ID}').extension.backgroundState;`)
  }

  /** Das Hintergrundskript schläft und wacht während `work` nicht auf, kann also nicht antworten. */
  async withSilentBackground(work: () => Promise<void>): Promise<void> {
    const extension = `const { extension } = WebExtensionPolicy.getByID('${ADDON_ID}');`
    await this.stopBackground()
    await this.run(`
      ${extension}
      const { emit } = extension;
      extension.emit = function (name, ...args) {
        return name === 'background-script-event' ? undefined : emit.call(this, name, ...args);
      };
    `)
    try {
      await work()
    } finally {
      // Thunderbird weckt nur einmal und wartet dann auf den Start; der verschluckte wird nachgeholt
      await this.run(`
        ${extension}
        delete extension.emit;
        extension.emit('background-script-event');
      `)
    }
  }

  /** Das Hintergrundskript endet, sobald der erste Ordner verschoben ist. */
  stopBackgroundAfterFirstFolder(): Promise<void> {
    return this.run(`
      const { extension } = WebExtensionPolicy.getByID('${ADDON_ID}');
      const listener = {
        QueryInterface: ChromeUtils.generateQI(['nsIMsgFolderListener']),
        msgsMoveCopyCompleted() {
          MailServices.mfn.removeListener(listener);
          extension.terminateBackground();
        },
      };
      MailServices.mfn.addListener(listener, MailServices.mfn.msgsMoveCopyCompleted);
    `)
  }

  /** Thunderbird verschiebt erst nach `releaseMoves`, wie bei einem langsamen Server. */
  holdMoves(): Promise<void> {
    return this.run(`
      const { copy } = MailServices;
      const calls = [];
      const replace = (value) =>
        Object.defineProperty(MailServices, 'copy', { value, configurable: true, writable: true });
      MailServices.letFurtherMovesPass = () => replace(copy);
      MailServices.releaseMoves = () => {
        delete MailServices.releaseMoves;
        delete MailServices.letFurtherMovesPass;
        replace(copy);
        for (const args of calls) copy.copyMessages(...args);
      };
      replace({ copyMessages: (...args) => { calls.push(args); } });
    `)
  }

  /** Nur die bisher zurückgehaltenen bleiben hängen, wie wenn ein Server nie antwortet. */
  letFurtherMovesPass(): Promise<void> {
    return this.run('MailServices.letFurtherMovesPass();')
  }

  /** Stellt ein, wie lange ein Vorgang das Fenster höchstens sperrt, und ergibt den alten Wert. */
  giveUpAfter(ms: number): Promise<number> {
    return this.run(
      `
      const { extension } = WebExtensionPolicy.getByID('${ADDON_ID}');
      const api = extension.apiManager.getAPI('mailActions', extension, 'addon_parent');
      const before = api.giveUpAfterMs;
      api.giveUpAfterMs = arguments[0];
      return before;
      `,
      [ms],
    )
  }

  /** Als hätte Thunderbird die innere Schnittstelle zum Verschieben nicht mehr */
  async withoutMoving(work: () => Promise<void>): Promise<void> {
    await this.holdMoves()
    await this.run('delete MailServices.copy.copyMessages;')
    try {
      await work()
    } finally {
      await this.releaseMoves()
    }
  }

  /** Als liesse Thunderbird niemanden mehr zuhören, was in den Ordnern geschieht */
  async withoutFolderListeners(work: () => Promise<void>): Promise<void> {
    await this.run(`
      const { mailSession } = MailServices;
      const replace = (value) => Object.defineProperty(MailServices, 'mailSession',
        { value, configurable: true, writable: true });
      MailServices.letFoldersBeHeard = () => {
        delete MailServices.letFoldersBeHeard;
        replace(mailSession);
      };
      replace({ AddFolderListener() { throw new Error('Zuhören geht nicht'); } });
    `)
    try {
      await work()
    } finally {
      await this.run('MailServices.letFoldersBeHeard();')
    }
  }

  releaseMoves(): Promise<void> {
    return this.run('MailServices.releaseMoves?.();')
  }

  /** Ein Suchordner über mehrere Ordner, auf Wunsch auch über solche der lokalen Ordner */
  createSearchFolder(
    name: string,
    folderNames: string[],
    localNames: string[] = [],
  ): Promise<void> {
    return this.run(
      `
      const [name, folderNames, localNames] = arguments;
      const { VirtualFolderHelper } =
        ChromeUtils.importESModule('resource:///modules/VirtualFolderWrapper.sys.mjs');
      VirtualFolderHelper.createNewVirtualFolder(
        name, rootOf('${ACCOUNT}'), [
          ...folderNames.map((folder) => folderOf(folder)),
          ...localNames.map((folder) => folderOf(folder, '${LOCAL_FOLDERS}')),
        ], 'ALL', false);
      `,
      [name, folderNames, localNames],
    )
  }

  /** Nimmt der Datei des Ordners die Schreibrechte: Jedes Verschieben dorthin schlägt fehl. */
  protectFile(name: string): Promise<void> {
    return this.run('folderOf(arguments[0]).filePath.permissions = 0o400;', [name])
  }
}

export const mailsOf = (...subjects: string[]): TestMail[] =>
  subjects.map((subject) => ({ subject }))
export const unread = (...subjects: string[]) => subjects.map((subject) => `${subject} (ungelesen)`)
