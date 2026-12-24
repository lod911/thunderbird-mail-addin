// Läuft im Innern von Thunderbird, mit vollen Rechten. Einzige Aufgabe: Verfassen-Fenster verstecken,
// zeigen und schliessen. Alles andere gehört in platform/ mit offiziellen Schnittstellen.

const COMPOSE_URL = 'chrome://messenger/content/messengercompose/messengercompose.xhtml'
/** Fortschritt beim Senden; fragt nichts */
const PROGRESS_URL = 'chrome://messenger/content/messengercompose/sendProgress.xhtml'

/**
 * Arbeitsweise «Nur Editor». Als Voreinstellung gespeichert, weil sie beim Öffnen eines Fensters
 * sofort feststehen muss, auch direkt nach dem Start.
 */
const EDITOR_ONLY_PREF = 'extensions.mail-addin.editorOnly'
/** So lange darf der Editor brauchen, bis das versteckte Fenster von selbst erscheint */
const EDITOR_TIMEOUT_MS = 10_000
/** Reserve, falls Thunderbird das Ende seines Starts nie meldet */
const STARTUP_TIMEOUT_MS = 60_000

/** Fenster, die dieses Add-in versteckt hat */
const hidden = new Set()
/** Versteckte Fenster, deren Editor noch nicht bereit ist */
const awaitingEditor = new Set()

/** Anzahl nächster Fenster, die trotz «Nur Editor» sichtbar aufgehen sollen («Extras») */
let visibleNext = 0

const isEditorOnly = () => Services.prefs.getBoolPref(EDITOR_ONLY_PREF, false)

const frameOf = (win) =>
  win.docShell.treeOwner
    .QueryInterface(Ci.nsIInterfaceRequestor)
    .getInterface(Ci.nsIAppWindow)
    .QueryInterface(Ci.nsIBaseWindow)

/** Fehlt bei Fenstern, die Thunderbird mit einem Text statt mit Angaben öffnet (`-compose`) */
function composeParamsOf(win) {
  try {
    return win.arguments[0].QueryInterface(Ci.nsIMsgComposeParams)
  } catch {
    return null
  }
}

/** Wird das eine Nur-Text-Mail? Entscheidet wie Thunderbird, aber bevor das Fenster erscheint. */
function isPlainText(win) {
  const { HTML, PlainText, OppositeOfDefault } = Ci.nsIMsgCompFormat
  const params = composeParamsOf(win)
  if (params?.format === HTML) return false
  if (params?.format === PlainText) return true
  const identity = params?.identity ?? MailServices.accounts.defaultAccount?.defaultIdentity
  const isUsual = identity?.composeHtml === false
  return params?.format === OppositeOfDefault ? !isUsual : isUsual
}

function hideIfWanted(win, extension) {
  if (win.location.href !== COMPOSE_URL) return
  if (visibleNext > 0) {
    visibleNext--
    return
  }
  if (!isEditorOnly() || isPlainText(win)) return
  // Vor dem Ende des Ladens gesetzt, zeigt Thunderbird das Fenster gar nie an
  setShown(win, false)
  hidden.add(win)
  awaitingEditor.add(win)
  const forget = () => {
    hidden.delete(win)
    awaitingEditor.delete(win)
  }
  win.addEventListener('unload', forget, { once: true })
  showWithoutEditor(win, extension)
}

/** Kommt kein Editor, etwa weil das Hintergrundskript nicht antwortet, erscheint die Mail. */
async function showWithoutEditor(win, extension) {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  // Vorher startet Thunderbird auch das Hintergrundskript nicht
  await Promise.race([ExtensionParent.browserStartupPromise, wait(STARTUP_TIMEOUT_MS)])
  await wait(EDITOR_TIMEOUT_MS)
  if (awaitingEditor.has(win)) show(win, extension)
}

function setShown(win, isShown) {
  const frame = frameOf(win)
  // Ein aktives Fenster macht der Fokus-Verwalter von selbst sichtbar, ein gesperrtes nicht
  // (nsFocusManager::WindowRaised). Versteckt soll es auch keine Eingaben erhalten.
  frame.enabled = isShown
  frame.visibility = isShown
}

