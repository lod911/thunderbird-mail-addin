// Steuert Thunderbird-Abläufe für die lokalen Prüfungen: Mails importieren,
// Verfassen-Fenster öffnen, Editor auslösen und dessen Seite untersuchen.
// Die Skripte laufen im Chrome-Kontext von Thunderbird und sind darum Text:
// TypeScript kennt Services, Cc, Ci usw. nicht. Nur Test-Werkzeug, nicht Teil des Add-ins.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Marionette } from './marionette'
import { ARTIFACTS_DIR } from './thunderbird'

export type ComposeKind = 'new' | 'reply' | 'forward' | 'draft'
export type OpenVia = 'button' | 'shortcut' | 'menu'

const WIDGET_ID = 'mail-addin_lod911'
const MAILS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'mails')

// Hilfsfunktionen, die jedem Chrome-Skript vorangestellt werden.
const PRELUDE = `
  async function waitFor(check, what, timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const value = await check();
      if (value) return value;
      if (Date.now() > deadline) throw new Error('Zeitüberschreitung: ' + what);
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  const { MailServices } = ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs');
  function composeWindow() {
    const win = Services.wm.getMostRecentWindow('msgcompose');
    return win && win.gLoadingComplete ? win : null;
  }
  function popups(page) {
    return [...Services.wm.getEnumerator('mail:extensionPopup')].filter((w) => {
      const b = w.document.getElementById('requestFrame');
      return b && b.currentURI && b.currentURI.spec.includes(page);
    });
  }
  const isShown = (win) => win.windowUtils.isParentWindowMainWidgetVisible;
  const editorWindows = () => popups('/editor/editor.html');
  const checkWindow = () => popups('/check/check.html')[0];
`

export interface EditorSnapshot {
  ownHtml: string | null
  ownText: string | null
  ownEditable: boolean
  originalHtml: string | null
  originalText: string | null
  originalPosition: 'above' | 'below' | null
  ownParagraphColor: string | null
  notice: string | null
}

export interface EditorHeader {
  sender: string
  senders: string[]
  /** null = Feld nicht eingeblendet */
  to: string[] | null
  cc: string[] | null
  bcc: string[] | null
  subject: string
  /** Beschriftung des Felds mit dem Cursor, sonst die Klasse des aktiven Elements */
  focus: string
}

export interface SpellcheckState {
  enabled: boolean
  dictionaries: string[]
  misspelled: string[]
}

const KEY_CONTROL = '\uE009'
const KEY_SHIFT = '\uE008'
const KEY_ALT = '\uE00A'
export const KEY_ENTER = '\uE007'
export const KEY_BACKSPACE = '\uE003'

export class MailClient {
  private mainHandle = ''

  constructor(private readonly m: Marionette) {}

  async init(): Promise<void> {
    const handle = await this.m.send<string | { value: string }>('WebDriver:GetWindowHandle')
    this.mainHandle = typeof handle === 'string' ? handle : handle.value
  }

  /** Führt Code mit vollen Rechten im Innern von Thunderbird aus. */
  chrome<T>(body: string, args: unknown[] = []): Promise<T> {
    return this.m.execute<T>(`${PRELUDE}\n${body}`, args)
  }

  /** Legt eine Mail aus tests/thunderbird/mails in einem lokalen Ordner ab. */
  async importMail(fileName: string, folderName: string): Promise<void> {
    const text = fs.readFileSync(path.join(MAILS_DIR, fileName), 'utf8').replace(/\r?\n/g, '\r\n')
    // addMessage erwartet Bytes (ein Zeichen pro Byte) und setzt die mbox-Trennzeile selbst
    const raw = Buffer.from(text.endsWith('\r\n') ? text : `${text}\r\n`, 'utf8').toString('latin1')
    await this.chrome(
      `
      const [raw, folderName] = arguments;
      const root = MailServices.accounts.localFoldersServer.rootFolder;
      const folder = root.containsChildNamed(folderName)
        ? root.getChildNamed(folderName)
        : root.QueryInterface(Ci.nsIMsgLocalMailFolder).createLocalSubfolder(folderName);
      folder.QueryInterface(Ci.nsIMsgLocalMailFolder).addMessage(raw);
      `,
      [raw, folderName],
    )
  }

  /**
   * Öffnet ein Verfassen-Fenster und wartet, bis Thunderbird den Mailtext fertig aufgebaut hat.
   * Für Antwort, Weiterleitung und Entwurf bezeichnet `messageId` die importierte Mail.
   */
  async openCompose(kind: ComposeKind, messageId?: string): Promise<void> {
    await this.chrome(
      `
      const [kind, messageId] = arguments;
      const identity = MailServices.accounts.allIdentities[0];
      if (kind === 'new') {
        const params = Cc['@mozilla.org/messengercompose/composeparams;1'].createInstance(Ci.nsIMsgComposeParams);
        const fields = Cc['@mozilla.org/messengercompose/composefields;1'].createInstance(Ci.nsIMsgCompFields);
        fields.to = 'anna.beispiel@example.com';
        fields.subject = 'Neue Testmail';
        params.type = Ci.nsIMsgCompType.New;
        params.format = Ci.nsIMsgCompFormat.HTML;
        params.identity = identity;
        params.composeFields = fields;
        MailServices.compose.OpenComposeWindowWithParams(null, params);
      } else {
        const root = MailServices.accounts.localFoldersServer.rootFolder;
        let hdr = null;
        let folder = null;
        for (const f of root.descendants) {
          for (const h of f.messages) {
            if (h.messageId === messageId) { hdr = h; folder = f; }
          }
        }
        if (!hdr) throw new Error('Mail nicht gefunden: ' + messageId);
        const type = { reply: Ci.nsIMsgCompType.ReplyToSender, forward: Ci.nsIMsgCompType.ForwardInline, draft: Ci.nsIMsgCompType.Draft }[kind];
        MailServices.compose.OpenComposeWindow(null, hdr, folder.getUriForMsg(hdr), type, Ci.nsIMsgCompFormat.Default, identity, null, null);
      }
      const win = await waitFor(composeWindow, 'Verfassen-Fenster');
      // Zitat, Weiterleitung und Signatur setzt Thunderbird teils verzögert ein:
      // warten, bis der Mailtext eine Weile unverändert bleibt.
      const body = () => win.GetCurrentEditorElement().contentDocument.body.innerHTML;
      let last = body();
      let stableSince = Date.now();
      await waitFor(() => {
        const now = body();
        if (now !== last) { last = now; stableSince = Date.now(); }
        return Date.now() - stableSince > 700;
      }, 'stabiler Mailtext');
      `,
      [kind, messageId ?? null],
    )
  }

  /**
   * Mailtext so, wie Thunderbird ihn serialisiert (compose API und Versand).
   * Der Serialisierer ergänzt u. a. den Zeichensatz in zitierten <meta>-Tags.
   */
  composeSerializedHtml(): Promise<string> {
    return this.chrome<string>(
      "return composeWindow().GetCurrentEditor().outputToString('text/html', Ci.nsIDocumentEncoder.OutputRaw);",
    )
  }

  /** Fügt HTML an der Cursorposition im Verfassen-Fenster ein (wie Tippen/Einfügen). */
  insertHtmlInCompose(html: string): Promise<void> {
    return this.chrome(
      `
      const win = composeWindow();
      win.GetCurrentEditorElement().contentWindow.focus();
      win.GetCurrentEditor().insertHTML(arguments[0]);
      `,
      [html],
    )
  }

  /** Wählt das Versandformat wie im Menü Optionen → Versandformat. */
  setDeliveryFormat(format: 'auto' | 'plaintext' | 'html' | 'both'): Promise<void> {
    return this.chrome(
      `
      const ids = { auto: 'Auto', plaintext: 'PlainText', html: 'HTML', both: 'Both' };
      composeWindow().gMsgCompose.compFields.deliveryFormat = Ci.nsIMsgCompSendFormat[ids[arguments[0]]];
      `,
      [format],
    )
  }

  /**
   * «Später senden»: legt die Mail in den Postausgang (kein Netzwerk) und gibt
   * den Quelltext zurück, so wie Thunderbird ihn versenden würde.
   */
  async sendLater(): Promise<string> {
    await this.chrome(`
      const outbox = () => {
        const root = MailServices.accounts.localFoldersServer.rootFolder;
        return root.getFolderWithFlags(Ci.nsMsgFolderFlags.Queue);
      };
      const countBefore = outbox() ? [...outbox().messages].length : 0;
      const win = composeWindow();
      await win.SendMessageLater();
      await waitFor(() => outbox() && [...outbox().messages].length > countBefore, 'Mail im Postausgang');
    `)
    return this.lastOutboxSource()
  }

  /** Quelltext der neusten Mail im Postausgang. */
  lastOutboxSource(): Promise<string> {
    return this.lastSourceIn('Queue')
  }

  /** Quelltext des neusten Entwurfs. */
  lastDraftSource(): Promise<string> {
    return this.lastSourceIn('Drafts')
  }

  private lastSourceIn(flag: 'Queue' | 'Drafts'): Promise<string> {
    return this.chrome<string>(`
      const all = MailServices.accounts.accounts.flatMap((a) => a.incomingServer.rootFolder.descendants);
      const folder = all.find((f) => f.getFlag(Ci.nsMsgFolderFlags.${flag}) && [...f.messages].length);
      if (!folder) throw new Error('Keine Mail in ${flag}; Ordner: ' + all.map((f) => f.URI + ' ' + f.flags).join(', '));
      const hdr = [...folder.messages].at(-1);
      const uri = folder.getUriForMsg(hdr);
      const service = MailServices.messageServiceFromURI(uri);
      return await new Promise((resolve, reject) => {
        let data = '';
        const listener = {
          QueryInterface: ChromeUtils.generateQI(['nsIStreamListener', 'nsIRequestObserver']),
          onStartRequest() {},
          onDataAvailable(request, stream, offset, count) {
            const input = Cc['@mozilla.org/scriptableinputstream;1'].createInstance(Ci.nsIScriptableInputStream);
            input.init(stream);
            data += input.read(count);
          },
          onStopRequest(request, status) {
            if (Components.isSuccessCode(status)) resolve(data);
            else reject(new Error('Quelltext nicht lesbar: ' + status));
          },
        };
        service.streamMessage(uri, listener, null, null, false, '', false);
      });
    `)
  }

  /** HTML des Mailtexts im Verfassen-Fenster (DOM). */
  composeBodyHtml(): Promise<string> {
    return this.chrome<string>(
      'return composeWindow().GetCurrentEditorElement().contentDocument.body.innerHTML;',
    )
  }

