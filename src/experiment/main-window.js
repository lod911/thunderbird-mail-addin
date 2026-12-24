// Läuft im Innern von Thunderbird, mit vollen Rechten. Zwei Aufgaben: die drei Antwortknöpfe ins
// Lesefenster setzen (Thunderbird erlaubt jedem Add-in nur einen, S8.7) und auf Wunsch die
// Originalknöpfe ausblenden (S7.11).

/** Vor dem Hintergrundskript bekannt, damit die Knöpfe beim Start nicht erst auftauchen */
const HIDE_PREF = 'extensions.mail-addin.hideOriginalButtons'

/** Namen der Befehle im Manifest; Knopf und Tastenkürzel lösen dasselbe aus */
const BUTTONS = [
  { command: 'ed-reply', text: 'replyInEditor', title: 'replyTitle', icon: 'reply' },
  { command: 'ed-replyAll', text: 'replyAllInEditor', title: 'replyAllTitle', icon: 'reply-all' },
  { command: 'ed-forward', text: 'forwardInEditor', title: 'forwardTitle', icon: 'forward' },
]
const idOf = ({ command }) => `mail-addin-${command}`

/** Der eine Knopf, den Thunderbird selbst einsetzt; nur ohne dieses Experiment nötig */
const MENU_BUTTON_ID = 'mail-addin_lod911-messageDisplayAction-toolbarbutton'

const MAIN_WINDOWS = ['mail:3pane', 'mail:messageWindow']

// Ändert Thunderbird diese Namen, bleiben die Knöpfe sichtbar; das stört niemanden
const HIDDEN_ORIGINALS = `
  #folderPaneWriteMessage,
  #hdrReplyToSenderButton,
  #hdrSmartReplyButton,
  #hdrForwardButton,
  #unifiedToolbarContent > [item-id="write-message"],
  #unifiedToolbarContent > [item-id="reply"],
  #unifiedToolbarContent > [item-id="reply-all"],
  #unifiedToolbarContent > [item-id="forward-inline"]`

const sheetFor = (selectors) => {
  const css = `@-moz-document url-prefix("chrome://messenger/"), url-prefix("about:") {
    ${selectors} { display: none !important; }
  }`
  return Services.io.newURI(`data:text/css,${encodeURIComponent(css)}`)
}

/** Wirkt sofort in allen offenen Fenstern, in beide Richtungen. */
function setHidden(selectors, isHidden) {
  const sheets = Cc['@mozilla.org/content/style-sheet-service;1'].getService(
    Ci.nsIStyleSheetService,
  )
  const uri = sheetFor(selectors)
  if (sheets.sheetRegistered(uri, sheets.USER_SHEET) === isHidden) return
  if (isHidden) sheets.loadAndRegisterSheet(uri, sheets.USER_SHEET)
  else sheets.unregisterSheet(uri, sheets.USER_SHEET)
}

/** Alle Leseflächen eines Fensters: im Hauptfenster, in Tabs und im eigenen Fenster. */
const messagePanesOf = (win) =>
  win.browsingContext
    .getAllBrowsingContextsInSubtree()
    .filter((context) => context.currentURI?.spec === 'about:message' && context.window)
    .map((context) => context.window)

function removeButtons(pane) {
  for (const button of BUTTONS) pane.document.getElementById(idOf(button))?.remove()
  const menuButton = pane.document.getElementById(MENU_BUTTON_ID)
  if (menuButton) menuButton.hidden = false
}

this.mainWindow = class extends ExtensionCommon.ExtensionAPI {
  insertButtons(pane) {
    const { document } = pane
    const toolbar = document.getElementById('header-view-toolbar')
    if (!toolbar || document.getElementById(idOf(BUTTONS[0]))) return
    const { extension } = this
    const buttons = BUTTONS.map((entry) => {
      const button = document.createXULElement('toolbarbutton')
      button.id = idOf(entry)
      button.className = 'toolbarbutton-1 message-header-view-button'
      button.setAttribute('label', extension.localizeMessage(entry.text))
      button.setAttribute('tooltiptext', extension.localizeMessage(entry.title))
      // Dieselben Symbole wie Thunderbird, aber blau: So bleiben sie auch ohne Text unterscheidbar
      button.style.listStyleImage = `var(--icon-${entry.icon})`
      button.style.stroke = 'light-dark(#1f6feb, #6cb0ff)'
      button.addEventListener('command', () => extension.shortcuts?.onCommand(entry.command))
      return button
    })
    toolbar.prepend(...buttons)
    // Auch für die Pfeiltasten in dieser Leiste soll es ihn nicht geben. Thunderbird setzt ihn
    // womöglich erst nach diesen Knöpfen ein
    pane.setTimeout(() => {
      const menuButton = document.getElementById(MENU_BUTTON_ID)
      if (menuButton && document.getElementById(idOf(BUTTONS[0]))) menuButton.hidden = true
    }, 0)
  }

  /** Die Lesefläche meldet sich selbst, sobald sie geladen ist */
  onMessagePane = ({ target }) => this.insertButtons(target)

  watchWindow(win) {
    const type = win.document.documentElement.getAttribute('windowtype')
    if (!this.isObserving || !MAIN_WINDOWS.includes(type)) return
    win.addEventListener('aboutMessageLoaded', this.onMessagePane)
    for (const pane of messagePanesOf(win)) this.insertButtons(pane)
  }

  windowOpened = {
    observe: (win) => {
      // Vorher ist die Art des Fensters unbekannt; die Lesefläche lädt erst danach
      win.addEventListener('DOMContentLoaded', () => this.watchWindow(win), { once: true })
    },
  }

  /** Mit dem Add-in (`events` im Manifest), noch vor dem Hintergrundskript */
  onStartup() {
    if (this.isObserving) return
    this.isObserving = true
    setHidden(HIDDEN_ORIGINALS, Services.prefs.getBoolPref(HIDE_PREF, false))
    setHidden(`#${MENU_BUTTON_ID}`, true)
    Services.obs.addObserver(this.windowOpened, 'domwindowopened')
    for (const win of Services.wm.getEnumerator(null)) {
      if (win.document.readyState === 'loading') this.windowOpened.observe(win)
      else this.watchWindow(win)
    }
  }

  /** Add-in deaktiviert, entfernt oder aktualisiert: nichts zurücklassen */
  onShutdown(isAppShutdown) {
    if (!this.isObserving) return
    this.isObserving = false
    Services.obs.removeObserver(this.windowOpened, 'domwindowopened')
    if (isAppShutdown) return
    setHidden(HIDDEN_ORIGINALS, false)
    setHidden(`#${MENU_BUTTON_ID}`, false)
    for (const win of Services.wm.getEnumerator(null)) {
      win.removeEventListener('aboutMessageLoaded', this.onMessagePane)
      for (const pane of messagePanesOf(win)) removeButtons(pane)
    }
  }

  getAPI() {
    return {
      mainWindow: {
        setOriginalButtonsHidden: async (isHidden) => {
          Services.prefs.setBoolPref(HIDE_PREF, isHidden)
          setHidden(HIDDEN_ORIGINALS, isHidden)
        },
      },
    }
  }
}
