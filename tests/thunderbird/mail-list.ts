import { expect } from 'vitest'
import { QuickActionBar } from './quick-action-bar'
import { ADDON_ID } from './thunderbird'

/** Testkonto des Wegwerf-Profils */
export const ACCOUNT = 'account2'
export const ACTION_ID = 'archiv'

const HELPERS = `
  const rootOf = (account) => MailServices.accounts.getAccount(account).incomingServer.rootFolder;
  const folderOf = (name, account = '${ACCOUNT}') => rootOf(account).getChildNamed(name);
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
      const [name, sources, account] = arguments;
      const folder = rootOf(account).QueryInterface(Ci.nsIMsgLocalMailFolder).createLocalSubfolder(name);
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

  /** Klickt den Knopf, `times` Mal unmittelbar hintereinander. */
  press({ windowIndex = 0, times = 1 } = {}): Promise<void> {
    return this.run(
      `
      const [id, index, times] = arguments;
      const button = await waitFor(() => mainWindows()[index].document.querySelector(
        '#unifiedToolbarContent li[item-id="' + PREFIX + id + '"] button'), 'Knopf');
      for (let i = 0; i < times; i++) button.click();
      `,
      [ACTION_ID, windowIndex, times],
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
  pressAsSecondClick(): Promise<void> {
    return this.run(
      `
      const [win] = mainWindows();
      win.document.querySelector('#unifiedToolbarContent li[item-id="' + PREFIX + arguments[0] + '"] button')
        .dispatchEvent(new win.MouseEvent('click', { bubbles: true, detail: 2 }));
      `,
      [ACTION_ID],
    )
  }

  /** Klickt und tut gleich danach, noch im selben Augenblick, etwas anderes. */
  pressAndThen(work: string, args: unknown[] = []): Promise<void> {
    return this.run(
      `
      const [id, ...args] = arguments;
      const { extension } = WebExtensionPolicy.getByID('${ADDON_ID}');
      const pane = about3PaneOf(0);
      mainWindows()[0].document.querySelector(
        '#unifiedToolbarContent li[item-id="' + PREFIX + id + '"] button').click();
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
      await this.run(`${extension} delete extension.emit;`)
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

  /** Ein Suchordner über mehrere Ordner */
  createSearchFolder(name: string, folderNames: string[]): Promise<void> {
    return this.run(
      `
      const [name, folderNames] = arguments;
      const { VirtualFolderHelper } =
        ChromeUtils.importESModule('resource:///modules/VirtualFolderWrapper.sys.mjs');
      VirtualFolderHelper.createNewVirtualFolder(
        name, rootOf('${ACCOUNT}'), folderNames.map((folder) => folderOf(folder)), 'ALL', false);
      `,
      [name, folderNames],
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
