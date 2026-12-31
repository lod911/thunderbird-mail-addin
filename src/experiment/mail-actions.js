// Läuft im Innern von Thunderbird, mit vollen Rechten. Einzige Aufgabe: Quick Actions als Knöpfe der
// obersten Symbolleiste anbieten und nach einem Klick die markierten Mails als gelesen in den
// Zielordner verschieben. Wo die Knöpfe stehen, bestimmt allein der User im Dialog «Symbolleiste
// anpassen»; Thunderbird merkt sich den Platz unter der Kennung des Knopfs.
// Eine offizielle Schnittstelle erlaubt je Add-in nur einen Knopf. Ändert Thunderbird sein Inneres,
// fehlen die Knöpfe, und der Grund steht in der Fehlerkonsole; alles andere läuft weiter.

/** Vor dem Hintergrundskript bekannt, damit gesetzte Knöpfe beim Start gleich am Platz stehen */
const PREF = 'extensions.mail-addin.mailActions'
const PREFIX = 'mail-addin-action-'
const LABELS = 'mail-addin-actions'
const NOTICE = 'mail-addin-action-notice'
/** Eigene Zeile: Ein nächster Klick, der gelingt, nimmt die Meldung zum vorigen nicht weg */
const LATE_NOTICE = 'mail-addin-action-late-notice'

const MAIN_WINDOW = 'chrome://messenger/content/messenger.xhtml'
const DETAILS = 'resource:///modules/CustomizableItemsDetails.mjs'
const STATE = 'resource:///modules/CustomizationState.mjs'
const ITEMS = 'resource:///modules/CustomizableItems.sys.mjs'
const BUTTON = 'chrome://messenger/content/unifiedtoolbar/unified-toolbar-button.mjs'
const FOLDER_ICON = 'chrome://messenger/skin/icons/new/compact/folder.svg'
const XHTML = 'http://www.w3.org/1999/xhtml'
const MODULE_TIMEOUT_MS = 30_000
const ANSWER_TIMEOUT_MS = 15_000
/** Ab dann sagt eine Meldung, dass noch verschoben wird */
const SLOW_MS = 1000
/** So lange sammeln sich Änderungen: Beim Blättern folgt eine Auswahl auf die andere */
const REFRESH_AFTER_MS = 50
/** Auswahl, Ordner, Lasche und die Mail einer eigenen Lasche */
const SELECTION_EVENTS = ['select', 'folderURIChanged', 'TabSelect', 'MsgLoaded']

const report = (text, error) => console.error(`[Mail-Editor] ${text}`, error)

const itemIdOf = ({ id }) => PREFIX + id
const templateIdOf = (action) => `${itemIdOf(action)}-template`

/** So beschreibt Thunderbird seine eigenen Knöpfe; ohne `spaces` gilt einer für alle Bereiche */
const definitionOf = (action) => ({
  id: itemIdOf(action),
  labelId: itemIdOf(action),
  templateId: templateIdOf(action),
  requiredModules: [BUTTON],
})

/** Bringt unsere Einträge in Thunderbirds Liste auf den Stand von `actions`. */
function replaceDefinitions(items, actions, toEntry = definitionOf) {
  for (let i = items.length - 1; i >= 0; i--) {
    if (items[i].id.startsWith(PREFIX)) items.splice(i, 1)
  }
  items.push(...actions.map(toEntry))
}

const systemItems = () => ChromeUtils.importESModule(DETAILS).default

/** Die Leisten aller Hauptfenster lesen Belegung und Angebot neu ein. */
const redrawToolbars = () => Services.obs.notifyObservers(null, 'unified-toolbar-state-change')

/** Thunderbirds eigene Meldungsleiste unten im Hauptfenster */
const noticesOf = (win) => win.specialTabs.msgNotificationBar

function removeNotice(win, value) {
  const notice = noticesOf(win).getNotificationWithValue(value)
  if (notice) noticesOf(win).removeNotification(notice, true)
}

/**
 * Nimmt eigene Knöpfe, die es nicht mehr gibt, aus der gespeicherten Belegung. In `places` steht
 * danach je Knopf, wo er stand.
 */
function forgetPlaces(actions, places = new Map()) {
  const { getState, storeState } = ChromeUtils.importESModule(STATE)
  const known = new Set(actions.map(itemIdOf))
  const isGone = (itemId) => itemId.startsWith(PREFIX) && !known.has(itemId)
  const state = getState()
  const gone = new Set(Object.values(state).flat().filter(isGone))
  if (gone.size === 0) return
  for (const itemId of gone) places.set(itemId, [])
  for (const [space, itemIds] of Object.entries(state)) {
    itemIds.forEach((itemId, index) => {
      if (gone.has(itemId)) places.get(itemId).push({ space, index, left: itemIds[index - 1] })
    })
    state[space] = itemIds.filter((itemId) => !gone.has(itemId))
  }
  storeState(state)
}

/** Nach dem früheren linken Nachbarn; Abstandhalter gibt es mehrere, dann zählt der nächste */
function indexForPlace(itemIds, { index, left }) {
  if (left === undefined) return 0
  const distance = (i) => Math.abs(i - (index - 1))
  const candidates = [...itemIds.keys()].filter((i) => itemIds[i] === left)
  if (candidates.length === 0) return itemIds.length
  return candidates.reduce((best, i) => (distance(i) < distance(best) ? i : best)) + 1
}

