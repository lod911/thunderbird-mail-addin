// S10.2 im echten Thunderbird: Ein Klick auf den Knopf einer Quick Action markiert die markierten
// Mails als gelesen und verschiebt sie. Jeder Test hat eigene Ordner im Testkonto.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { MailAction } from '../../src/core/mail-actions/mail-actions'
import { MailClient } from './mail-client'
import { QuickActionBar } from './quick-action-bar'
import { ADDON_ID, type RunningThunderbird, startThunderbird } from './thunderbird'

const ACCOUNT = 'account2'
const LOCAL_FOLDERS = 'account1'
const POLL = { timeout: 20_000 }

const ACTION: MailAction = {
  id: 'archiv',
  name: 'Archiv',
  color: '#1a7f37',
  accountId: ACCOUNT,
  folderPath: '/fehlt',
}

const HELPERS = `
  const rootOf = (account) => MailServices.accounts.getAccount(account).incomingServer.rootFolder;
  const folderOf = (name, account = '${ACCOUNT}') => rootOf(account).getChildNamed(name);
  const about3PaneOf = (index) =>
    mainWindows()[index].document.getElementById('tabmail').currentAbout3Pane;
  const subjectsOf = (folder) => [...folder.messages]
    .map((header) => header.mime2DecodedSubject + (header.isRead ? '' : ' (ungelesen)')).sort();
`

interface TestMail {
  subject: string
  /** Betreff der Mail, auf die sie antwortet */
  answers?: string
}

class MailList extends QuickActionBar {
  override run<T>(body: string, args: unknown[] = []): Promise<T> {
    return super.run<T>(`${HELPERS}\n${body}`, args)
  }