/** Zeigt das Fenster endgültig, mit einer kurzen Erklärung. */
function show(win, extension) {
  hidden.delete(win)
  const hadEditor = !awaitingEditor.delete(win)
  setShown(win, true)
  win.focus()
  const bar = win.gComposeNotification
  const label = extension.localizeMessage(hadEditor ? 'composeShown' : 'editorMissing')
  bar?.appendNotification('mail-addin-shown', { label, priority: bar.PRIORITY_INFO_HIGH }, [])
}

/**
 * Fragt Thunderbird etwas zu einer versteckten Mail (Speichern beim Beenden, fehlender Betreff,
 * Sendefehler), ist sie so lange zu sehen. Danach übernimmt wieder der Editor.
 */
function showWhileAsking(dialog) {
  const win = dialog.opener
  if (!hidden.has(win) || dialog.location.href === PROGRESS_URL) return
  setShown(win, true)
  dialog.addEventListener(
    'unload',
    () => {
      // Beim Schliessen entsperrt und aktiviert Thunderbird das Fenster nochmals: erst danach
      win.setTimeout(() => {
        if (hidden.has(win)) setShown(win, false)
      }, 0)
    },
    { once: true },
  )
}

/**
 * Schliesst eine versteckte Mail wie das «X» an ihrem Fenster: still, wenn sie unverändert ist,
 * sonst mit Thunderbirds Frage «Speichern?». Bricht der User ab, geht es im Fenster weiter.
 * Liefert false, wenn das Fenster gar nicht (mehr) versteckt ist.
 */
function closeAsking(win, extension) {
  if (!hidden.has(win)) return false
  if (isVisible(win)) {
    // Thunderbird fragt gerade etwas; eine zweite Frage darüber hilft niemandem
    show(win, extension)
  } else if (win.ComposeCanClose()) {
    win.close()
  } else if (win.gCloseWindowAfterSave) {
    // Thunderbird speichert noch und schliesst erst danach. Misslingt das, muss man es sehen
    hidden.delete(win)
    setShown(win, true)
  } else {
    show(win, extension)
  }
  return true
}

/** Schliesst ohne Frage, wie «Nicht speichern» in Thunderbird (ComposeCanClose). */
async function discard(win) {
  for (let i = 0; i < 50 && win.gSaveOperationInProgress; i++) {
    await new Promise((resolve) => win.setTimeout(resolve, 100))
  }
  // Einen selbst gespeicherten Entwurf behält Thunderbird, den automatischen löscht es
  const isOwnDraft = win.gEditingDraft && !win.gMsgCompose.compFields.templateId
  if (win.gAutoSaveKickedIn && !isOwnDraft) win.RemoveDraft()
  win.close()
}

/**
 * Schliesst der User den Editor oder beendet er Thunderbird, fragt der Editor selbst nach dem
 * Entwurf; sonst müsste dafür das versteckte Fenster erscheinen. Antwortet der Editor nicht, gilt
 * beim nächsten Versuch wieder das Übliche: Ein hängender Editor darf nichts aufhalten.
 */
function askInEditor(win, editor, fire) {
  // Meldet sich der Editor hier an, hat er die Mail geladen
  awaitingEditor.delete(win)
  const { onclose } = editor
  const { ComposeCanClose } = win
  let isUnanswered = false
  const canAsk = () => hidden.has(win) && !editor.closed && !isUnanswered
  const ask = (isQuitting) => {
    isUnanswered = true
    if (editor.windowState === editor.STATE_MINIMIZED) editor.restore()
    editor.focus()
    fire.async(isQuitting).then(
      () => {
        isUnanswered = false
      },
      () => undefined,
    )
    return false
  }
  editor.onclose = (event) => (canAsk() ? ask(false) : onclose.call(editor, event))
  // Beim Beenden ruft Thunderbird das für jedes Verfassen-Fenster auf; `false` hält es an
  win.ComposeCanClose = () => {
    // Zu einer laufenden Übertragung kann nur Thunderbird etwas fragen
    const isBusy = win.gSendOperationInProgress || win.gSaveOperationInProgress
    return canAsk() && !isBusy && !isVisible(win) ? ask(true) : ComposeCanClose.call(win)
  }
  return () => {
    editor.onclose = onclose
    win.ComposeCanClose = ComposeCanClose
  }
}