/** Setzt zurückgekehrte Knöpfe wieder dorthin, wo sie laut `places` standen. */
function restorePlaces(actions, places) {
  const known = new Set(actions.map(itemIdOf))
  const returned = [...places].filter(([itemId]) => known.has(itemId))
  if (returned.length === 0) return
  const { getState, storeState } = ChromeUtils.importESModule(STATE)
  const { getDefaultItemIdsForSpace } = ChromeUtils.importESModule(ITEMS)
  const state = getState()
  for (const [itemId, spots] of returned) {
    places.delete(itemId)
    for (const spot of spots) {
      // Bereiche in Standardbelegung speichert Thunderbird nicht
      const itemIds = state[spot.space] ?? getDefaultItemIdsForSpace(spot.space)
      if (itemIds.includes(itemId)) continue
      state[spot.space] = itemIds.toSpliced(indexForPlace(itemIds, spot), 0, itemId)
    }
  }
  storeState(state)
}

/**
 * Beschriftungen im Dialog holt Thunderbird über Fluent. Als Zeichenkette bleibt der Name wörtlich,
 * nur HTML-Zeichen läse Fluent beim Einsetzen noch als HTML.
 */
const labelOf = (action) => {
  const name = action.name.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  return `${itemIdOf(action)}-label = { ${JSON.stringify(name)} }\n`
}
const labelsOf = (actions) => actions.map(labelOf).join('')

/** Hat, was Thunderbird Experimenten nicht selbst gibt */
const systemGlobal = () => Cu.getGlobalForObject(Services)

function registerLabels(fileName, text) {
  const { L10nFileSource, L10nRegistry } = systemGlobal()
  const registry = L10nRegistry.getInstance()
  const locales = Services.locale.packagedLocales
  const folder = `resource://${LABELS}/`
  const source = L10nFileSource.createMock(
    LABELS,
    'app',
    locales,
    `${folder}{locale}/`,
    locales.map((locale) => ({ path: `${folder}${locale}/${fileName}`, source: text })),
  )
  if (registry.hasSource(LABELS)) registry.updateSources([source])
  else registry.registerSources([source])
}

const sheetService = () =>
  Cc['@mozilla.org/content/style-sheet-service;1'].getService(Ci.nsIStyleSheetService)

/** Thunderbirds Ordnersymbol, in der Farbe des Knopfs */
function sheetOf(actions) {
  const css = actions
    .map(
      (action) => `.${itemIdOf(action)} :is(.button-icon, .preview-icon) {
        content: url("${FOLDER_ICON}") !important;
        -moz-context-properties: fill, stroke !important;
        fill: ${action.color}33 !important;
        stroke: ${action.color} !important;
      }`,
    )
    .join('\n')
  return Services.io.newURI(`data:text/css,${encodeURIComponent(css)}`)
}

/**
 * Thunderbirds Liste der Knöpfe gibt es je Hauptfenster noch einmal. Heran kommt nur ein Modul,
 * das im Fenster selbst läuft.
 */
function loadWindowItems(win) {
  return new Promise((resolve, reject) => {
    const name = 'mailAddinToolbarItems'
    const script = win.document.createElementNS(XHTML, 'script')
    script.type = 'module'
    script.textContent = `import items from "${DETAILS}";
      window.${name} = items;
      window.dispatchEvent(new CustomEvent("${name}"));`
    const finish = (settle, value) => {
      script.remove()
      delete win[name]
      settle(value)
    }
    win.addEventListener(name, () => finish(resolve, win[name]), { once: true })
    script.addEventListener('error', () => finish(reject, new Error(`${DETAILS} lädt nicht`)))
    win.setTimeout(() => finish(reject, new Error(`${DETAILS} lädt zu lange`)), MODULE_TIMEOUT_MS)
    win.document.head.append(script)
  })
}

function addTemplate(doc, action) {
  const template = doc.createElementNS(XHTML, 'template')
  template.id = templateIdOf(action)
  // «is» muss schon beim Erzeugen dabei sein, sonst wird kein Knopf der Symbolleiste daraus
  const is = 'unified-toolbar-button'
  const button = template.content.ownerDocument.createElementNS(XHTML, 'button', { is })
  button.setAttribute('is', is)
  template.content.append(button)
  doc.body.append(template)
  return template
}

const ownItemsIn = (win) =>
  win.document.querySelectorAll(`#unifiedToolbarContent li[item-id^="${PREFIX}"]`)

const ownItemAround = (node) => node.closest(`li[item-id^="${PREFIX}"]`)

/**
 * Ein gesperrter Knopf bekommt keine Mausereignisse, sein Tooltip ginge nie auf. Darum steht der
 * Text auch auf dem Element darum herum.
 */
function showTitleOnItem(button) {
  ownItemAround(button)?.setAttribute('title', button.getAttribute('title'))
}

/** Thunderbird meldet so auch jeden gesperrten Knopf, den es neu aus der Vorlage zeichnet. */
function onButtonDisabled({ target }) {
  const button = ownItemAround(target)?.querySelector('button')
  if (button) showTitleOnItem(button)
}

const ownTemplatesIn = (win) => win.document.querySelectorAll(`template[id^="${PREFIX}"]`)

// Nicht zuoberst: Alle Experiment-Skripte teilen sich dort ihre Namen
const timers = () => ChromeUtils.importESModule('resource://gre/modules/Timer.sys.mjs')
const mailServices = () =>
  ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs').MailServices