  /** Legt einen Ordner mit diesen Mails an, alle ungelesen, die erste am ältesten. */
  createFolder(name: string, mails: TestMail[] = [], account = ACCOUNT): Promise<void> {
    const sources = mails.map(({ subject, answers }, i) =>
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
      ].join('\r\n'),
    )
    return this.run(
      `
      const [name, sources, account] = arguments;
      const folder = rootOf(account).QueryInterface(Ci.nsIMsgLocalMailFolder).createLocalSubfolder(name);
      folder.QueryInterface(Ci.nsIMsgLocalMailFolder);
      for (const source of sources) folder.addMessage(source);
      `,
      [name, sources, account],
    )
  }

  /** Zeigt den Ordner im Hauptfenster, nach Datum, die älteste Mail zuoberst, Threads zugeklappt. */
  async open(name: string, { windowIndex = 0, account = ACCOUNT } = {}): Promise<void> {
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
      [ACTION.id, windowIndex, times],
    )
  }

  /** Betreffe im Ordner; ungelesene tragen einen Zusatz */
  contents(name: string, account = ACCOUNT): Promise<string[]> {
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
      [ACTION.id],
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
      [ACTION.id, ...args],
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

const mailsOf = (...subjects: string[]): TestMail[] => subjects.map((subject) => ({ subject }))
const unread = (...subjects: string[]) => subjects.map((subject) => `${subject} (ungelesen)`)

describe('Klick auf eine Quick Action', () => {
  let tb: RunningThunderbird
  let list: MailList

  beforeAll(async () => {
    tb = await startThunderbird({})
    const mail = new MailClient(tb.marionette)
    await mail.init()
    // Sonst gilt eine Mail schon als gelesen, weil sie im Lesefenster steht
    await mail.chrome(`Services.prefs.setBoolPref('mailnews.mark_message_read.auto', false);`)
    list = new MailList(mail)
    await list.offer([ACTION])
    await list.place(ACTION.id)
  })
  afterEach(async () => {
    await list.releaseMoves()
    await list.closeSecondWindow()
    await list.dismissNotices()
  })
  afterAll(async () => {
    await tb?.stop()
  })

  const target = (name: string) => list.offer([{ ...ACTION, folderPath: `/${name}` }])

  /** Lässt einem überzähligen Verschieben Zeit und prüft, dass diese Mails liegen blieben. */
  const expectNoFurtherMove = async (folder: string, contents: string[]) => {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    expect(await list.contents(folder)).toEqual(contents)
  }

  it('markiert die Mail als gelesen, verschiebt sie und markiert die nächste', async () => {
    await list.createFolder('Eine', mailsOf('M1', 'M2', 'M3'))
    await list.createFolder('Ablage für später')
    await target('Ablage für später')
    await list.open('Eine')
    await list.select(['M2'])

    await list.press()

    await expect.poll(() => list.contents('Ablage für später'), POLL).toEqual(['M2'])
    await expect.poll(() => list.selected(), POLL).toEqual(['M3'])
    expect(await list.contents('Eine')).toEqual(unread('M1', 'M3'))
    expect(await list.notices()).toEqual([])
  })

  it('verschiebt über 100 Mails ganz, auch beim Doppelklick, und holt sie in einem Schritt zurück', async () => {
    const subjects = Array.from({ length: 130 }, (_, i) => `V${String(i).padStart(3, '0')}`)
    const chosen = subjects.slice(5, 125)
    const others = subjects.filter((subject) => !chosen.includes(subject))
    await list.createFolder('Viele', mailsOf(...subjects))
    await list.createFolder('Viele-Ziel')
    await target('Viele-Ziel')
    await list.open('Viele')
    await list.select(chosen)
    const stepsBefore = await list.undoSteps()

    await list.press({ times: 2 })

    await expect.poll(() => list.contents('Viele-Ziel'), POLL).toEqual(chosen)
    await expect.poll(() => list.contents('Viele'), POLL).toEqual(unread(...others))
    expect(await list.notices()).toEqual([])
    expect(await list.undoSteps()).toBe(stepsBefore + 1)

    await list.undo()

    await expect.poll(() => list.contents('Viele-Ziel'), POLL).toEqual([])
    expect(await list.contents('Viele')).toEqual([...unread(...others), ...chosen].sort())
  })

  it('nimmt einen zugeklappten Thread ganz mit', async () => {
    await list.createFolder('Thread', [
      { subject: 'T1' },
      { subject: 'T2', answers: 'T1' },
      { subject: 'T3', answers: 'T1' },
      { subject: 'Andere' },
    ])
    await list.createFolder('Thread-Ziel')
    await target('Thread-Ziel')
    await list.open('Thread')
    await list.select(['T1'])

    await list.press()

    await expect.poll(() => list.contents('Thread-Ziel'), POLL).toEqual(['T1', 'T2', 'T3'])
    expect(await list.contents('Thread')).toEqual(unread('Andere'))
  })

  it('nimmt die Mails des Hauptfensters, in dem geklickt wurde', async () => {
    await list.createFolder('Fenster-A', mailsOf('A1', 'A2'))
    await list.createFolder('Fenster-B', mailsOf('B1', 'B2'))
    await list.createFolder('Fenster-Ziel')
    await target('Fenster-Ziel')
    await list.open('Fenster-A')
    await list.select(['A1'])
    await list.openSecondWindow()
    await list.open('Fenster-B', { windowIndex: 1 })
    await list.select(['B1'], 1)

    await list.press({ windowIndex: 1 })

    await expect.poll(() => list.contents('Fenster-Ziel'), POLL).toEqual(['B1'])
    expect(await list.contents('Fenster-A')).toEqual(unread('A1', 'A2'))
  })

  it('verschiebt aus einem Suchordner Mails mehrerer Ordner und holt sie in einem Schritt zurück', async () => {
    await list.createFolder('Suche-A', mailsOf('SA'))
    await list.createFolder('Suche-B', mailsOf('SB'))
    await list.createFolder('Suche-Ziel')
    await list.createSearchFolder('Suche', ['Suche-A', 'Suche-B'])
    await target('Suche-Ziel')
    await list.open('Suche')
    await list.select(['SA', 'SB'])
    const stepsBefore = await list.undoSteps()

    await list.press()

    await expect.poll(() => list.contents('Suche-Ziel'), POLL).toEqual(['SA', 'SB'])
    expect(await list.undoSteps()).toBe(stepsBefore + 1)
    await list.undo()
    await expect.poll(() => list.contents('Suche-A'), POLL).toEqual(['SA'])
    await expect.poll(() => list.contents('Suche-B'), POLL).toEqual(['SB'])
  })

  it('verschiebt alles, auch wenn das Hintergrundskript mittendrin endet', async () => {
    await list.createFolder('Ende-A', mailsOf('EA'))
    await list.createFolder('Ende-B', mailsOf('EB'))
    await list.createFolder('Ende-Ziel')
    await list.createSearchFolder('Ende', ['Ende-A', 'Ende-B'])
    await target('Ende-Ziel')
    await list.open('Ende')
    await list.select(['EA', 'EB'])
    const stepsBefore = await list.undoSteps()
    await list.stopBackgroundAfterFirstFolder()

    await list.press()

    await expect.poll(() => list.contents('Ende-Ziel'), POLL).toEqual(['EA', 'EB'])
    expect(await list.backgroundState()).toBe('stopped')
    await expect.poll(() => list.undoSteps(), POLL).toBe(stepsBefore + 1)
    expect(await list.notices()).toEqual([])
    await list.undo()
    await expect.poll(() => list.contents('Ende-Ziel'), POLL).toEqual([])
  })

  it('nimmt die Mails vom Augenblick des Klicks, auch wenn das Hintergrundskript erst aufwacht', async () => {
    await list.createFolder('Wechsel', mailsOf('W1', 'W2', 'W3'))
    await list.createFolder('Wechsel-Ziel')
    await target('Wechsel-Ziel')
    await list.open('Wechsel')
    await list.select(['W1'])
    await list.stopBackground()

    await list.pressAndThen('pane.threadTree.selectedIndices = [2];')

    await expect.poll(() => list.contents('Wechsel-Ziel'), POLL).toEqual(['W1'])
    await expectNoFurtherMove('Wechsel', unread('W2', 'W3'))
  })

  it('verschiebt mit dem zweiten Klick eines Doppelklicks nicht auch die nächste Mail', async () => {
    await list.createFolder('Doppelt', mailsOf('D1', 'D2', 'D3'))
    await list.createFolder('Doppelt-Ziel')
    await target('Doppelt-Ziel')
    await list.open('Doppelt')
    await list.select(['D1'])

    await list.press()
    await expect.poll(() => list.selected(), POLL).toEqual(['D2'])
    await list.pressAsSecondClick()

    await expectNoFurtherMove('Doppelt', unread('D2', 'D3'))
  })

  it('übergeht weitere Klicks im selben Fenster, bis die Mails verschoben sind', async () => {
    await list.createFolder('Langsam', mailsOf('L1', 'L2', 'L3'))
    await list.createFolder('Langsam-Ziel')
    await target('Langsam-Ziel')
    await list.open('Langsam')
    await list.select(['L1'])
    await list.holdMoves()

    await list.press()
    await list.select(['L2'])
    await list.press()
    await list.releaseMoves()

    await expect.poll(() => list.contents('Langsam-Ziel'), POLL).toEqual(['L1'])
    await expectNoFurtherMove('Langsam', unread('L2', 'L3'))
    await list.press()
    await expect.poll(() => list.contents('Langsam-Ziel'), POLL).toEqual(['L1', 'L2'])
  })

  it('verschiebt nichts und sagt es, wenn eine der Mails aus einem anderen Fenster schon unterwegs ist', async () => {
    await list.createFolder('Vergeben', mailsOf('T1', 'T2', 'T3'))
    await list.createFolder('Vergeben-Ziel')
    await target('Vergeben-Ziel')
    await list.open('Vergeben')
    await list.select(['T1'])
    await list.openSecondWindow()
    await list.open('Vergeben', { windowIndex: 1 })
    await list.select(['T1', 'T2'], 1)
    await list.holdMoves()

    await list.press()
    await list.press({ windowIndex: 1 })

    await expect
      .poll(() => list.notices(1), POLL)
      .toEqual(['«Archiv» geht nicht: Mindestens eine der markierten Mails wird schon verschoben.'])
    await list.releaseMoves()
    await expect.poll(() => list.contents('Vergeben-Ziel'), POLL).toEqual(['T1'])
    await expectNoFurtherMove('Vergeben', unread('T2', 'T3'))
    await list.select(['T2'], 1)
    await list.press({ windowIndex: 1 })
    await expect.poll(() => list.contents('Vergeben-Ziel'), POLL).toEqual(['T1', 'T2'])
  })

  it('gibt das Fenster nach langer Zeit frei, verschiebt dieselben Mails aber nicht nochmals', async () => {
    await list.createFolder('Hängt-A', mailsOf('H1', 'H3'))
    await list.createFolder('Hängt-B', mailsOf('H2'))
    await list.createFolder('Hängt-Ziel')
    await list.createSearchFolder('Hängt-Suche', ['Hängt-A', 'Hängt-B'])
    await target('Hängt-Ziel')
    await list.open('Hängt-Suche')
    await list.select(['H1', 'H2'])
    const before = await list.giveUpAfter(1500)
    await list.holdMoves()

    await list.press()
    await expect
      .poll(() => list.notices(), POLL)
      .toEqual([
        '«Archiv» dauert ungewöhnlich lange. Sieh im alten Ordner und im Zielordner nach, wo die Mails liegen.',
      ])
    await list.giveUpAfter(before)
    await list.letFurtherMovesPass()
    await list.press()
    await expect
      .poll(() => list.notices(), POLL)
      .toEqual(['«Archiv» geht nicht: Mindestens eine der markierten Mails wird schon verschoben.'])

    const stepsBefore = await list.undoSteps()
    await list.select(['H3'])
    await list.press()
    await expect.poll(() => list.contents('Hängt-Ziel'), POLL).toEqual(['H3'])
    // Bliebe der gemeinsame Schritt offen, liesse sich in ganz Thunderbird nichts mehr zurücknehmen
    await expect.poll(() => list.undoSteps(), POLL).toBe(stepsBefore + 1)

    await list.releaseMoves()
    await expect.poll(() => list.contents('Hängt-Ziel'), POLL).toHaveLength(3)
    expect(new Set(await list.contents('Hängt-Ziel'))).toEqual(new Set(['H1', 'H2', 'H3']))
  })

  it('zeigt, dass verschoben wird, wenn es länger dauert', async () => {
    await list.createFolder('Dauert', mailsOf('Z1', 'Z2'))
    await list.createFolder('Dauert-Ziel')
    await target('Dauert-Ziel')
    await list.open('Dauert')
    await list.select(['Z1'])
    await list.holdMoves()

    await list.press()
    await expect
      .poll(() => list.notices(), POLL)
      .toEqual(['«Archiv»: Die Mails werden verschoben …'])
    await list.releaseMoves()

    await expect.poll(() => list.notices(), POLL).toEqual([])
    expect(await list.contents('Dauert-Ziel')).toEqual(['Z1'])
  })

  it('verschiebt nichts und sagt es, wenn eine der Mails inzwischen gelöscht ist', async () => {
    await list.createFolder('Weg', mailsOf('N1', 'N2', 'N3'))
    await list.createFolder('Weg-Ziel')
    await target('Weg-Ziel')
    await list.open('Weg')
    await list.select(['N1', 'N2'])
    await list.stopBackground()

    await list.pressAndThen(`
      const folder = folderOf('Weg');
      folder.deleteMessages([[...folder.messages].find((header) => header.mime2DecodedSubject === 'N1')],
        null, true, false, null, false);
    `)

    await expect
      .poll(() => list.notices(), POLL)
      .toEqual(['«Archiv» hat nicht geklappt. Es wurde nichts verschoben.'])
    expect(await list.contents('Weg')).toEqual(unread('N2', 'N3'))
    expect(await list.contents('Weg-Ziel')).toEqual([])
  })

  it('verschiebt nichts und sagt es, wenn Thunderbird die Schnittstelle dafür fehlt', async () => {
    await list.createFolder('Fehlt', mailsOf('S1', 'S2'))
    await list.createFolder('Fehlt-Ziel')
    await target('Fehlt-Ziel')
    await list.open('Fehlt')
    await list.select(['S1'])

    await list.withoutMoving(async () => {
      await list.press()

      await expect
        .poll(() => list.notices(), POLL)
        .toEqual(['«Archiv» hat nicht geklappt. Es wurde nichts verschoben.'])
    })

    await expect.poll(() => list.contents('Fehlt'), POLL).toEqual(unread('S1', 'S2'))
  })

  it('gibt den Knopf mit einer Meldung wieder frei, wenn das Hintergrundskript nicht antwortet', async () => {
    await list.createFolder('Stumm', mailsOf('K1', 'K2'))
    await list.createFolder('Stumm-Ziel')
    await target('Stumm-Ziel')
    await list.open('Stumm')
    await list.select(['K1'])

    await list.withSilentBackground(async () => {
      await list.press()
      await expect
        .poll(() => list.notices(), { timeout: 30_000 })
        .toEqual(['«Archiv» hat nicht geklappt. Es wurde nichts verschoben.'])
    })

    expect(await list.contents('Stumm')).toEqual(unread('K1', 'K2'))
    await list.press()
    await expect.poll(() => list.contents('Stumm-Ziel'), POLL).toEqual(['K1'])
  })

  it('tut nichts und sagt es, bis ein Klick wieder gelingt', async () => {
    await list.createFolder('Gesperrt', mailsOf('G1', 'G2'))
    await list.createFolder('Gesperrt-Ziel')
    await target('gibt-es-nicht')
    await list.open('Gesperrt')
    await list.select(['G1'])

    await list.press()
    await expect
      .poll(() => list.notices(), POLL)
      .toEqual(['«Archiv» geht nicht: Den Zielordner gibt es nicht mehr.'])

    await target('Gesperrt-Ziel')
    await list.select([])
    await list.press()
    await expect
      .poll(() => list.notices(), POLL)
      .toEqual(['«Archiv» geht nicht: Es ist keine Mail markiert.'])
    expect(await list.contents('Gesperrt')).toEqual(unread('G1', 'G2'))

    await list.select(['G1'])
    await list.press()
    await expect.poll(() => list.contents('Gesperrt-Ziel'), POLL).toEqual(['G1'])
    await expect.poll(() => list.notices(), POLL).toEqual([])
  })

  it('verschiebt keine Mail in ein anderes Konto', async () => {
    await list.createFolder('Fremd', mailsOf('F1'), LOCAL_FOLDERS)
    await list.createFolder('Fremd-Ziel')
    await target('Fremd-Ziel')
    await list.open('Fremd', { account: LOCAL_FOLDERS })
    await list.select(['F1'])

    await list.press()

    await expect
      .poll(() => list.notices(), POLL)
      .toEqual(['«Archiv» geht nicht: Der Zielordner liegt in einem anderen Konto.'])
    expect(await list.contents('Fremd', LOCAL_FOLDERS)).toEqual(unread('F1'))
    expect(await list.contents('Fremd-Ziel')).toEqual([])
  })

  it('lässt alles, wie es war, und sagt es, wenn das Verschieben misslingt', async () => {
    await list.createFolder('Fehler', mailsOf('X1', 'X2'))
    await list.createFolder('Fehler-Ziel')
    await list.protectFile('Fehler-Ziel')
    await target('Fehler-Ziel')
    await list.open('Fehler')
    await list.select(['X1', 'X2'])

    await list.press()

    await expect
      .poll(() => list.notices(), POLL)
      .toEqual([
        '«Archiv» hat nicht geklappt. Sieh im alten Ordner und im Zielordner nach, wo die Mails liegen.',
      ])
    await expect.poll(() => list.contents('Fehler'), POLL).toEqual(unread('X1', 'X2'))
    expect(await list.contents('Fehler-Ziel')).toEqual([])
  })
})