  /** Löst den Editor aus und wartet, bis seine Seite geladen ist. Gibt die Anzahl Editor-Fenster zurück. */
  async openEditor(via: OpenVia): Promise<number> {
    if (via === 'shortcut') await this.pressShortcutInCompose()
    if (via === 'menu') {
      await this.rightClickComposeBody()
      await this.chrome(
        `
        const [widgetId] = arguments;
        const menu = composeWindow().document.getElementById('msgComposeContext');
        const item = await waitFor(() => menu.querySelector('[id^="' + widgetId + '-menuitem-"]'), 'Menüeintrag des Add-ins');
        item.doCommand();
        menu.hidePopup();
        `,
        [WIDGET_ID],
      )
    }
    if (via === 'button') {
      await this.chrome(
        `
        const [widgetId] = arguments;
        const win = composeWindow();
        const button = win.document.getElementById(widgetId + '-composeAction-toolbarbutton');
        if (!button) throw new Error('Knopf des Add-ins fehlt in der Werkzeugleiste');
        // Thunderbird reagiert bei Add-in-Knöpfen auf mousedown.
        button.dispatchEvent(new win.MouseEvent('mousedown', { button: 0, bubbles: true }));
        `,
        [WIDGET_ID],
      )
    }
    return this.chrome<number>(`
      await waitFor(() => editorWindows().some((w) => {
        const b = w.document.getElementById('requestFrame');
        return b.webProgress && !b.webProgress.isLoadingDocument && b.currentURI.spec.includes('/editor/editor.html');
      }), 'Editor-Fenster');
      // Die Seite lädt den Mailtext asynchron; kurz warten, bis er eingesetzt ist.
      await new Promise((r) => setTimeout(r, 500));
      return editorWindows().length;
    `)
  }

  /** Beschriftung des Add-in-Eintrags im Rechtsklick-Menü des Mailtexts (oder null). */
  async contextMenuLabel(): Promise<string | null> {
    await this.rightClickComposeBody()
    return this.chrome<string | null>(
      `
      const [widgetId] = arguments;
      const menu = composeWindow().document.getElementById('msgComposeContext');
      const item = menu.querySelector('[id^="' + widgetId + '-menuitem-"]');
      const label = item && !item.hidden ? item.getAttribute('label') : null;
      menu.hidePopup();
      return label;
      `,
      [WIDGET_ID],
    )
  }