/**
 * Die markierten Mails, in einer eigenen Lasche die Mail darin. Zugeklappte Threads gibt Thunderbird
 * ganz mit; leer, wenn die Lasche keine Mails zeigt oder die Mail in keinem Ordner liegt.
 */
const selectedMailsOf = (win) => {
  const tabmail = win.document.getElementById('tabmail')
  // Beim Öffnen des Fensters gibt es noch keine Lasche
  if (!tabmail.currentTabInfo) return []
  const list = tabmail.currentAbout3Pane
  const mails = list
    ? (list.gDBView?.getSelectedMsgHdrs() ?? [])
    : [tabmail.currentAboutMessage?.gMessage]
  return [...mails].filter((mail) => mail?.folder)
}

/** Endet das Hintergrundskript vor der Antwort, käme keine mehr. */
function answerInTime(answer) {
  const { clearTimeout, setTimeout } = timers()
  let timer
  const timeout = new Promise((_, reject) => {
    const giveUp = () => reject(new Error('Das Hintergrundskript antwortet nicht'))
    timer = setTimeout(giveUp, ANSWER_TIMEOUT_MS)
  })
  return Promise.race([answer, timeout]).finally(() => clearTimeout(timer))
}

const mailKeyOf = ({ folder, messageKey }) => `${folder.URI}#${messageKey}`

/**
 * Steht für genau diese Mails, gleich in welcher Reihenfolge; kurz genug, um herumzureisen.
 * Linus-Kalender rechnet für sein Befehlsmenü gleich; die Regel steht in `linus-common/README.md`.
 */
function fingerprintOf(mails) {
  const text = mails
    .map((mail) => `${mailKeyOf(mail)} ${mail.messageId}`)
    .sort()
    .join('\n')
  const { TextEncoder } = systemGlobal()
  const bytes = new TextEncoder().encode(text)
  const hash = Cc['@mozilla.org/security/hash;1'].createInstance(Ci.nsICryptoHash)
  hash.init(Ci.nsICryptoHash.SHA256)
  hash.update(bytes, bytes.length)
  return hash.finish(true)
}

const groupByFolder = (mails) => Map.groupBy(mails, ({ folder }) => folder)

/** Ob die Mail nachweislich noch am alten Ort liegt */
function isInPlace({ folder, messageKey }) {
  try {
    return folder.msgDatabase.containsKey(messageKey)
  } catch {
    return false
  }
}

function markRead(mails, isRead) {
  for (const [folder, own] of groupByFolder(mails)) folder.markMessagesRead(own, isRead)
}

/** Nimmt das Lesezeichen zurück, wo die Mail noch oder wieder am alten Ort liegt. */
function restoreUnread(mails) {
  try {
    markRead(mails.filter(isInPlace), false)
  } catch (error) {
    report('Mails bleiben als gelesen markiert', error)
  }
}

/** Mails eines einzigen Ordners */
function moveMails(folder, mails, target, msgWindow) {
  return new Promise((resolve, reject) => {
    const listener = {
      QueryInterface: ChromeUtils.generateQI(['nsIMsgCopyServiceListener']),
      onStartCopy() {},
      onProgress() {},
      setMessageKey() {},
      getMessageId: () => null,
      onStopCopy(status) {
        if (status === Cr.NS_OK) resolve()
        else reject(new Error(`Verschieben endete mit Fehler ${status}`))
      },
    }
    // Der zweitletzte Wert ist je nach Thunderbird das Fenster oder «Handlung des Users»; ein
    // Fenster gilt auch als Letzteres. Der letzte macht das Verschieben rückgängig zu machen.
    mailServices().copy.copyMessages(folder, mails, target, true, listener, msgWindow ?? true, true)
  })
}

/**
 * «Rückgängig» nimmt in einem Schritt zurück, was `work` verschiebt. Der Schritt endet spätestens
 * mit `gaveUp`: Solange er offen ist, geht «Rückgängig» in ganz Thunderbird nicht.
 */
async function asOneUndoStep(work, gaveUp) {
  const { transactionManager } = mailServices().txns
  transactionManager.beginBatch(null)
  const working = work()
  try {
    await Promise.race([working, gaveUp])
  } finally {
    transactionManager.endBatch(false)
  }
  await working
}

/**
 * Erst gelesen, dann verschieben: Am neuen Ort hat eine Mail nicht bei jedem Konto gleich ihre neue
 * Kennung, und «Rückgängig» holt sie so zurück, wie sie beim Verschieben war. Misslingt etwas,
 * ist das Lesezeichen leicht zurückzunehmen. Ergibt `null`, wenn alles klappte. Nach
 * `hasStarted` ist offen, wo die Mails liegen: Der Server kann vor dem Fehler verschoben haben.
 */
async function markAndMove(mails, target, msgWindow, gaveUp) {
  const unread = mails.filter(({ isRead }) => !isRead)
  const sources = [...groupByFolder(mails)].filter(([folder]) => folder !== target)
  let hasStarted = false
  // Ordner um Ordner: Gleichzeitig wäre bei einem Fehler offen, was die anderen noch tun
  const moveAll = async () => {
    for (const [folder, own] of sources) {
      hasStarted = true
      await moveMails(folder, own, target, msgWindow)
    }
  }
  try {
    if (typeof mailServices().copy.copyMessages !== 'function') {
      throw new Error('Thunderbird fehlt die Schnittstelle zum Verschieben')
    }
    markRead(unread, true)
    // Der gemeinsame Schritt nähme auch auf, was der User daneben tut; darum nur, wo nötig
    if (sources.length > 1) await asOneUndoStep(moveAll, gaveUp)
    else await moveAll()
    return null
  } catch (error) {
    restoreUnread(unread)
    return { error, hasStarted }
  }
}