/** Wie zuletzt beendet werden sollte, etwa `restart` nach einem Update */
let quitMode = null
const quitRequested = {
  observe(_subject, _topic, mode) {
    quitMode = mode
  },
}

/** Beendet Thunderbird wie `goQuitApplication`, auch ohne Hauptfenster. */
function quit(mode) {
  const cancelQuit = Cc['@mozilla.org/supports-PRBool;1'].createInstance(Ci.nsISupportsPRBool)
  Services.obs.notifyObservers(cancelQuit, 'quit-application-requested', mode)
  if (cancelQuit.data) return
  const { eAttemptQuit, eRestart } = Ci.nsIAppStartup
  Services.startup.quit(mode === 'restart' ? eAttemptQuit | eRestart : eAttemptQuit)
}

/** `nsIBaseWindow.visibility` meldet immer `true` (Bug 306245), das Betriebssystem-Fenster nicht. */
const isVisible = (win) => win.windowUtils.isParentWindowMainWidgetVisible

const { ExtensionParent } = ChromeUtils.importESModule(
  'resource://gre/modules/ExtensionParent.sys.mjs',
)
const { apiManager } = ExtensionParent
const { setTimeout } = ChromeUtils.importESModule('resource://gre/modules/Timer.sys.mjs')
const { MailServices } = ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs')

this.composeVisibility = class extends ExtensionCommon.ExtensionAPI {
  /** Keine Mail darf versteckt zurückbleiben. */
  showAll = () => {
    for (const win of [...hidden]) show(win, this.extension)
  }

  windowOpened = {
    observe: (win) => {
      // Erst jetzt stehen Adresse und Argumente fest, sichtbar ist noch nichts
      win.addEventListener(
        'DOMContentLoaded',
        () => {
          hideIfWanted(win, this.extension)
          showWhileAsking(win)
        },
        { once: true },
      )
    },
  }

  /** Mit dem Add-in (`events` im Manifest), noch vor dem Hintergrundskript */
  onStartup() {
    if (this.isObserving) return
    this.isObserving = true
    Services.obs.addObserver(this.windowOpened, 'domwindowopened')
    Services.obs.addObserver(quitRequested, 'quit-application-requested')
    // Alle Editoren sind damit weg; ihre leeren Fenster bleiben aber stehen
    apiManager.on('extension-process-crash', this.showAll)
  }

  /** Add-in deaktiviert, entfernt oder aktualisiert, oder Thunderbird wird beendet */
  onShutdown(isAppShutdown) {
    if (this.isObserving) {
      Services.obs.removeObserver(this.windowOpened, 'domwindowopened')
      Services.obs.removeObserver(quitRequested, 'quit-application-requested')
      apiManager.off('extension-process-crash', this.showAll)
    }
    this.isObserving = false
    if (!isAppShutdown) this.showAll()
  }

  getAPI(context) {
    const { extension } = context
    /** Fenster der Seite, die aufruft: der Editor */
    const callerWindow = () => context.xulBrowser.ownerDocument.defaultView
    const windowOf = (tabId) => {
      const win = extension.tabManager.get(tabId).nativeTab
      if (win.location?.href !== COMPOSE_URL) throw new Error(`Kein Verfassen-Fenster: ${tabId}`)
      return win
    }
    return {
      composeVisibility: {
        setEditorOnly: async (value) => {
          Services.prefs.setBoolPref(EDITOR_ONLY_PREF, value)
        },
        showNext: async () => {
          visibleNext++
        },
        cancelShowNext: async () => {
          visibleNext = Math.max(0, visibleNext - 1)
        },
        isHidden: async (tabId) => hidden.has(windowOf(tabId)),
        isVisible: async (tabId) => isVisible(windowOf(tabId)),
        show: async (tabId) => show(windowOf(tabId), extension),
        closeAsking: async (tabId) => closeAsking(windowOf(tabId), extension),
        discard: async (tabId) => discard(windowOf(tabId)),
        quitAfterClose: async () => {
          const mode = quitMode
          callerWindow().addEventListener('unload', () => setTimeout(() => quit(mode), 0), {
            once: true,
          })
        },
        onCloseRequested: new ExtensionCommon.EventManager({
          context,
          name: 'composeVisibility.onCloseRequested',
          register: (fire, tabId) => askInEditor(windowOf(tabId), callerWindow(), fire),
        }).api(),
      },
    }
  }
}