  /**
   * Führt Code in der Seite des Editor-Fensters aus (Frame-Skript mit Zugriff auf `content`).
   * `body` ist der Körper einer async-Funktion; der Rückgabewert muss JSON-fähig sein.
   */
  editorPage<T>(body: string): Promise<T> {
    // Frame-Skripte aus data:-URLs werden nicht als UTF-8 gelesen: Nicht-ASCII escapen.
    const asciiBody = body.replace(
      /[\u0080-\uffff]/g,
      (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
    )
    return this.chrome<T>(
      `
      const [body] = arguments;
      const win = editorWindows()[0];
      if (!win) throw new Error('Kein Editor-Fenster offen');
      const mm = win.document.getElementById('requestFrame').messageManager;
      const topic = 'mail-addin-test:' + Math.random().toString(36).slice(2);
      const result = await new Promise((resolve) => {
        const timer = setTimeout(() => resolve({ ok: false, error: 'keine Antwort (Syntaxfehler im Frame-Skript?)' }), 10000);
        mm.addMessageListener(topic, function listener(msg) {
          mm.removeMessageListener(topic, listener);
          clearTimeout(timer);
          resolve(msg.data);
        });
        const code = 'const { setTimeout } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");'
          + '(async () => {' + body + '})().then('
          + '(value) => sendAsyncMessage(' + JSON.stringify(topic) + ', { ok: true, value: JSON.stringify(value ?? null) }),'
          + '(error) => sendAsyncMessage(' + JSON.stringify(topic) + ', { ok: false, error: String(error) + " | " + (error && error.stack) }))';
        mm.loadFrameScript('data:,' + encodeURIComponent(code), false);
      });
      if (!result.ok) throw new Error('Fehler in der Editor-Seite: ' + result.error);
      return JSON.parse(result.value);
      `,
      [asciiBody],
    )
  }

  /** Was der Editor anzeigt: eigener Text, Original-Mail (Shadow DOM) und deren Reihenfolge. */
  editorSnapshot(): Promise<EditorSnapshot> {
    return this.editorPage<EditorSnapshot>(`
      const doc = content.document;
      const area = doc.querySelector('.editing-area');
      const host = doc.querySelector('.original-mail');
      const shadow = host && host.shadowRoot;
      const firstParagraph = area && area.querySelector('p');
      return {
        ownHtml: area ? area.innerHTML : null,
        ownText: area ? area.textContent : null,
        ownEditable: area ? area.isContentEditable : false,
        originalHtml: shadow ? shadow.innerHTML : null,
        originalText: shadow ? shadow.textContent : null,
        originalPosition: host ? (area.compareDocumentPosition(host) & 4 ? 'below' : 'above') : null,
        ownParagraphColor: firstParagraph ? content.getComputedStyle(firstParagraph).color : null,
        notice: doc.querySelector('.notice') ? doc.querySelector('.notice').textContent : null,
      };
    `)
  }

  /** Setzt den Cursor ans Ende des ersten Absatzes und tippt `text` mit echten Tastendrücken. */
  async typeInEditor(text: string): Promise<void> {
    await this.editorPage(`
      const doc = content.document;
      const area = doc.querySelector('.editing-area');
      area.focus();
      const selection = content.getSelection();
      selection.selectAllChildren(area.querySelector('p') || area);
      selection.collapseToEnd();
    `)
    await this.pressKeysInEditor([...text])
  }

  /** Drückt Tasten im Editor-Fenster (WebDriver-Tastenwerte), auf Wunsch mit gehaltener Taste. */
  async pressKeysInEditor(keys: string[], held?: string): Promise<void> {
    const presses = keys.flatMap((value) => [
      { type: 'keyDown', value },
      { type: 'keyUp', value },
    ])
    await this.inWindow('mail:extensionPopup', async () => {
      await this.m.execute("window.focus(); document.getElementById('requestFrame').focus();")
      await this.m.send('WebDriver:PerformActions', {
        actions: [
          {
            type: 'key',
            id: 'tastatur',
            actions: held
              ? [{ type: 'keyDown', value: held }, ...presses, { type: 'keyUp', value: held }]
              : presses,
          },
        ],
      })
      await this.m.send('WebDriver:ReleaseActions')
    })
    // Die Tasten laufen über einen anderen Prozess; kurz warten, bis sie verarbeitet sind
    await this.chrome('await new Promise((r) => setTimeout(r, 300));')
  }

  /**
   * Zustand der Rechtschreibprüfung im eigenen Text: aktives Wörterbuch und
   * welche der Wörter als falsch markiert sind.
   */
  spellcheckState(words: string[]): Promise<SpellcheckState> {
    return this.editorPage<SpellcheckState>(`
      const words = ${JSON.stringify(words)};
      const area = content.document.querySelector('.editing-area');
      const editor = docShell.editingSession.getEditorForWindow(content);
      const inline = editor.getInlineSpellChecker(false);
      if (!inline || !inline.enableRealTimeSpell) return { enabled: false, dictionaries: [], misspelled: [] };
      await new Promise((r) => setTimeout(r, 1000));
      const dictionaries = inline.spellChecker.getCurrentDictionaries();
      const misspelled = [];
      const walker = content.document.createTreeWalker(area, 4);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const word of words) {
          const index = node.data.indexOf(word);
          if (index >= 0 && inline.getMisspelledWord(node, index + 1)) misspelled.push(word);
        }
      }
      return { enabled: true, dictionaries, misspelled };
    `)
  }

  /** Installiert ein Hunspell-Wörterbuch im Testprofil (wie ein Wörterbuch-Add-on). */
  addDictionary(language: string, dicFile: string): Promise<void> {
    return this.chrome(
      `
      const [language, dicFile] = arguments;
      const file = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile);
      file.initWithPath(dicFile);
      const engine = Cc['@mozilla.org/spellchecker/engine;1'].getService(Ci.mozISpellCheckingEngine);
      engine.addDictionary(language, Services.io.newFileURI(file));
      `,
      [language, dicFile],
    )
  }

  /**
   * Klickt «Übernehmen» und wartet, bis der Editor geschlossen ist oder eine
   * Meldung zeigt. Gibt die Meldung zurück (null = Editor geschlossen).
   */
  async clickApply(): Promise<string | null> {
    await this.editorPage(`content.document.querySelector('button.apply').click();`)
    const closed = await this.chrome<boolean>(`
      try {
        await waitFor(() => !editorWindows().length, 'Editor geschlossen', 3000);
        return true;
      } catch {
        return false;
      }
    `)
    if (closed) return null
    return this.editorPage<string>(`
      const status = content.document.querySelector('dialog[open] h1, .message.error');
      return status ? status.textContent : '(offen ohne Meldung)';
    `)
  }

  /** Beantwortet die offene Rückfrage im Editor; wartet, bis sie verschwunden ist. */
  async answerQuestion(label: string): Promise<void> {
    await this.editorPage(`
      const buttons = [...content.document.querySelectorAll('dialog[open] button')];
      const button = buttons.find((b) => b.textContent === ${JSON.stringify(label)});
      if (!button) throw new Error('Antwort nicht gefunden: ' + buttons.map((b) => b.textContent));
      button.click();
    `)
    await this.chrome('await new Promise((r) => setTimeout(r, 1000));')
  }

  /** Führt einen Befehl über die Palette aus, so wie ein Benutzer. */
  async runCommand(label: string, { realKey = false } = {}): Promise<void> {
    await this.editorPage(`content.document.querySelector('[data-command="view.palette"]').click();
      await new Promise((r) => setTimeout(r, 200));
      const input = content.document.querySelector('.palette input');
      input.value = ${JSON.stringify(label)};
      input.dispatchEvent(new content.Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 200));
      // Keine Vorauswahl (Q18): zuerst mit dem Pfeil den besten Treffer wählen
      input.dispatchEvent(new content.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      const chosen = () => content.document.querySelector('.palette .entry.active');
      for (let tries = 0; tries < 40 && !chosen(); tries += 1) await new Promise((r) => setTimeout(r, 50));
      if (!chosen()) throw new Error('Im Befehlsmenü ist keine Zeile gewählt: ' + ${JSON.stringify(label)});
      if (${realKey}) return;
      input.dispatchEvent(new content.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    `)
    // Nach Rechten fragt Thunderbird nur bei einer echten Eingabe
    if (realKey) await this.pressKeysInEditor([KEY_ENTER])
  }

  /** Text der Seite in der Editor-Oberfläche, die auf `selector` passt (oder null). */
  editorText(selector: string): Promise<string | null> {
    return this.editorPage<string | null>(`
      const element = content.document.querySelector(${JSON.stringify(selector)});
      return element ? element.textContent : null;
    `)
  }

  /** Beendet das Hintergrundskript, so wie Thunderbird es nach 30 Sekunden Ruhe tut. */
  stopBackground(): Promise<void> {
    return this.chrome(`
      const { extension } = WebExtensionPolicy.getByID('mail-addin@lod911');
      await extension.terminateBackground();
    `)
  }

  /** Schliesst das Verfassen-Fenster ohne Rückfrage von Thunderbird. */
  closeCompose(): Promise<void> {
    return this.chrome(`
      const win = composeWindow();
      win.ComposeCanClose = () => true;
      win.close();
      await waitFor(() => win.closed, 'Verfassen-Fenster geschlossen');
      await new Promise((r) => setTimeout(r, 500));
    `)
  }

  /** Schliesst den Editor hart, wie bei einem Absturz. */
  killEditor(): Promise<void> {
    return this.chrome(`
      for (const w of editorWindows()) w.close();
      await waitFor(() => !editorWindows().length, 'Editor geschlossen');
    `)
  }

  /**
   * Schliesst den Editor über den Fensterknopf («X»). Fragt Thunderbird nach, wird mit
   * `leave` geantwortet. Ergebnis: ob gefragt wurde und ob das Fenster danach zu ist.
   */
  closeEditorByWindowButton(leave: boolean): Promise<{ asked: boolean; closed: boolean }> {
    return this.chrome(
      `
      const [leave] = arguments;
      const win = editorWindows()[0];
      let done = false;
      // permitUnload wartet auf die Antwort; darum nebenher auslösen
      setTimeout(() => { if (win.onclose()) win.close(); done = true; }, 0);
      const findDialog = () => {
        const own = [...Services.wm.getEnumerator(null)].find((w) => w.document.getElementById('commonDialog'));
        if (own) return own.document.getElementById('commonDialog');
        if (win.closed) return null;
        for (const frame of win.document.querySelectorAll('browser.dialogFrame, .dialogFrame')) {
          const dialog = frame.contentDocument && frame.contentDocument.getElementById('commonDialog');
          if (dialog) return dialog;
        }
        return null;
      };
      const dialog = await waitFor(() => findDialog() || done, 'Rückfrage oder Schliessen', 5000);
      const asked = dialog !== true;
      if (asked) {
        await new Promise((r) => setTimeout(r, 1500));
        dialog.getButton(leave ? 'accept' : 'cancel').click();
        await waitFor(() => done, 'Antwort verarbeitet', 5000);
      }
      await new Promise((r) => setTimeout(r, 500));
      return { asked, closed: win.closed };
      `,
      [leave],
    )
  }

  /** Zeigt eine importierte Mail im Hauptfenster an. */
  showMail(messageId: string): Promise<void> {
    return this.chrome(
      `
      const [messageId] = arguments;
      const root = MailServices.accounts.localFoldersServer.rootFolder;
      const header = root.descendants.flatMap((f) => [...f.messages]).find((h) => h.messageId === messageId);
      if (!header) throw new Error('Mail nicht gefunden: ' + messageId);
      const { MailUtils } = ChromeUtils.importESModule('resource:///modules/MailUtils.sys.mjs');
      MailUtils.displayMessageInFolderTab(header);
      const tabmail = Services.wm.getMostRecentWindow('mail:3pane').document.getElementById('tabmail');
      await waitFor(() => tabmail.currentAboutMessage?.gMessage?.messageId === messageId, 'Mail angezeigt');
      await new Promise((r) => setTimeout(r, 500));
      `,
      [messageId],
    )
  }

  /**
   * Klickt im Lesefenster auf den Knopf `choose` des Add-ins, je nach `place` auch im eigenen
   * Fenster. Thunderbirds Knöpfe daneben heissen gleich.
   */
  async respondFromHeader(choose: string, place: 'main' | 'window' = 'main'): Promise<void> {
    await this.chrome(
      `
      const [choose, place] = arguments;
      const pane = () => place === 'window'
        ? Services.wm.getMostRecentWindow('mail:messageWindow').messageBrowser.contentWindow
        : Services.wm.getMostRecentWindow('mail:3pane').document.getElementById('tabmail').currentAboutMessage;
      const button = await waitFor(() =>
        [...pane().document.querySelectorAll('#header-view-toolbar > [id^="mail-addin-ed-"]')]
          .find((b) => b.getAttribute('label') === choose && b.getClientRects().length), 'Knopf ' + choose);
      pane().top.focus();
      button.click();
      `,
      [choose, place],
    )
  }

  /**
   * Sichtbare Knöpfe des Add-ins je Lesefläche (Hauptfenster, Tabs, eigene Fenster), samt
   * Beschriftungen, die nicht in ihren Knopf passen.
   */
  responseButtons(): Promise<{ labels: string[]; overflowing: string[] }[]> {
    return this.chrome(
      `
      const [widgetId] = arguments;
      const panes = [];
      for (const type of ['mail:3pane', 'mail:messageWindow']) {
        for (const win of Services.wm.getEnumerator(type)) {
          for (const context of win.browsingContext.getAllBrowsingContextsInSubtree()) {
            if (context.currentURI?.spec === 'about:message' && context.window.gMessage) panes.push(context.window);
          }
        }
      }
      return panes.map((pane) => {
        const own = [...pane.document.querySelectorAll('[id^="mail-addin-ed-"], [id^="' + widgetId + '-messageDisplayAction"]')]
          .filter((b) => b.getClientRects().length);
        const fits = (b) => {
          const box = b.getBoundingClientRect();
          return [...b.querySelectorAll('.toolbarbutton-text, .toolbarbutton-icon')].every((part) => {
            const inner = part.getBoundingClientRect();
            return inner.left >= box.left && inner.right <= box.right + 0.5 && part.scrollWidth <= part.clientWidth + 1;
          });
        };
        return {
          labels: own.map((b) => b.getAttribute('label')),
          overflowing: own.filter((b) => !fits(b)).map((b) => b.getAttribute('label')),
        };
      });
      `,
      [WIDGET_ID],
    )
  }

  /** Rechtsklick auf die markierte Mail in der Nachrichtenliste; wählt den Eintrag `choose`. */
  respondFromList(choose: string): Promise<string[]> {
    return this.chrome(
      `
      const [widgetId, choose] = arguments;
      const about3Pane = Services.wm.getMostRecentWindow('mail:3pane').document.getElementById('tabmail').currentAbout3Pane;
      const { threadTree } = about3Pane;
      const row = threadTree.getRowAtIndex(threadTree.selectedIndex);
      const { left, top, width, height } = row.getBoundingClientRect();
      row.dispatchEvent(new about3Pane.MouseEvent('contextmenu', {
        bubbles: true, cancelable: true, button: 2, clientX: left + width / 2, clientY: top + height / 2,
      }));
      const menu = about3Pane.document.getElementById('mailContext');
      const group = await waitFor(() => menu.state === 'open' && menu.querySelector('[id^="' + widgetId + '-menuitem-"]'), 'Eintrag des Add-ins');
      // Wie ein Benutzer: Untermenü aufklappen und den Eintrag auslösen
      group.openMenu(true);
      const submenu = group.menupopup;
      await waitFor(() => submenu.state === 'open', 'Untermenü offen');
      const items = [...submenu.querySelectorAll('menuitem')];
      const labels = items.map((item) => item.getAttribute('label'));
      submenu.activateItem(items.find((item) => item.getAttribute('label') === choose));
      return labels;
      `,
      [WIDGET_ID, choose],
    )
  }

  /** Drückt Alt+Umschalt+`key` im Hauptfenster. */
  pressAltShiftInMain(key: string): Promise<void> {
    return this.pressInMain([KEY_ALT, KEY_SHIFT, key.toUpperCase()])
  }

  private pressInMain(keys: string[]): Promise<void> {
    return this.inWindow('mail:3pane', async () => {
      await this.m.execute('window.focus();')
      await this.m.send('WebDriver:PerformActions', {
        actions: [
          {
            type: 'key',
            id: 'tastatur',
            actions: [
              ...keys.map((value) => ({ type: 'keyDown', value })),
              ...keys.toReversed().map((value) => ({ type: 'keyUp', value })),
            ],
          },
        ],
      })
      await this.m.send('WebDriver:ReleaseActions')
    })
  }

  /** Wartet, bis der Editor von selbst aufgeht und seinen Text geladen hat. */
  waitForEditor(): Promise<number> {
    return this.chrome<number>(`
      await waitFor(() => editorWindows().some((w) => {
        const b = w.document.getElementById('requestFrame');
        return b.webProgress && !b.webProgress.isLoadingDocument;
      }), 'Editor-Fenster');
      await new Promise((r) => setTimeout(r, 700));
      return editorWindows().length;
    `)
  }

  /** Füllt die Zwischenablage wie ein fremdes Programm. */
  setClipboard(html: string, text: string): Promise<void> {
    return this.chrome(
      `
      const [html, text] = arguments;
      const transferable = Cc['@mozilla.org/widget/transferable;1'].createInstance(Ci.nsITransferable);
      transferable.init(null);
      for (const [flavor, value] of [['text/html', html], ['text/plain', text]]) {
        const data = Cc['@mozilla.org/supports-string;1'].createInstance(Ci.nsISupportsString);
        data.data = value;
        transferable.addDataFlavor(flavor);
        transferable.setTransferData(flavor, data);
      }
      Services.clipboard.setData(transferable, null, Ci.nsIClipboard.kGlobalClipboard);
      `,
      [html, text],
    )
  }

  /** Beantwortet Thunderbirds Frage nach einem freiwilligen Recht; liefert deren Text. */
  answerPermissionPrompt(allow: boolean): Promise<string> {
    return this.chrome<string>(
      `
      const [allow] = arguments;
      const { document } = Services.wm.getMostRecentWindow('mail:3pane');
      const prompt = await waitFor(() => document.querySelector('#addon-webext-permissions-notification[buttonlabel]'), 'Frage nach dem Recht');
      await new Promise((r) => setTimeout(r, 800));
      const text = prompt.textContent;
      (allow ? prompt.button : prompt.secondaryButton).click();
      await new Promise((r) => setTimeout(r, 800));
      return text;
      `,
      [allow],
    )
  }

  /** Wartet auf ein neues Verfassen-Fenster. */
  waitForCompose(): Promise<void> {
    return this.chrome(`
      await waitFor(composeWindow, 'Verfassen-Fenster');
      await new Promise((r) => setTimeout(r, 1000));
    `)
  }

  /** Felder des Verfassen-Fensters. */
  composeFields(): Promise<{ to: string; subject: string }> {
    return this.chrome(`
      const win = composeWindow();
      win.GetComposeDetails();
      const { to, subject } = win.gMsgCompose.compFields;
      return { to, subject };
    `)
  }

  /** Stösst «Später senden» an und wartet auf die Rückfrage des Add-ins; gibt deren Titel zurück. */
  sendLaterAndWaitForQuestion(): Promise<string> {
    return this.chrome<string>(`
      Promise.resolve(composeWindow().SendMessageLater()).catch(() => undefined);
      const frame = await waitFor(() => {
        const win = checkWindow();
        const b = win && win.document.getElementById('requestFrame');
        return b && b.webProgress && !b.webProgress.isLoadingDocument && b;
      }, 'Senden-Prüfung');
      await new Promise((r) => setTimeout(r, 500));
      return frame.contentTitle;
    `)
  }

  /** Antwortet in der Senden-Prüfung: Knopf auslösen oder (null) das Fenster schliessen. */
  async answerSendQuestion(label: string | null): Promise<string> {
    return this.chrome<string>(
      `
      const [label] = arguments;
      const win = checkWindow();
      if (label === null) {
        win.close();
        await new Promise((r) => setTimeout(r, 700));
        return '';
      }
      const mm = win.document.getElementById('requestFrame').messageManager;
      const text = await new Promise((resolve) => {
        mm.addMessageListener('mail-addin-test:check', (msg) => resolve(msg.data));
        const code = '(() => { const doc = content.document; const buttons = [...doc.querySelectorAll("button")];'
          + 'const text = doc.body.textContent;'
          + 'sendAsyncMessage("mail-addin-test:check", text);'
          + 'const wanted = decodeURIComponent("' + encodeURIComponent(label) + '");'
          + 'buttons.find((b) => b.textContent === wanted).click(); })()';
        mm.loadFrameScript('data:,' + encodeURIComponent(code), false);
      });
      await waitFor(() => !checkWindow(), 'Rückfrage geschlossen');
      await new Promise((r) => setTimeout(r, 700));
      return text;
      `,
      [label],
    )
  }

  /** Anzahl Mails im Postausgang. */
  outboxCount(): Promise<number> {
    return this.chrome<number>(`
      const root = MailServices.accounts.localFoldersServer.rootFolder;
      const outbox = root.getFolderWithFlags(Ci.nsMsgFolderFlags.Queue);
      return outbox ? [...outbox.messages].length : 0;
    `)
  }

  /** Ist das Verfassen-Fenster offen und wieder bedienbar? */
  composeIsUnlocked(): Promise<boolean> {
    return this.chrome<boolean>(`
      const win = composeWindow();
      return Boolean(win) && !win.gWindowLocked;
    `)
  }

  /** Signatur der Testidentität, so wie Thunderbird sie speichert. */
  identitySignature(): Promise<{ html: string; isHtml: boolean }> {
    return this.chrome(`
      const identity = MailServices.accounts.allIdentities[0];
      return { html: identity.htmlSigText, isHtml: identity.htmlSigFormat };
    `)
  }

  /** Holt das Editor-Fenster mit diesem URL-Teil; schliesst die anderen. */
  keepEditorWindow(urlPart: string): Promise<void> {
    return this.chrome(
      `
      const [urlPart] = arguments;
      const urlOf = (w) => w.document.getElementById('requestFrame').currentURI.spec;
      await waitFor(() => editorWindows().some((w) => urlOf(w).includes(urlPart)), 'Editor ' + urlPart);
      for (const w of editorWindows()) if (!urlOf(w).includes(urlPart)) w.close();
      await new Promise((r) => setTimeout(r, 700));
      `,
      [urlPart],
    )
  }

  /** Rechtsklick in den Text des Editors; liefert die sichtbaren Einträge des Add-ins. */
  async editorMenuLabels(selector: string): Promise<string[]> {
    // WebDriver misst ab der Mitte des Elements; hier ist das die ganze Seite
    const offset = await this.editorPage<{ x: number; y: number }>(`
      const { left, top } = content.document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return {
        x: Math.round(left + 8 - content.innerWidth / 2),
        y: Math.round(top + 8 - content.innerHeight / 2),
      };
    `)
    return this.inWindow('mail:extensionPopup', async () => {
      const frame = await this.m.send<{ value: unknown }>('WebDriver:FindElement', {
        using: 'css selector',
        value: '#requestFrame',
      })
      await this.m.send('WebDriver:PerformActions', {
        actions: [
          {
            type: 'pointer',
            id: 'maus',
            parameters: { pointerType: 'mouse' },
            actions: [
              { type: 'pointerMove', origin: frame.value, ...offset },
              { type: 'pointerDown', button: 2 },
              { type: 'pointerUp', button: 2 },
            ],
          },
        ],
      })
      await this.m.send('WebDriver:ReleaseActions')
      return this.chrome<string[]>(
        `
        const [widgetId] = arguments;
        const menu = editorWindows()[0].document.getElementById('browserContext');
        await waitFor(() => menu.state === 'open', 'Kontextmenü', 5000);
        // Die Einträge passt das Add-in nach dem Öffnen an (onShown + refresh)
        await new Promise((r) => setTimeout(r, 500));
        const labels = [...menu.querySelectorAll('[id*="' + widgetId + '-menuitem-"]')]
          .filter((item) => !item.hidden && item.localName === 'menuitem')
          .map((item) => item.getAttribute('label'));
        menu.hidePopup();
        return labels;
        `,
        [WIDGET_ID],
      )
    })
  }

  /**
   * Speichert die Arbeitsweise samt weiteren Einstellungen, ohne einen Editor zu öffnen. Das
   * Hintergrundskript liest sie beim nächsten Start; über die Oberfläche: `chooseWorkMode`.
   */
  setWorkMode(
    workMode: 'editorOnly' | 'sideBySide',
    otherSettings: Record<string, unknown> = {},
  ): Promise<void> {
    return this.chrome(
      `
      const [settings] = arguments;
      const { extension } = WebExtensionPolicy.getByID('mail-addin@lod911');
      const { ExtensionStorageIDB } = ChromeUtils.importESModule('resource://gre/modules/ExtensionStorageIDB.sys.mjs');
      const db = await ExtensionStorageIDB.open(ExtensionStorageIDB.getStoragePrincipal(extension));
      await db.set({ settings });
      await extension.terminateBackground();
      await extension.wakeupBackground();
      const isEditorOnly = settings.workMode === 'editorOnly';
      await waitFor(() => Services.prefs.getBoolPref('extensions.mail-addin.editorOnly', null) === isEditorOnly, 'Arbeitsweise');
      `,
      [{ workMode, ...otherSettings }],
    )
  }

  /** Öffnet im Editor die Einstellungen und wartet auf den Dialog: Er wird erst dann geladen. */
  async openSettings(): Promise<void> {
    await this.runCommand('Einstellungen …')
    await this.editorPage(`
      const doc = content.document;
      for (let i = 0; i < 100 && !doc.querySelector('.setd [role="tab"]'); i++) {
        await new Promise((r) => setTimeout(r, 100));
      }
      if (!doc.querySelector('.setd [role="tab"]')) throw new Error('Kein Dialog «Einstellungen»');
    `)
  }

  /** Wählt die Arbeitsweise im offenen Editor in den Einstellungen und schliesst diese wieder. */
  async chooseWorkMode(label: string): Promise<void> {
    await this.openSettings()
    await this.editorPage(`
      const select = content.document.querySelector('#setting-workMode');
      const option = [...select.options].find((o) => o.textContent === ${JSON.stringify(label)});
      if (!option) throw new Error('Keine solche Arbeitsweise');
      select.value = option.value;
      select.dispatchEvent(new content.Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 500));
      content.document.querySelector('.setd [data-act="close"]').click();
    `)
  }

  /** Schaltet im offenen Editor in den Einstellungen das Ausblenden der Originalknöpfe um. */
  async toggleHideOriginals(): Promise<void> {
    await this.openSettings()
    await this.editorPage(`
      const option = content.document.querySelector('.setd input[data-k="hideOriginalButtons"]');
      option.click();
      await new Promise((r) => setTimeout(r, 500));
      content.document.querySelector('.setd [data-act="close"]').click();
    `)
  }

  /** Drückt Ctrl+`key` im Hauptfenster, etwa für «Neue Nachricht» oder «Antworten». */
  pressCtrlInMain(key: string): Promise<void> {
    return this.pressInMain([KEY_CONTROL, key])
  }

  /** Wählt einen Eintrag im Menü «Nachricht» des Hauptfensters. */
  chooseMessageMenu(id: string): Promise<void> {
    return this.chrome(
      `
      const main = Services.wm.getMostRecentWindow('mail:3pane');
      const item = main.document.getElementById(arguments[0]);
      if (!item) throw new Error('Kein Menüeintrag ' + arguments[0]);
      item.doCommand();
      `,
      [id],
    )
  }

  /** Klickt «Neue Mail» in der Symbolleiste; liefert dessen Beschriftung. */
  clickNewButton(): Promise<string> {
    return this.chrome<string>(`
      const main = Services.wm.getMostRecentWindow('mail:3pane');
      const button = await waitFor(() => main.document.querySelector('#unifiedToolbarContent [extension="mail-addin@lod911"]'), 'Knopf Neue Mail');
      button.click();
      return button.textContent.trim();
    `)
  }

  /**
   * Öffnet das Menü «Extras» und liefert die Einträge des Add-ins mit ihrem Zustand; wählt auf
   * Wunsch einen davon. Ohne Einträge: leer.
   */
  thunderbirdMenu(choose: string | null = null): Promise<{ label: string; enabled: boolean }[]> {
    return this.chrome(
      `
      const [widgetId, choose] = arguments;
      const main = Services.wm.getMostRecentWindow('mail:3pane');
      const popup = main.document.getElementById('taskPopup');
      const group = () => popup.querySelector('[id^="' + widgetId + '-menuitem-"]');
      main.document.getElementById('menubar-items')?.closest('toolbar')?.removeAttribute('autohide');
      popup.parentNode.openMenu(true);
      await waitFor(() => popup.state === 'open', 'Menü Extras');
      // Welche Einträge möglich sind, entscheidet das Add-in erst nach dem Öffnen
      await new Promise((r) => setTimeout(r, 1200));
      let result = [];
      const menu = group();
      if (menu && !menu.hidden) {
        menu.openMenu(true);
        const submenu = menu.menupopup;
        await waitFor(() => submenu.state === 'open', 'Untermenü');
        const items = [...submenu.querySelectorAll('menuitem')];
        result = items.map((item) => ({ label: item.getAttribute('label'), enabled: !item.disabled }));
        if (choose) submenu.activateItem(items.find((item) => item.getAttribute('label') === choose));
        else submenu.hidePopup();
      }
      popup.hidePopup();
      return result;
      `,
      [WIDGET_ID, choose],
    )
  }

  /** Originalknöpfe, die gerade zu sehen sind, im Hauptfenster und in Mail-Fenstern. */
  originalButtons(): Promise<string[]> {
    return this.chrome<string[]>(`
      const documents = [];
      for (const type of ['mail:3pane', 'mail:messageWindow']) {
        for (const win of Services.wm.getEnumerator(type)) {
          const collect = (w) => {
            documents.push(w.document);
            for (const b of w.document.querySelectorAll('browser')) {
              const inner = b.contentWindow;
              if (inner && /^about:(3pane|message)/.test(inner.location.href)) collect(inner);
            }
          };
          collect(win);
        }
      }
      const names = ['#folderPaneWriteMessage', '#hdrSmartReplyButton', '#hdrForwardButton', '#unifiedToolbarContent [item-id="write-message"]'];
      return names.filter((name) => documents.some((d) => [...d.querySelectorAll(name)].some((e) => e.getClientRects().length)));
    `)
  }

  /** Öffnet die angezeigte Mail in einem eigenen Tab oder Fenster. */
  openMailIn(place: 'tab' | 'window', messageId: string): Promise<void> {
    return this.chrome(
      `
      const [place, messageId] = arguments;
      const { MailUtils } = ChromeUtils.importESModule('resource:///modules/MailUtils.sys.mjs');
      const root = MailServices.accounts.localFoldersServer.rootFolder;
      const header = root.descendants.flatMap((f) => [...f.messages]).find((h) => h.messageId === messageId);
      if (place === 'window') MailUtils.openMessageInNewWindow(header);
      else Services.wm.getMostRecentWindow('mail:3pane').document.getElementById('tabmail').openTab('mailMessageTab', { messageURI: header.folder.getUriForMsg(header) });
      await new Promise((r) => setTimeout(r, 1500));
      `,
      [place, messageId],
    )
  }

  /** Klick auf einen Mail-Link, in einer Mail oder aus einem anderen Programm. */
  openMailLink(url: string): Promise<void> {
    return this.chrome(
      'MailServices.compose.OpenComposeWindowWithURI(null, Services.io.newURI(arguments[0]));',
      [url],
    )
  }

  /** Öffnet eine importierte Mail als Vorlage oder bearbeitet sie als neue Nachricht. */
  openStored(messageId: string, type: 'Draft' | 'Template' | 'EditAsNew'): Promise<void> {
    return this.chrome(
      `
      const [messageId, type] = arguments;
      const root = MailServices.accounts.localFoldersServer.rootFolder;
      const hdr = root.descendants.flatMap((f) => [...f.messages]).find((h) => h.messageId === messageId);
      const identity = MailServices.accounts.allIdentities[0];
      MailServices.compose.OpenComposeWindow(null, hdr, hdr.folder.getUriForMsg(hdr), Ci.nsIMsgCompType[type], Ci.nsIMsgCompFormat.Default, identity, null, null);
      `,
      [messageId, type],
    )
  }

  /**
   * Richtet ein Standardkonto ein (nie verbunden). Ohne eines öffnet Thunderbird weder bei Ctrl+N
   * noch bei Mail-Links ein Verfassen-Fenster; die Konten des Testprofils taugen dafür nicht.
   */
  addDefaultAccount(): Promise<void> {
    return this.chrome(`
      const [identity] = MailServices.accounts.allIdentities;
      const server = MailServices.accounts.createIncomingServer('ben', 'pop.example.com', 'pop3');
      server.loginAtStartUp = false;
      server.doBiff = false;
      const account = MailServices.accounts.createAccount();
      account.incomingServer = server;
      account.addIdentity(identity);
      MailServices.accounts.defaultAccount = account;
    `)
  }

  /** Stellt ein, ob der Absender Mails als HTML verfasst. */
  setComposeHtml(isHtml: boolean): Promise<void> {
    return this.chrome('MailServices.accounts.allIdentities[0].composeHtml = arguments[0];', [
      isHtml,
    ])
  }

  /** Das Hintergrundskript schläft und wacht nicht mehr auf, als hinge es fest. */
  async freezeBackground(): Promise<void> {
    await this.stopBackground()
    await this.chrome(`
      const { extension } = WebExtensionPolicy.getByID('mail-addin@lod911');
      extension.wakeupBackground = () => new Promise(() => {});
    `)
  }

  /** Setzt den eigenen Text über die HTML-Ansicht; übernommen wird er beim nächsten Schritt. */
  async setEditorHtml(html: string): Promise<void> {
    await this.runCommand('HTML-Ansicht ein/aus')
    await this.editorPage(`
      const field = content.document.querySelector('.html-view textarea');
      field.value = ${JSON.stringify(html)};
      field.dispatchEvent(new content.Event('input', { bubbles: true }));
    `)
  }

  /** Alle Entwürfe, in jedem Konto. */
  draftCount(): Promise<number> {
    return this.chrome<number>(`
      const all = MailServices.accounts.accounts.flatMap((a) => a.incomingServer.rootFolder.descendants);
      const drafts = all.filter((f) => f.getFlag(Ci.nsMsgFolderFlags.Drafts));
      return drafts.reduce((sum, folder) => sum + [...folder.messages].length, 0);
    `)
  }

  /** Öffnet den neusten Entwurf so, wie es ein Doppelklick im Ordner tut. */
  async openLastDraft(): Promise<void> {
    await this.chrome(`
      const all = MailServices.accounts.accounts.flatMap((a) => a.incomingServer.rootFolder.descendants);
      const folder = all.find((f) => f.getFlag(Ci.nsMsgFolderFlags.Drafts) && [...f.messages].length);
      const hdr = [...folder.messages].at(-1);
      const identity = MailServices.accounts.allIdentities[0];
      MailServices.compose.OpenComposeWindow(null, hdr, folder.getUriForMsg(hdr), Ci.nsIMsgCompType.Draft, Ci.nsIMsgCompFormat.Default, identity, null, null);
    `)
    await this.waitForCompose()
  }

  deleteDrafts(): Promise<void> {
    return this.chrome(`
      const all = MailServices.accounts.accounts.flatMap((a) => a.incomingServer.rootFolder.descendants);
      for (const folder of all.filter((f) => f.getFlag(Ci.nsMsgFolderFlags.Drafts))) {
        const messages = [...folder.messages];
        if (messages.length) folder.deleteMessages(messages, null, true, false, null, false);
        await waitFor(() => ![...folder.messages].length, 'leere Entwürfe');
      }
    `)
  }

  /** Löst Thunderbirds automatisches Speichern aus, das sonst alle paar Minuten läuft. */
  autoSave(): Promise<void> {
    return this.chrome(`
      const win = composeWindow();
      win.AutoSave();
      await waitFor(() => win.gAutoSaveKickedIn && !win.gSaveOperationInProgress, 'automatischer Entwurf');
      await new Promise((r) => setTimeout(r, 1000));
    `)
  }

  /** Verändert den Mailtext nach jedem Schreiben, wie es Thunderbird tun könnte. */
  tamperComposeBody(from: string, to: string): Promise<void> {
    return this.chrome(
      `
      const [from, to] = arguments;
      const doc = composeWindow().GetCurrentEditorElement().contentDocument;
      const change = () => {
        const walker = doc.createTreeWalker(doc.body, 4);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          if (node.data.includes(from)) node.data = node.data.replace(from, to);
        }
      };
      const { MutationObserver } = composeWindow();
      new MutationObserver(change).observe(doc, { childList: true, characterData: true, subtree: true });
      `,
      [from, to],
    )
  }

  /** Klick auf das «X» des Editors; für `answerPrompts`. */
  static readonly CLOSE_EDITOR = `
    const editor = editorWindows()[0];
    if (editor.onclose()) editor.close();
  `

  /** Der Editor verschwindet, ohne dass ihn jemand fragt, wie nach einem Absturz. */
  static readonly LOSE_EDITOR = 'editorWindows()[0].close();'

  /** Klick auf das «X» des Editors; zurück, sobald er reagiert hat. */
  async closeEditorByX(): Promise<void> {
    await this.chrome(`${MailClient.CLOSE_EDITOR} await new Promise((r) => setTimeout(r, 700));`)
  }

  /** Klick auf das «X» des Hauptfensters, dann auf das des Editors. */
  async closeMainThenEditor(): Promise<void> {
    // Marionette braucht ein offenes Fenster, um weiterzumachen
    this.mainHandle = await this.inWindow('mail:extensionPopup', async () => {
      const { value } = await this.m.send<{ value: string }>('WebDriver:GetWindowHandle')
      return value
    })
    await this.m.send('WebDriver:SwitchToWindow', { handle: this.mainHandle })
    await this.chrome(`Services.wm.getMostRecentWindow('mail:3pane').close();`)
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await this.closeEditorByX()
  }

  /** ≡ → Beenden; zurück, sobald der Editor fragt. */
  async quit(): Promise<void> {
    await this.chrome(`
      Services.wm.getMostRecentWindow('mail:3pane').goQuitApplication({});
      await new Promise((r) => setTimeout(r, 700));
    `)
  }

  /** Ohne Verbindung legt Thunderbird gesendete Mails in den Postausgang. */
  setOffline(offline: boolean): Promise<void> {
    return this.chrome('Services.io.offline = arguments[0];', [offline])
  }

  /** Richtet den lokalen Testserver als Ausgangsserver ein; ohne Kopie im Gesendet-Ordner. */
  useSmtpServer(port: number): Promise<void> {
    return this.chrome(
      `
      const server = MailServices.outgoingServer.createServer('smtp');
      const smtp = server.QueryInterface(Ci.nsISmtpServer);
      smtp.hostname = '127.0.0.1';
      smtp.port = arguments[0];
      server.authMethod = Ci.nsMsgAuthMethod.none;
      server.socketType = Ci.nsMsgSocketType.plain;
      MailServices.outgoingServer.defaultServer = server;
      MailServices.accounts.allIdentities[0].doFcc = false;
      `,
      [port],
    )
  }

  /** Beobachtet ab jetzt, ob je ein Verfassen-Fenster sichtbar ist (siehe `composeWasVisible`). */
  watchCompose(): Promise<void> {
    return this.chrome(`
      const main = Services.wm.getMostRecentWindow('mail:3pane');
      main.__stopWatching?.();
      const seen = { opened: 0, visible: false };
      const look = () => {
        for (const win of Services.wm.getEnumerator('msgcompose')) {
          if (isShown(win)) seen.visible = true;
        }
      };
      // Meldet Thunderbird bei jedem Fenster, das erscheint; der Takt fängt den Rest
      Services.obs.addObserver(look, 'xul-window-visible');
      const count = () => { seen.opened++; };
      Services.obs.addObserver(count, 'domwindowopened');
      const timer = main.setInterval(look, 10);
      main.__seen = seen;
      main.__stopWatching = () => {
        Services.obs.removeObserver(look, 'xul-window-visible');
        Services.obs.removeObserver(count, 'domwindowopened');
        main.clearInterval(timer);
        main.__stopWatching = null;
      };
    `)
  }

  /** War seit `watchCompose` je ein Verfassen-Fenster sichtbar? Beendet die Beobachtung. */
  composeWasVisible(): Promise<boolean> {
    return this.chrome<boolean>(`
      const main = Services.wm.getMostRecentWindow('mail:3pane');
      main.__stopWatching();
      if (!main.__seen.opened) throw new Error('Es wurde gar kein Fenster geöffnet');
      return main.__seen.visible;
    `)
  }

  /** Offene Verfassen-Fenster und wie viele davon sichtbar sind. */
  composeWindows(): Promise<{ open: number; visible: number }> {
    return this.chrome(`
      const windows = [...Services.wm.getEnumerator('msgcompose')];
      return { open: windows.length, visible: windows.filter(isShown).length };
    `)
  }

  /** Klickt «Senden» im Editor; null = Editor geschlossen, sonst die Meldung. */
  async clickSend(): Promise<string | null> {
    await this.editorPage(`content.document.querySelector('button.send').click();`)
    return this.waitForSent()
  }

  /** Wartet, bis Editor und Verfassen-Fenster zu sind; null = beide zu, sonst die Meldung. */
  async waitForSent(): Promise<string | null> {
    const isDone = await this.chrome<boolean>(`
      const isOpen = () => editorWindows().length + [...Services.wm.getEnumerator('msgcompose')].length > 0;
      await waitFor(() => !isOpen(), 'Mail gesendet', 10000).catch(() => undefined);
      return !isOpen();
    `)
    if (isDone) return null
    const isEditorOpen = (await this.editorWindowCount()) > 0
    const message = isEditorOpen && (await this.editorText('.message.error'))
    return message || (await this.describeStuckSend(isEditorOpen))
  }

  /** Woran das Senden hängen könnte, für die Ausgabe eines roten Tests. */
  private async describeStuckSend(isEditorOpen: boolean): Promise<string> {
    const editor = !isEditorOpen
      ? 'Editor zu'
      : await this.editorPage<string>(`
      const text = (selector) => content.document.querySelector(selector)?.textContent ?? '–';
      return 'Dialog: ' + text('dialog, [role=dialog], [role=alertdialog]') + ' | Fussleiste: ' + text('.status-bar');
    `)
    const windows = await this.chrome<string>(`
      return [...Services.wm.getEnumerator(null)].map((w) => {
        const state = w.document.getElementById('statusText');
        const send = w.document.getElementById('cmd_sendNow');
        return [
          w.document.documentElement.getAttribute('windowtype') || w.location.href,
          w.document.title,
          isShown(w) ? 'sichtbar' : 'versteckt',
          w.document.getElementById('infoBody')?.textContent,
          state && 'Status: ' + (state.value || state.textContent),
          send && 'Senden gesperrt: ' + send.getAttribute('disabled'),
        ].filter(Boolean).join(', ');
      }).join('\\n');
    `)
    const log = await this.chrome<string>(`
      return Services.console.getMessageArray().slice(-400).map((m) => m.message ?? String(m))
        .filter((text) => /Mail-Editor|mailnews|smtp|compose/i.test(text)).slice(-25).join('\\n');
    `)
    return `(offen ohne Meldung)\n${editor}\n${windows}\n${log}`
  }

  /**
   * Klickt «Senden», bestätigt die Fehlermeldung von Thunderbird und liefert deren Text.
   * Währenddessen darf kein Marionette-Befehl laufen: Er bräche beim Erscheinen der Meldung ab.
   */
  async sendExpectingAlert(): Promise<string> {
    await this.chrome(`
      const main = Services.wm.getMostRecentWindow('mail:3pane');
      main.__alerts = [];
      // Eine Meldung hält die Zeitgeber ihres Fensters an, darum einer ohne Fenster
      const timers = ChromeUtils.importESModule('resource://gre/modules/Timer.sys.mjs');
      main.__alertTimer = timers.setInterval(() => {
        const dialog = [...Services.wm.getEnumerator(null)].find((w) => w.document.getElementById('commonDialog'));
        const accept = dialog && dialog.document.getElementById('commonDialog').getButton('accept');
        // Wie ein Benutzer: erst bestätigen, wenn die Meldung zu sehen ist
        if (!accept || accept.disabled || !isShown(dialog)) return;
        main.__alerts.push(dialog.document.getElementById('infoBody').textContent);
        accept.click();
      }, 200);
      const { messageManager } = editorWindows()[0].document.getElementById('requestFrame');
      const click = "content.document.querySelector('button.send').click();";
      timers.setTimeout(() => messageManager.loadFrameScript('data:,' + encodeURIComponent(click), false), 200);
    `)
    // Länger, als der Editor nach dem Senden auf das Schliessen des Verfassen-Fensters wartet
    await new Promise((resolve) => setTimeout(resolve, 5000))
    return this.chrome<string>(`
      const main = Services.wm.getMostRecentWindow('mail:3pane');
      ChromeUtils.importESModule('resource://gre/modules/Timer.sys.mjs').clearInterval(main.__alertTimer);
      return main.__alerts.join('\\n');
    `)
  }

  /**
   * Beantwortet jede Rückfrage von Thunderbird mit `button`, solange `action` läuft, und liefert,
   * was gefragt wurde und ob dabei ein Verfassen-Fenster zu sehen war. `action` ist Chrome-Code
   * und läuft ohne Marionette-Befehl: Der bräche beim Erscheinen der Rückfrage ab.
   */
  async answerPrompts(
    button: 'accept' | 'cancel' | 'extra1',
    action: string,
    waitMs = 4000,
  ): Promise<{ text: string; composeVisible: boolean }[]> {
    await this.chrome(
      `
      const [button] = arguments;
      const main = Services.wm.getMostRecentWindow('mail:3pane');
      main.__prompts = [];
      const timers = ChromeUtils.importESModule('resource://gre/modules/Timer.sys.mjs');
      main.__promptTimer = timers.setInterval(() => {
        const dialog = [...Services.wm.getEnumerator(null)].find((w) => w.document.getElementById('commonDialog'));
        const choice = dialog && dialog.document.getElementById('commonDialog').getButton(button);
        if (!choice || choice.disabled || !isShown(dialog)) return;
        main.__prompts.push({
          text: dialog.document.getElementById('infoBody').textContent,
          composeVisible: [...Services.wm.getEnumerator('msgcompose')].some(isShown),
        });
        choice.click();
      }, 200);
      timers.setTimeout(() => { ${action} }, 200);
      `,
      [button],
    )
    await new Promise((resolve) => setTimeout(resolve, waitMs))
    return this.chrome(`
      const main = Services.wm.getMostRecentWindow('mail:3pane');
      ChromeUtils.importESModule('resource://gre/modules/Timer.sys.mjs').clearInterval(main.__promptTimer);
      return main.__prompts;
    `)
  }

  /** Holt den Editor nach vorn, Cursor im Text. Nach echten Tastendrücken ist es das Hauptfenster. */
  async focusEditor(): Promise<void> {
    await this.chrome(`
      editorWindows()[0].focus();
      editorWindows()[0].document.getElementById('requestFrame').focus();
    `)
    await this.editorPage(`content.document.querySelector('.editing-area').focus();`)
  }

  /** Gehen Tastendrücke in den Textbereich des Editors? */
  async editorHasFocus(): Promise<boolean> {
    const isActive = await this.chrome<boolean>(
      'return Services.focus.activeWindow === editorWindows()[0];',
    )
    return (
      isActive &&
      this.editorPage<boolean>(
        `return content.document.hasFocus() && content.document.activeElement.matches('.editing-area');`,
      )
    )
  }

  /** Klickt auf ein Element im Editor. */
  clickInEditor(selector: string): Promise<void> {
    return this.editorPage(`content.document.querySelector(${JSON.stringify(selector)}).click();`)
  }

  /** Thunderbird nimmt den Sendebefehl an, tut aber nichts (wie bei Fehlern im Verschlüsseln). */
  stallSending(): Promise<void> {
    return this.chrome('composeWindow().CompleteGenericSendMessage = async () => undefined;')
  }

  /** Ändert den Betreff direkt im Verfassen-Fenster. */
  setComposeSubject(subject: string): Promise<void> {
    return this.chrome(
      `composeWindow().document.getElementById('msgSubject').value = arguments[0];`,
      [subject],
    )
  }

  /** Text der Hinweisleiste im Verfassen-Fenster, mit dem es sich nach dem Verstecken meldet. */
  composeShownHint(): Promise<string | null> {
    return this.chrome(`
      const bar = composeWindow().gComposeNotification;
      const hint = bar.getNotificationWithValue('mail-addin-shown');
      if (!hint) return null;
      await hint.updateComplete;
      return hint.messageText.textContent.trim();
    `)
  }

  /** Lässt den Prozess abstürzen, in dem Editor und Hintergrundskript laufen. */
  crashEditor(): Promise<void> {
    return this.chrome(`
      const { browsingContext } = editorWindows()[0].document.getElementById('requestFrame');
      const pid = browsingContext.currentWindowGlobal.osPid;
      if (pid <= 0 || pid === Services.appinfo.processID) throw new Error('Editor ohne eigenen Prozess');
      const { ctypes } = ChromeUtils.importESModule('resource://gre/modules/ctypes.sys.mjs');
      const libc = ctypes.open('libc.so.6');
      const kill = libc.declare('kill', ctypes.default_abi, ctypes.int, ctypes.int, ctypes.int);
      kill(pid, 9);
      libc.close();
      await new Promise((r) => setTimeout(r, 2000));
    `)
  }

  /** Schaltet das Add-in aus und wieder ein. */
  async restartAddon(): Promise<void> {
    await this.setAddonEnabled(false)
    await this.setAddonEnabled(true)
  }

  setAddonEnabled(isEnabled: boolean): Promise<void> {
    return this.chrome(
      `
      const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
      const addon = await AddonManager.getAddonByID('mail-addin@lod911');
      await (arguments[0] ? addon.enable() : addon.disable());
      await new Promise((r) => setTimeout(r, 1000));
      `,
      [isEnabled],
    )
  }

  /** Anzahl offener Editor-Fenster. */
  editorWindowCount(): Promise<number> {
    return this.chrome<number>('return editorWindows().length;')
  }

  /** Bildschirmfoto des Editor-Fensters nach artifacts/thunderbird/<name>.png. */
  screenshotEditor(name: string): Promise<string> {
    return this.inWindow('mail:extensionPopup', async () => {
      const shot = await this.m.send<{ value: string }>('WebDriver:TakeScreenshot', {})
      const file = path.join(ARTIFACTS_DIR, `${name}.png`)
      fs.writeFileSync(file, Buffer.from(shot.value, 'base64'))
      return file
    })
  }

  /** Was der Kopfbereich im Editor zeigt; Empfänger mit ganzer Adresse. */
  editorHeader(): Promise<EditorHeader | null> {
    return this.editorPage<EditorHeader | null>(`
      const doc = content.document;
      if (!doc.querySelector('.mail-header')) return null;
      const control = (label) => {
        const found = [...doc.querySelectorAll('.mail-header label')].find((l) => l.textContent === label);
        return found ? found.control : null;
      };
      const recipients = (label) => {
        const field = control(label);
        return field && [...field.closest('.recipients').querySelectorAll('.recipient-name')].map((b) => b.title);
      };
      const active = doc.activeElement;
      return {
        sender: control('Absender').selectedOptions[0].textContent,
        senders: [...control('Absender').options].map((o) => o.textContent),
        to: recipients('An'),
        cc: recipients('Cc'),
        bcc: recipients('Bcc'),
        subject: control('Betreff').value,
        focus: active.labels && active.labels.length ? active.labels[0].textContent : active.className,
      };
    `)
  }

  /** Klickt ins Feld des Kopfbereichs (Cc und Bcc nötigenfalls zuerst einblenden) und tippt. */
  async typeInHeader(label: string, text: string, { replace = false } = {}): Promise<void> {
    await this.editorPage(`
      const doc = content.document;
      const label = ${JSON.stringify(label)};
      const find = () => [...doc.querySelectorAll('.mail-header label')].find((l) => l.textContent === label);
      if (!find()) {
        [...doc.querySelectorAll('.mail-header-more button')].find((b) => b.textContent === label).click();
        await new Promise((r) => setTimeout(r, 200));
      }
      const field = find().control;
      field.focus();
      field.setSelectionRange(${replace} ? 0 : field.value.length, field.value.length);
    `)
    await this.pressKeysInEditor([...text])
  }

  /** Wählt den Absender im Kopfbereich und wartet, bis Thunderbird die Signatur getauscht hat. */
  async chooseSender(label: string): Promise<void> {
    await this.editorPage(`
      const select = content.document.querySelector('.mail-header select');
      const option = [...select.options].find((o) => o.textContent.includes(${JSON.stringify(label)}));
      select.focus();
      select.value = option.value;
      select.dispatchEvent(new content.Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 700));
    `)
  }

  /** Legt im Testkonto einen weiteren Absender an, Signatur wie beim ersten über dem Zitat. */
  addIdentity(options: {
    name: string
    email: string
    signature: string
    /** Signatur unter statt über dem Zitat */
    isSignatureBelow?: boolean
    /** Feste Empfänger in Bcc */
    bcc?: string
    /** Verlangt immer eine Lesebestätigung */
    returnReceipt?: boolean
  }): Promise<void> {
    return this.chrome(
      `
      const [{ name, email, signature, isSignatureBelow = false, bcc, returnReceipt }] = arguments;
      const [first] = MailServices.accounts.allIdentities;
      const account = MailServices.accounts.accounts.find((a) => a.identities.some((i) => i.key === first.key));
      const identity = MailServices.accounts.createIdentity();
      identity.fullName = name;
      identity.email = email;
      identity.composeHtml = true;
      identity.replyOnTop = 1;
      identity.sigBottom = isSignatureBelow;
      identity.sigOnReply = true;
      identity.sigOnForward = true;
      identity.htmlSigFormat = true;
      identity.htmlSigText = signature;
      identity.doFcc = false;
      if (bcc) {
        identity.doBcc = true;
        identity.doBccList = bcc;
      }
      if (returnReceipt) {
        identity.setBoolAttribute('use_custom_prefs', true);
        identity.setBoolAttribute('request_return_receipt_on', true);
      }
      account.addIdentity(identity);
      `,
      [options],
    )
  }

  /** Legt Kontakte (vCard) und Verteilerlisten an; ohne `book` im persönlichen Adressbuch. */
  fillAddressBook(options: {
    /** Name eines weiteren Adressbuchs, das dafür angelegt wird */
    book?: string
    /** Zeilen der vCard ohne BEGIN, VERSION und END */
    contacts?: string[][]
    lists?: { name: string; description?: string; members: string[] }[]
  }): Promise<void> {
    return this.chrome(
      `
      const [{ book: bookName, contacts = [], lists = [] }] = arguments;
      const { VCardUtils } = ChromeUtils.importESModule('resource:///modules/VCardUtils.sys.mjs');
      const book = MailServices.ab.getDirectoryFromId(
        bookName
          ? MailServices.ab.newAddressBook(bookName, '', Ci.nsIAbManager.JS_DIRECTORY_TYPE)
          : 'ldap_2.servers.pab',
      );
      for (const lines of contacts) {
        const vCard = ['BEGIN:VCARD', 'VERSION:4.0', ...lines, 'END:VCARD', ''].join('\\r\\n');
        book.addCard(VCardUtils.vCardToAbCard(vCard));
      }
      for (const { name, description = '', members } of lists) {
        const list = Cc['@mozilla.org/addressbook/directoryproperty;1'].createInstance(Ci.nsIAbDirectory);
        list.isMailList = true;
        list.dirName = name;
        list.description = description;
        const created = book.addMailList(list);
        for (const email of members) created.addCard(book.cardForEmailAddress(email));
      }
      `,
      [options],
    )
  }

  /**
   * Schreibt `text` ins Feld mit dem Cursor und liefert die Vorschläge dazu; leer, wenn nach einer
   * Weile keine da sind. Ohne echte Tasten: Danach hätte ein anderes Fenster den Fokus, und die
   * Liste ginge zu.
   */
  suggestionsFor(text: string): Promise<string[]> {
    return this.editorPage(`
      const input = content.document.activeElement;
      input.value = ${JSON.stringify(text)};
      input.dispatchEvent(new content.InputEvent('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 200));
      const options = () => [...content.document.querySelectorAll('.suggestions [role="option"]')];
      const deadline = Date.now() + 2000;
      while (!options().length && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
      return options().map((o) => [...o.children].map((c) => c.textContent).join(' | '));
    `)
  }

  /** Lädt die Editor-Seite neu; sie liest dabei alles wieder aus dem Verfassen-Fenster. */
  async reloadEditor(): Promise<void> {
    await this.editorPage('content.document.documentElement.id = "alt"; content.location.reload();')
    await new Promise((resolve) => setTimeout(resolve, 1000))
    await this.waitForEditor()
    const isOld = await this.editorPage<boolean>(
      'return content.document.documentElement.id === "alt";',
    )
    if (isOld) throw new Error('Der Editor wurde nicht neu geladen')
  }

  /** Kopfzeilen, wie sie gerade im Verfassen-Fenster stehen. */
  composeHeader(): Promise<{ to: string; cc: string; bcc: string; subject: string }> {
    return this.chrome(`
      const { to, cc, bcc, subject } = composeWindow().GetComposeDetails();
      return { to, cc, bcc, subject };
    `)
  }

  /** Priorität (leer = normal) und Lesebestätigung, wie sie gerade im Verfassen-Fenster stehen. */
  composeOptions(): Promise<{ priority: string; returnReceipt: boolean }> {
    return this.chrome(`
      const { priority, returnReceipt } = composeWindow().gMsgCompose.compFields;
      return { priority, returnReceipt };
    `)
  }

  /** Wählt einen Eintrag im Menü «Optionen» des Kopfbereichs. */
  async chooseMailOption(label: string): Promise<void> {
    await this.editorPage(`
      const doc = content.document;
      doc.querySelector('.mail-options > button').click();
      await new Promise((r) => setTimeout(r, 200));
      const items = [...doc.querySelectorAll('.mail-options [role="menu"] button')];
      items.find((item) => item.textContent === ${JSON.stringify(label)}).click();
      await new Promise((r) => setTimeout(r, 300));
    `)
  }

  /**
   * Wählt Dateien über den Knopf «Anhang», so wie der Dateidialog sie liefert, und wartet, bis
   * keine mehr unterwegs ist. Gleicher Name = gleiche Datei. `vanish`: inzwischen gelöscht.
   */
  async chooseAttachments(
    files: { name: string; content: Buffer }[],
    { vanish = false } = {},
  ): Promise<void> {
    await this.chrome(
      `
      const [files, vanish] = arguments;
      const { File } = Services.wm.getMostRecentWindow('mail:3pane');
      const dir = PathUtils.join(PathUtils.tempDir, 'mail-addin-test-' + Services.appinfo.processID);
      await IOUtils.makeDirectory(dir);
      const picked = [];
      for (const { name, base64 } of files) {
        const path = PathUtils.join(dir, name);
        await IOUtils.write(path, Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
        picked.push(await File.createFromFileName(path));
        if (vanish) await IOUtils.remove(path);
      }
      const mm = editorWindows()[0].document.getElementById('requestFrame').messageManager;
      const code = '(() => { const topic = "mail-addin-test:files";'
        + 'addMessageListener(topic, function listener({ data }) {'
        + 'removeMessageListener(topic, listener);'
        + 'const input = content.document.querySelector("input.attachment-file");'
        + 'input.mozSetFileArray(data);'
        + 'input.dispatchEvent(new content.Event("change", { bubbles: true })); }); })()';
      mm.loadFrameScript('data:,' + encodeURIComponent(code), false);
      mm.sendAsyncMessage('mail-addin-test:files', picked);
      `,
      [files.map(({ name, content }) => ({ name, base64: content.toString('base64') })), vanish],
    )
    await this.editorPage(`
      await new Promise((r) => setTimeout(r, 500));
      while (content.document.querySelector('.attachment.adding')) await new Promise((r) => setTimeout(r, 50));
    `)
  }

  /**
   * Legt eine Datei samt Adresse mit Ereignissen ab, die für Thunderbird als echt gelten. Ein
   * wirkliches Ziehen aus dem Dateimanager ersetzt das nicht.
   */
  async dropOnEditor(selector: string, name: string): Promise<void> {
    await this.editorPage(`
      const target = content.document.querySelector(${JSON.stringify(selector)});
      // Mit den Rechten der Seite gefüllt, sonst dürfte sie die Dateien nicht lesen
      const page = new Cu.Sandbox(content, { sandboxPrototype: content });
      page.name = ${JSON.stringify(name)};
      const dataTransfer = Cu.evalInSandbox(\`
        const transfer = new DataTransfer();
        transfer.items.add(new File(['Inhalt'], name));
        transfer.setData('text/uri-list', 'https://example.com/');
        transfer;
      \`, page);
      const { left, top } = target.getBoundingClientRect();
      for (const type of ['dragenter', 'dragover', 'drop']) {
        const event = new content.DragEvent(type, {
          bubbles: true, cancelable: true, composed: true, view: content, dataTransfer,
          clientX: left + 3, clientY: top + 3,
        });
        content.windowUtils.dispatchDOMEventViaPresShellForTesting(target, event);
      }
    `)
    await this.chrome('await new Promise((r) => setTimeout(r, 1000));')
  }

  /** Anhänge, die der Editor zeigt: Name und Grösse bzw. was damit nicht stimmt. */
  editorAttachments(): Promise<string[]> {
    return this.editorPage<string[]>(`
      return [...content.document.querySelectorAll('.attachment')].map((item) =>
        [...item.querySelectorAll('span')].map((span) => span.textContent).join(' | '));
    `)
  }

  /** Entfernt einen Anhang über seinen Knopf im Editor. */
  removeAttachment(name: string): Promise<void> {
    return this.editorPage(`
      const item = [...content.document.querySelectorAll('.attachment')].find((i) => i.querySelector('.attachment-name').textContent === ${JSON.stringify(name)});
      item.querySelector('.attachment-remove').click();
      await new Promise((r) => setTimeout(r, 500));
    `)
  }

  /** Öffnet einen Anhang im Editor mit Doppelklick und wartet kurz. */
  openAttachmentInEditor(name: string): Promise<void> {
    return this.editorPage(`
      const item = [...content.document.querySelectorAll('.attachment')].find((i) => i.querySelector('.attachment-name').textContent === ${JSON.stringify(name)});
      const button = item.querySelector('.attachment-open');
      button.focus();
      button.dispatchEvent(new content.MouseEvent('dblclick', { bubbles: true, detail: 2 }));
      await new Promise((r) => setTimeout(r, 1500));
    `)
  }

  /** Namen der Anhänge im Verfassen-Fenster. */
  composeAttachments(): Promise<string[]> {
    return this.chrome(`
      return [...composeWindow().gAttachmentBucket.itemChildren].map(({ attachment }) => attachment.name);
    `)
  }

  /** Inhalt eines Anhangs, den das Verfassen-Fenster senden würde. */
  async composeAttachmentContent(name: string): Promise<Buffer> {
    const base64 = await this.chrome<string>(
      `
      const [name] = arguments;
      const item = [...composeWindow().gAttachmentBucket.itemChildren].find((i) => i.attachment.name === name);
      const { file } = Services.io.newURI(item.attachment.url).QueryInterface(Ci.nsIFileURL);
      return btoa(String.fromCharCode(...(await IOUtils.read(file.path))));
      `,
      [name],
    )
    return Buffer.from(base64, 'base64')
  }

  /** Hängt im Verfassen-Fenster selbst etwas an, wie eine andere Erweiterung. */
  attachInCompose(name: string): Promise<void> {
    return this.chrome(
      `
      const [name] = arguments;
      const path = PathUtils.join(PathUtils.tempDir, name);
      await IOUtils.writeUTF8(path, name);
      const attachment = Cc['@mozilla.org/messengercompose/attachment;1'].createInstance(Ci.nsIMsgAttachment);
      attachment.name = name;
      attachment.url = PathUtils.toFileURI(path);
      await composeWindow().AddAttachments([attachment]);
      await new Promise((r) => setTimeout(r, 500));
      `,
      [name],
    )
  }

  /** Titel des Editor-Fensters, wie ihn auch die Taskleiste zeigt. */
  editorTitle(): Promise<string> {
    return this.chrome<string>('return editorWindows()[0].document.title;')
  }

  /** Schliesst alle Verfassen- und Editor-Fenster ohne Rückfrage. */
  closeAll(): Promise<void> {
    return this.chrome(`
      for (const w of editorWindows()) w.close();
      for (const w of [...Services.wm.getEnumerator('msgcompose')]) {
        w.ComposeCanClose = () => true;
        w.gContentChanged = false;
        w.close();
      }
      await waitFor(() => ![...Services.wm.getEnumerator('msgcompose')].length && !editorWindows().length, 'Fenster geschlossen');
    `)
  }

  /** Führt `action` mit Marionette im obersten Fenster des gegebenen Typs aus. */
  private async inWindow<T>(windowType: string, action: () => Promise<T>): Promise<T> {
    const handles = await this.m.send<string[]>('WebDriver:GetWindowHandles')
    try {
      for (const handle of handles) {
        // Ohne Fokus: Auf ein verstecktes Verfassen-Fenster würde Marionette ewig warten
        await this.m.send('WebDriver:SwitchToWindow', { handle, focus: false })
        const type = await this.m.execute<string>(
          "return document.documentElement.getAttribute('windowtype')",
        )
        if (type !== windowType) continue
        await this.m.send('WebDriver:SwitchToWindow', { handle })
        return await action()
      }
      throw new Error(`Kein Fenster vom Typ ${windowType} gefunden`)
    } finally {
      await this.m.send('WebDriver:SwitchToWindow', { handle: this.mainHandle })
    }
  }

  /**
   * Fährt im Hauptfenster mit der echten Maus (Marionette) auf ein Element, klickt auf Wunsch, und
   * ergibt den Text des Tooltips, der danach aufgeht; `null`, wenn keiner aufgeht.
   */
  async tooltipOf(selector: string, { click = false } = {}): Promise<string | null> {
    const { value: origin } = await this.m.send<{ value: unknown }>('WebDriver:FindElement', {
      using: 'css selector',
      value: selector,
    })
    await this.chrome(`
      window.__mailAddinTooltip = new Promise((resolve) => {
        const shown = ({ originalTarget }) => {
          if (originalTarget.localName !== 'tooltip') return;
          finish(originalTarget.label || originalTarget.getAttribute('label') || originalTarget.textContent);
        };
        const finish = (text) => {
          window.removeEventListener('popupshown', shown, true);
          resolve(text);
        };
        window.addEventListener('popupshown', shown, true);
        window.setTimeout(finish, 4000, null);
      });
    `)
    const press = [
      { type: 'pointerDown', button: 0 },
      { type: 'pointerUp', button: 0 },
    ]
    try {
      await this.m.send('WebDriver:PerformActions', {
        actions: [
          {
            type: 'pointer',
            id: 'maus',
            parameters: { pointerType: 'mouse' },
            actions: [
              // Zuerst weg davon: Ein Tooltip geht nur auf, wenn die Maus neu dazukommt
              { type: 'pointerMove', x: 5, y: 300 },
              { type: 'pointerMove', origin, x: 0, y: 0 },
              ...(click ? press : []),
              { type: 'pause', duration: 100 },
              { type: 'pointerMove', origin, x: 3, y: 2 },
            ],
          },
        ],
      })
      return await this.chrome('return window.__mailAddinTooltip;')
    } finally {
      await this.m.send('WebDriver:ReleaseActions')
    }
  }

  /** Echter Rechtsklick (Marionette-Mausaktion) in den Mailtext; wartet auf das Kontextmenü. */
  private rightClickComposeBody(): Promise<void> {
    return this.inWindow('msgcompose', async () => {
      const editor = await this.m.send<{ value: unknown }>('WebDriver:FindElement', {
        using: 'css selector',
        value: '#messageEditor',
      })
      await this.m.execute(`
        const menu = document.getElementById('msgComposeContext');
        window.__mailAddinMenuShown = new Promise((r) => menu.addEventListener('popupshown', r, { once: true }));
      `)
      await this.m.send('WebDriver:PerformActions', {
        actions: [
          {
            type: 'pointer',
            id: 'maus',
            parameters: { pointerType: 'mouse' },
            actions: [
              { type: 'pointerMove', origin: editor.value, x: 0, y: -50 },
              { type: 'pointerDown', button: 2 },
              { type: 'pointerUp', button: 2 },
            ],
          },
        ],
      })
      await this.m.send('WebDriver:ReleaseActions')
      await this.m.execute(`
        await Promise.race([
          window.__mailAddinMenuShown,
          new Promise((_, reject) => setTimeout(() => reject(new Error('Kontextmenü nicht geöffnet')), 5000)),
        ]);
        // Add-in-Einträge werden beim Öffnen asynchron ergänzt.
        await new Promise((r) => setTimeout(r, 300));
      `)
    })
  }

  /** Drückt Ctrl+Shift+E im Verfassen-Fenster (Marionette-Tastaturaktion). */
  private pressShortcutInCompose(): Promise<void> {
    return this.inWindow('msgcompose', async () => {
      await this.m.execute('window.focus(); GetCurrentEditorElement().focus();')
      await this.m.send('WebDriver:PerformActions', {
        actions: [
          {
            type: 'key',
            id: 'tastatur',
            actions: [
              { type: 'keyDown', value: KEY_CONTROL },
              { type: 'keyDown', value: KEY_SHIFT },
              { type: 'keyDown', value: 'E' },
              { type: 'keyUp', value: 'E' },
              { type: 'keyUp', value: KEY_SHIFT },
              { type: 'keyUp', value: KEY_CONTROL },
            ],
          },
        ],
      })
      await this.m.send('WebDriver:ReleaseActions')
    })
  }
}