/**
 * Im selben IMAP-Konto meldet Thunderbird das Verschieben als erledigt, bevor der Server davon weiss.
 * Lehnt dieser ab, legt Thunderbird die Mails mit ihrer alten Kennung zurück in den Ordner und lädt
 * ihn neu. Dann gelten sie wieder als ungelesen, wenn sie es waren, und `onReturned` läuft, einmal je
 * Ordner. `moved` gehört gleich nach das Verschieben, `stop` beendet die Beobachtung.
 */
function watchForReturn(mails, onReturned) {
  const { mailSession, txns } = mailServices()
  const { transactionManager } = txns
  const wasRead = new Map(
    mails
      .filter(({ folder }) => folder.server.type === 'imap')
      .map((mail) => [mailKeyOf(mail), mail.isRead]),
  )
  let returned = []
  let undoItems = 0
  const stop = () => {
    wasRead.clear()
    returned = []
    mailSession.RemoveFolderListener(listener)
  }
  // Auch «Rückgängig» legt die Mails so zurück, bei langsamem Server aber erst, wenn der nächste
  // Vorgang «Wiederherstellen» schon geleert hat. Darum zählt jedes Ereignis: Eines kommt immer
  // vorher. Nimmt der User nur einen späteren Schritt zurück, liegt der eigene noch auf dem Stapel.
  const stopIfUndone = () => {
    const { numberOfRedoItems, numberOfUndoItems } = transactionManager
    if (numberOfRedoItems > 0 && numberOfUndoItems < undoItems) stop()
  }
  const settle = (folder) => {
    const own = returned.filter((mail) => mail.folder.URI === folder.URI)
    if (!own.length) return
    returned = returned.filter((mail) => !own.includes(mail))
    const unread = own.filter((mail) => !wasRead.get(mailKeyOf(mail)))
    for (const mail of own) wasRead.delete(mailKeyOf(mail))
    restoreUnread(unread)
    onReturned()
  }
  const listener = {
    QueryInterface: ChromeUtils.generateQI(['nsIFolderListener']),
    onMessageAdded(_folder, mail) {
      stopIfUndone()
      if (wasRead.has(mailKeyOf(mail))) returned.push(mail)
    },
    onFolderEvent(folder, event) {
      stopIfUndone()
      if (event === 'FolderLoaded') settle(folder)
    },
  }
  const { added, event } = Ci.nsIFolderListener
  if (wasRead.size) mailSession.AddFolderListener(listener, added | event)
  return {
    moved() {
      undoItems = transactionManager.numberOfUndoItems
    },
    stop,
  }
}

/** Bis das Hintergrundskript den Stand aus dem Speicher setzt, gilt der gemerkte. */
const readPref = () => {
  try {
    const actions = JSON.parse(Services.prefs.getStringPref(PREF, '[]'))
    if (!actions.every((action) => action.id && action.name && action.color)) {
      throw new Error(`${PREF} ist unvollständig`)
    }
    return actions
  } catch (error) {
    report('Gemerkte Quick Actions sind nicht lesbar', error)
    return undefined
  }
}

/** Es holt den richtigen Stand aus dem Speicher, schläft nach einem Neustart aber oft weiter. */
function wakeBackground(extension) {
  const { ExtensionParent } = ChromeUtils.importESModule(
    'resource://gre/modules/ExtensionParent.sys.mjs',
  )
  ExtensionParent.browserStartupPromise
    .then(() => extension.wakeupBackground?.())
    .catch((error) => report('Quick Actions konnten nicht neu gelesen werden', error))
}

/**
 * «Entfernen» schaltet das Add-in zuerst nur aus und bietet «Rückgängig» an. Endgültig wird es erst,
 * wenn hier längst nichts mehr läuft: Dieser Zuhörer wartet darum vom Ausschalten an, bis das Add-in
 * entfernt ist oder wieder läuft.
 */
function forgetAfterRemoval(addonId) {
  const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs')
  const stopWhenRunning = ({ id, isActive }) => {
    if (id === addonId && isActive) AddonManager.removeAddonListener(listener)
  }
  const listener = {
    onEnabled: stopWhenRunning,
    onInstalled: stopWhenRunning,
    onOperationCancelled: stopWhenRunning,
    onUninstalled({ id }) {
      if (id !== addonId) return
      AddonManager.removeAddonListener(listener)
      forgetPlaces([])
      Services.prefs.clearUserPref(PREF)
    },
  }
  AddonManager.addAddonListener(listener)
}

this.mailActions = class extends ExtensionCommon.ExtensionAPIPersistent {
  actions = []
  /** Hauptfenster mit Thunderbirds Liste darin; fehlt sie noch, lädt das Fenster gerade */
  windows = new Map()
  clickListeners = new Set()
  selectionListeners = new Set()
  /**
   * Antworten des Hintergrundskripts je Auswahl: Blättern im selben Ordner fragt nicht noch einmal
   * und lässt es schlafen. Gelten, bis sich Ordner oder Quick Actions ändern.
   */
  answers = new Map()
  /** Wo gelöschte Knöpfe standen, für «Rückgängig» in den Einstellungen */
  formerPlaces = new Map()
  labelRevision = 0
  /** Mails laufender Vorgänge aller Fenster: Ein zweiter Vorgang könnte sie verdoppeln */
  movingMails = new Set()
  /**
   * Meldet Thunderbird das Ende nie, ist danach wenigstens das Fenster wieder frei. Lang, weil viele
   * grosse Mails auf einem langsamen Server so lange brauchen dürfen.
   */
  giveUpAfterMs = 5 * 60_000
  /** Beendet je eine Beobachtung, ob der Server Mails nachträglich ablehnt */
  watches = new Set()

  // Thunderbird merkt sich den Zuhörer: Ein Klick weckt auch ein schlafendes Hintergrundskript
  PERSISTENT_EVENTS = {
    onClicked: ({ fire }) => this.listen(this.clickListeners, fire),
    onSelectionChanged: ({ fire }) => this.listen(this.selectionListeners, fire),
  }

  listen(listeners, fire) {
    const listener = (...args) => fire.async(...args)
    listeners.add(listener)
    return {
      unregister: () => listeners.delete(listener),
      convert(newFire) {
        fire = newFire
      },
    }
  }

  /** Mit dem Add-in (`events` im Manifest), noch vor dem Hintergrundskript */
  onStartup() {
    if (this.isRunning) return
    this.isRunning = true
    try {
      Services.obs.addObserver(this.windowOpened, 'domwindowopened')
      this.isObserving = true
      const remembered = readPref()
      if (!remembered) wakeBackground(this.extension)
      this.show(remembered ?? [])
      // Alle Fenster: Beim Start ist das Hauptfenster oft noch leer und ohne «windowtype»
      for (const win of Services.ww.getWindowEnumerator()) {
        if (win.document.readyState === 'complete') this.addWindow(win)
        this.windowOpened.observe(win)
      }
      const { added, event, removed } = Ci.nsIFolderListener
      mailServices().mailSession.AddFolderListener(this.folderListener, added | event | removed)
    } catch (error) {
      report('Quick Actions fehlen in der Symbolleiste', error)
    }
  }

  /** Ob es einen Zielordner gibt, ändert sich nur hier. */
  folderListener = {
    QueryInterface: ChromeUtils.generateQI(['nsIFolderListener']),
    onFolderAdded: () => this.forgetAnswers(),
    onFolderRemoved: () => this.forgetAnswers(),
    onMessageAdded() {},
    onMessageRemoved() {},
    onFolderEvent: (_folder, event) => {
      if (event === 'RenameCompleted') this.forgetAnswers()
    },
  }

  windowOpened = {
    observe: (win) => {
      win.addEventListener('load', () => this.addWindow(win))
    },
  }

  /**
   * Auch vor Update und Aus- und Einschalten: Die gespeicherte Belegung bleibt darum stehen,
   * Thunderbird übergeht darin, was gerade nicht zu haben ist.
   */
  onShutdown(isAppShutdown) {
    if (!this.isRunning) return
    this.isRunning = false
    if (this.isObserving) Services.obs.removeObserver(this.windowOpened, 'domwindowopened')
    for (const stopWatching of this.watches) stopWatching()
    mailServices().mailSession.RemoveFolderListener(this.folderListener)
    if (isAppShutdown) return
    forgetAfterRemoval(this.extension.id)
    replaceDefinitions(systemItems(), [])
    redrawToolbars()
    for (const [win, entry] of this.windows) if (entry.items) this.clearWindow(win, entry)
    this.windows.clear()
    this.useSheet(undefined)
    systemGlobal().L10nRegistry.getInstance().removeSources([LABELS])
  }

  async addWindow(win) {
    if (!this.isRunning || win.location.href !== MAIN_WINDOW || this.windows.has(win)) return
    const entry = {}
    this.windows.set(win, entry)
    win.addEventListener('unload', () => this.windows.delete(win), { once: true })
    try {
      const items = await loadWindowItems(win)
      // Inzwischen kann das Fenster zu oder das Add-in ausgeschaltet sein
      if (!this.isRunning || !this.windows.has(win)) return
      entry.items = items
      this.updateWindow(win, entry)
      const toolbar = win.document.getElementById('unifiedToolbarContent')
      toolbar.addEventListener('click', this.onClick)
      toolbar.addEventListener('buttondisabled', onButtonDisabled, true)
      // War die Leiste schneller, stehen dort leere Knöpfe, die Thunderbird sonst weiterverwendet
      for (const item of ownItemsIn(win)) if (!item.details) item.remove()
      redrawToolbars()
      for (const type of SELECTION_EVENTS) win.addEventListener(type, this.onSelection, true)
      this.scheduleRefresh(win)
    } catch (error) {
      report('Quick Actions fehlen in der Symbolleiste eines Hauptfensters', error)
    }
  }

  onSelection = ({ currentTarget }) => this.scheduleRefresh(currentTarget)

  /** Führt die Knöpfe des Fensters kurz danach nach, einmal für alles, was bis dahin geschieht. */
  scheduleRefresh(win) {
    const entry = this.windows.get(win)
    if (!entry || entry.refreshTimer) return
    entry.refreshTimer = win.setTimeout(() => {
      entry.refreshTimer = null
      this.refresh(win)
    }, REFRESH_AFTER_MS)
  }

  scheduleRefreshAll() {
    for (const win of this.windows.keys()) this.scheduleRefresh(win)
  }

  forgetAnswers() {
    this.answers.clear()
    for (const entry of this.windows.values()) entry.question = null
    this.scheduleRefreshAll()
  }

  /** Bis die Antwort da ist, bleiben die Knöpfe, wie sie sind; der Klick prüft ohnehin selbst. */
  async refresh(win) {
    const entry = this.windows.get(win)
    if (!entry?.items || !this.actions.length || !this.selectionListeners.size) return
    let question
    try {
      const selection = this.selectionOf(entry, selectedMailsOf(win))
      const key = JSON.stringify(selection)
      if (key === entry.question?.key) return
      question = { key }
      entry.question = question
      const refusals = await this.refusalsFor(key, selection)
      // Inzwischen kann anderes markiert, das Fenster zu oder das Add-in ausgeschaltet sein
      if (entry.question !== question || !this.isShown(win)) return
      entry.refusals = refusals
    } catch (error) {
      report('Knöpfe der Quick Actions konnten nicht nachgeführt werden', error)
      if (entry.question !== question || !this.isShown(win)) return
      // Lieber frei als für immer grau; die nächste Auswahl fragt neu
      entry.question = null
      entry.refusals = {}
    }
    this.renderAll(win, entry)
  }

  isShown(win) {
    return this.isRunning && this.windows.has(win)
  }

  /** Was das Hintergrundskript wissen muss; Mails desselben Ordners ergeben dieselbe Auswahl. */
  selectionOf(entry, mails) {
    const isMoving =
      Boolean(entry.currentRun) ||
      (this.movingMails.size > 0 && mails.some((mail) => this.movingMails.has(mailKeyOf(mail))))
    return { isMoving, sources: isMoving ? [] : this.sourcesOf(mails) }
  }

  sourcesOf(mails) {
    const { folderManager } = this.extension
    return [...groupByFolder(mails).keys()].map((folder) => {
      const { accountId, path } = folderManager.convert(folder)
      return { accountId, folderPath: path, isRemovable: folder.canDeleteMessages }
    })
  }

  refusalsFor(key, selection) {
    const known = this.answers.get(key)
    if (known) return known
    const answer = answerInTime(this.askBackground(this.selectionListeners, selection))
    this.answers.set(key, answer)
    answer.catch(() => {
      if (this.answers.get(key) === answer) this.answers.delete(key)
    })
    return answer
  }

  onClick = ({ target, detail }) => {
    const button = target.closest('button')
    const item = button && ownItemAround(button)
    if (!item || button.disabled) return
    // Der zweite Klick eines Doppelklicks träfe die Mail, die Thunderbird danach markiert
    if (detail > 1) return
    const win = item.ownerDocument.defaultView
    const entry = this.windows.get(win)
    if (entry.currentRun) return
    this.start(win, entry, item.getAttribute('item-id').slice(PREFIX.length))
  }

  mainWindowOf(windowId) {
    const { windowManager } = this.extension
    return [...this.windows.keys()].find((win) => windowManager.getWrapper(win)?.id === windowId)
  }

  /** Was das Befehlsmenü wissen muss; die Nummer eines anderen Fensters ergibt `null`. */
  async menuState(windowId) {
    // Ohne Nummer kommt das Menü nicht aus einem Hauptfenster; dann muss klar sein, welches gilt
    if (windowId === null && this.windows.size > 1) {
      return { windowId: null, selection: '', refusals: {} }
    }
    const win = windowId === null ? [...this.windows.keys()][0] : this.mainWindowOf(windowId)
    if (!win) return null
    // Beides vor dem ersten «await»: Fingerabdruck und Gründe gelten für dieselben Mails
    const mails = selectedMailsOf(win)
    const question = this.selectionOf(this.windows.get(win), mails)
    const selection = fingerprintOf(mails)
    const refusals = { ...(await this.refusalsFor(JSON.stringify(question), question)) }
    return { windowId: this.extension.windowManager.getWrapper(win).id, selection, refusals }
  }

  /**
   * Für das Befehlsmenü derselbe Weg wie beim Klick, aber nur für die Mails, für die `selection`
   * steht. Ergibt `null`, sobald das Verschieben beginnt, sonst den Text, warum es nicht geht.
   */
  runFromMenu(id, windowId, selection) {
    const action = this.actions.find((candidate) => candidate.id === id)
    if (!action) return this.text('mailActionGone')
    const win = this.mainWindowOf(windowId)
    if (!win) return this.text('mailActionWindowGone', action.name)
    const entry = this.windows.get(win)
    if (entry.currentRun) return this.text('mailActionStillMoving', action.name)
    return new Promise((answer) => this.start(win, entry, id, { selection, answer }))
  }

  /** `menu` nur aus dem Befehlsmenü: `selection` und `answer` für die Antwort dorthin */
  start(win, entry, id, menu) {
    // Vor der Sperre: Was hier fehlt, gäbe das Fenster nicht mehr frei
    const action = this.actions.find((candidate) => candidate.id === id)
    if (!action) {
      menu?.answer(this.text('mailActionGone'))
      return
    }
    const { name } = action
    const currentRun = {}
    entry.currentRun = currentRun
    // Nach dem Aufgeben kann schon der nächste Vorgang laufen; dessen Sperre bleibt
    const release = () => {
      if (entry.currentRun !== currentRun) return
      entry.currentRun = null
      this.scheduleRefresh(win)
    }
    this.scheduleRefresh(win)
    this.run(win, id, name, release, menu)
      .catch((error) => {
        report('Quick Action ist fehlgeschlagen', error)
        // Begann das Verschieben, ist die Antwort längst gegeben, und diese hier zählt nicht
        menu?.answer(this.text('mailActionNothingMoved', name))
      })
      .finally(release)
  }

  /** Läuft ab der Antwort des Hintergrundskripts ohne dieses: Thunderbird beendet es mittendrin. */
  async run(win, id, name, release, menu) {
    const { clearTimeout, setTimeout } = timers()
    let notice = Promise.resolve()
    // Eine nach der andern, sonst stünden zwei Meldungen da
    const sayNext = (text) => {
      notice = notice
        .then(() => this.say(win, text))
        .catch((error) => report('Meldung einer Quick Action fehlt', error))
      return notice
    }
    let isSlow = false
    const slowTimer = setTimeout(() => {
      isSlow = true
      sayNext(this.text('mailActionMoving', name))
    }, SLOW_MS)
    let stuckTimer
    const gaveUp = new Promise((resolve) => {
      stuckTimer = setTimeout(() => {
        release()
        sayNext(this.text('mailActionStuck', name))
        resolve()
      }, this.giveUpAfterMs)
    })
    let hasBegun = false
    const begin = () => {
      hasBegun = true
      menu?.answer(null)
    }
    const result = await this.moveSelection(win, id, name, { gaveUp, begin, menu })
    clearTimeout(slowTimer)
    clearTimeout(stuckTimer)
    // Solange nichts verschoben wird, wartet das Menü und zeigt die Absage selbst
    if (menu && !hasBegun) {
      menu.answer(result)
      // Die Meldung zu einer früheren Quick Action bleibt stehen
      if (isSlow) await sayNext(null)
    } else await sayNext(result)
  }

  /** Verschiebt, was jetzt markiert ist. Ergibt den Text für den User; `null`, wenn alles klappte. */
  async moveSelection(win, id, name, { gaveUp, begin, menu }) {
    let mails
    try {
      // Vor dem ersten «await»: Danach kann schon etwas anderes markiert sein
      mails = selectedMailsOf(win)
      if (menu && fingerprintOf(mails) !== menu.selection) {
        return this.text('mailActionOtherMails', name)
      }
    } catch (error) {
      report('Quick Action ist fehlgeschlagen', error)
      return this.text('mailActionNothingMoved', name)
    }
    const keys = mails.map(mailKeyOf)
    if (keys.some((key) => this.movingMails.has(key)))
      return this.text('mailActionStillMoving', name)
    for (const key of keys) this.movingMails.add(key)
    this.scheduleRefreshAll()
    try {
      return await this.moveMarked(win, id, name, mails, { gaveUp, begin })
    } finally {
      for (const key of keys) this.movingMails.delete(key)
      this.scheduleRefreshAll()
    }
  }

  async moveMarked(win, id, name, mails, { gaveUp, begin }) {
    let target
    try {
      const answer = await this.ask(id, this.extension.windowManager.getWrapper(win).id, mails)
      if (answer.refusal) return answer.refusal
      target = this.folderOf(answer.target)
      if (!mails.every(isInPlace)) throw new Error('Eine Mail liegt nicht mehr am alten Ort')
    } catch (error) {
      report('Quick Action ist fehlgeschlagen', error)
      return this.text('mailActionNothingMoved', name)
    }
    begin()
    let watch
    try {
      watch = this.watchServer(win, name, mails)
    } catch (error) {
      report('Eine späte Ablehnung des Servers bliebe unbemerkt', error)
    }
    const failure = await markAndMove(mails, target, win.msgWindow, gaveUp)
    if (!failure) {
      watch?.moved()
      return null
    }
    watch?.stop()
    report('Quick Action ist fehlgeschlagen', failure.error)
    return this.text(failure.hasStarted ? 'mailActionMoveUnclear' : 'mailActionNothingMoved', name)
  }

  /** Sagt es, wenn der Server das Verschieben erst ablehnt, nachdem der Klick erledigt ist. */
  watchServer(win, name, mails) {
    const { clearTimeout, setTimeout } = timers()
    const watch = watchForReturn(mails, () => {
      report('Quick Action ist fehlgeschlagen', new Error('Der Server lehnt das Verschieben ab'))
      this.say(win, this.text('mailActionMoveUnclear', name), LATE_NOTICE).catch((error) =>
        report('Meldung einer Quick Action fehlt', error),
      )
    })
    const stop = () => {
      clearTimeout(timer)
      this.watches.delete(stop)
      watch.stop()
    }
    const timer = setTimeout(stop, this.giveUpAfterMs)
    this.watches.add(stop)
    return { moved: watch.moved, stop }
  }

  /** Ob und wohin die Mails gehen, entscheidet das Hintergrundskript; es wacht dafür auf. */
  ask(id, windowId, mails) {
    return answerInTime(
      this.askBackground(this.clickListeners, id, windowId, this.sourcesOf(mails)),
    )
  }

  /**
   * Zuerst wecken, dann fragen: Umbenannte Ordner meldet Thunderbird erst, wenn das Skript läuft.
   * Eine Frage, die schon beim Aufwachen wartet, käme vorher an und träfe auf veraltete Zielordner.
   */
  async askBackground(listeners, ...question) {
    await this.extension.wakeupBackground?.()
    const [listener] = listeners
    if (!listener) throw new Error('Das Hintergrundskript hört nicht zu')
    return listener(...question)
  }

  folderOf({ accountId, folderPath }) {
    try {
      return this.extension.folderManager.get(accountId, folderPath)
    } catch {
      // Thunderbirds eigener Fehler nennt den Ordner, und der gehört nicht in die Konsole
      throw new Error('Den Zielordner gibt es nicht mehr')
    }
  }

  text(key, ...substitutions) {
    return this.extension.localizeMessage(key, substitutions)
  }

  /** Meldung unten im Hauptfenster an Stelle der vorigen; `null` nimmt sie nur weg. */
  async say(win, text, value = NOTICE) {
    // Inzwischen kann das Fenster zu oder das Add-in ausgeschaltet sein
    if (!this.isShown(win)) return
    removeNotice(win, value)
    if (text === null) return
    const notices = noticesOf(win)
    await notices.appendNotification(value, {
      label: text,
      priority: notices.PRIORITY_WARNING_MEDIUM,
    })
  }

  /** Stellt Angebot, Beschriftung und Farbe um, in allen Hauptfenstern. */
  show(actions) {
    this.actions = actions
    this.labelRevision += 1
    this.labelFile = `${LABELS}-${this.labelRevision}.ftl`
    registerLabels(this.labelFile, labelsOf(actions))
    this.useSheet(sheetOf(actions))
    replaceDefinitions(systemItems(), actions)
    for (const [win, entry] of this.windows) if (entry.items) this.updateWindow(win, entry)
    redrawToolbars()
    this.forgetAnswers()
  }

  useSheet(sheet) {
    const sheets = sheetService()
    const previous = this.sheet
    if (sheet && previous?.equals(sheet)) return
    if (sheet) sheets.loadAndRegisterSheet(sheet, sheets.USER_SHEET)
    if (previous) sheets.unregisterSheet(previous, sheets.USER_SHEET)
    this.sheet = sheet
  }

  updateWindow(win, entry) {
    const { document } = win
    replaceDefinitions(entry.items, this.actions, (action) =>
      win.structuredClone(definitionOf(action)),
    )
    const wanted = new Set(this.actions.map(templateIdOf))
    for (const template of ownTemplatesIn(win)) if (!wanted.has(template.id)) template.remove()
    this.renderAll(win, entry)
    if (entry.labels) document.l10n.removeResourceIds([entry.labels])
    // Ohne «optional» fiele das ganze Hauptfenster auf Englisch zurück, sobald Thunderbird in einem
    // Sprachpaket läuft: Fluent verwirft eine Sprache, der eine verlangte Datei fehlt
    entry.labels = { path: this.labelFile, optional: true }
    document.l10n.addResourceIds([entry.labels])
  }

  renderAll(win, { refusals = {} }) {
    for (const action of this.actions) this.render(win.document, action, refusals[action.id]?.text)
  }

  clearWindow(win, entry) {
    const { document } = win
    for (const type of SELECTION_EVENTS) win.removeEventListener(type, this.onSelection, true)
    win.clearTimeout(entry.refreshTimer)
    replaceDefinitions(entry.items, [])
    const toolbar = document.getElementById('unifiedToolbarContent')
    toolbar.removeEventListener('click', this.onClick)
    toolbar.removeEventListener('buttondisabled', onButtonDisabled, true)
    for (const node of [...ownTemplatesIn(win), ...ownItemsIn(win)]) node.remove()
    document.l10n.removeResourceIds([entry.labels])
    for (const value of [NOTICE, LATE_NOTICE]) removeNotice(win, value)
  }

  /** Vorlage und schon gezeichnete Knöpfe: Thunderbird verwendet diese weiter */
  render(document, action, reason) {
    const template = document.getElementById(templateIdOf(action)) ?? addTemplate(document, action)
    const drawn = document.querySelectorAll(
      `#unifiedToolbarContent li[item-id="${itemIdOf(action)}"] button`,
    )
    for (const button of [template.content.firstElementChild, ...drawn]) {
      button.setAttribute('label', action.name)
      button.setAttribute('title', reason ?? action.name)
      showTitleOnItem(button)
      button.toggleAttribute('disabled', Boolean(reason))
    }
  }

  getAPI(context) {
    const module = 'mailActions'
    const eventApi = (event) =>
      new ExtensionCommon.EventManager({ context, module, event, extensionApi: this }).api()
    return {
      mailActions: {
        setButtons: async (buttons) => {
          // Das Hintergrundskript meldet sich bei jedem Aufwachen, meist ohne Neues
          const text = JSON.stringify(buttons)
          if (Services.prefs.getStringPref(PREF, '[]') !== text) {
            Services.prefs.setStringPref(PREF, text)
          }
          if (JSON.stringify(this.actions) !== text) this.show(buttons)
          restorePlaces(buttons, this.formerPlaces)
          forgetPlaces(buttons, this.formerPlaces)
          // Nach der Installation hört das Hintergrundskript erst seit eben zu
          this.scheduleRefreshAll()
        },
        recheckButtons: async () => this.forgetAnswers(),
        getMenuState: (windowId) => this.menuState(windowId),
        runAction: async (id, windowId, selection) => this.runFromMenu(id, windowId, selection),
        onSelectionChanged: eventApi('onSelectionChanged'),
        onClicked: eventApi('onClicked'),
      },
    }
  }
}
