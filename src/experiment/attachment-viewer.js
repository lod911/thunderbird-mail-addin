// Läuft im Innern von Thunderbird, mit vollen Rechten. Aufgaben: eine Kopie eines Anhangs aus dem
// Editor im Programm öffnen, das Windows dafür vorsieht (S7.13, S8.1), sie speichern und die
// Druckvorschau zeigen (S8.3). Beides kennt die Schnittstelle für Add-ins in diesem Fenster nicht.

/** Ordner für die Kopien; Thunderbird löscht sie beim Beenden */
const FOLDER = 'mail-editor-anhaenge'

/**
 * Programme und Skripte öffnet der Editor nicht: Ein Doppelklick soll nie etwas ausführen.
 * Windows kennt viele solche Endungen; das sind die gängigen.
 */
const EXECUTABLE =
  /\.(exe|com|bat|cmd|scr|pif|msi|msp|mst|msc|cpl|dll|jar|js|jse|vbs|vbe|wsf|wsh|ws|ps1|psm1|psd1|hta|lnk|reg|inf|scf|url|appref-ms|application|gadget|xll|sh|bash|command|run|bin|app|dmg|pkg|appimage|desktop|deb|rpm|py|pyw|pl|rb)$/i

/** Für Tests: nichts starten, nur melden, was geschähe */
const DRY_RUN_PREF = 'extensions.mail-addin.attachmentDryRun'

/** Name, den jedes Dateisystem annimmt */
function safeName(name) {
  const cleaned = String(name)
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Steuerzeichen gehören nicht in Dateinamen
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(-150)
  return cleaned || 'Anhang'
}

/** Schreibt den Inhalt in einen eigenen Unterordner, damit der Dateiname gleich bleibt. */
async function writeCopy(file, name) {
  const folder = Services.dirsvc.get('TmpD', Ci.nsIFile)
  folder.append(FOLDER)
  folder.append('a')
  folder.createUnique(Ci.nsIFile.DIRECTORY_TYPE, 0o700)
  const copy = folder.clone()
  copy.append(safeName(name))
  await IOUtils.write(copy.path, new Uint8Array(await file.arrayBuffer()))
  try {
    const launcher = Cc['@mozilla.org/uriloader/external-helper-app-service;1'].getService(
      Ci.nsPIExternalAppLauncher,
    )
    launcher.deleteTemporaryFileOnExit(copy)
    launcher.deleteTemporaryFileOnExit(folder)
  } catch (error) {
    console.warn('[Mail-Editor] Kopie wird beim Beenden nicht gelöscht', error)
  }
  return copy
}

/** Fenster des Editors, aus dem der Aufruf kommt */
const windowOf = (context) => context.xulBrowser.ownerDocument.defaultView

/** Fragt nach dem Speicherort; null, wenn der User abbricht. */
async function pickTarget(window, name) {
  const picker = Cc['@mozilla.org/filepicker;1'].createInstance(Ci.nsIFilePicker)
  picker.init(window.browsingContext, 'Anhang speichern', Ci.nsIFilePicker.modeSave)
  picker.appendFilters(Ci.nsIFilePicker.filterAll)
  picker.defaultString = safeName(name)
  const result = await new Promise((resolve) => picker.open(resolve))
  return result === Ci.nsIFilePicker.returnCancel ? null : picker.file
}

const PRINT_UTILS = 'chrome://messenger/content/printUtils.js'
const XUL = 'http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul'

/**
 * Das Fenster eines Add-ins kann von sich aus nicht drucken: Es fehlen das Skript und die Vorlage,
 * die das Verfassen-Fenster mitbringt. Beides kommt beim ersten Drucken dazu.
 */
function ensurePrinting(window) {
  const { document } = window
  if (!document.getElementById('dialogStackTemplate')) {
    const create = (tag, className, attributes = {}) => {
      const element = document.createElementNS(XUL, tag)
      element.className = className
      for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value)
      return element
    }
    const template = document.createElementNS('http://www.w3.org/1999/xhtml', 'template')
    template.id = 'dialogStackTemplate'
    const stack = create('stack', 'dialogStack tab-dialog-box', { hidden: 'hidden' })
    const overlay = create('vbox', 'dialogTemplate dialogOverlay', {
      align: 'center',
      topmost: 'true',
      hidden: 'hidden',
    })
    const box = create('hbox', 'dialogBox')
    box.append(create('browser', 'dialogFrame', { autoscroll: 'false', disablehistory: 'true' }))
    overlay.append(box)
    stack.append(overlay)
    template.content.append(stack)
    document.documentElement.append(template)
  }
  // Ohne diese Texte bliebe die Vorschau beim Laden stehen
  window.MozXULElement.insertFTLIfNeeded('toolkit/printing/printUI.ftl')
  if (!window.PrintUtils) Services.scriptloader.loadSubScript(PRINT_UTILS, window)
}

this.attachmentViewer = class extends ExtensionCommon.ExtensionAPI {
  getAPI(context) {
    return {
      attachmentViewer: {
        /** Liefert app oder, wenn die Datei ein Programm ist, blocked. */
        async open(file, name) {
          if (EXECUTABLE.test(name)) return 'blocked'
          const copy = await writeCopy(file, name)
          // Unter Windows erkennt Thunderbird so auch Endungen, die oben fehlen
          if (copy.isExecutable()) {
            await IOUtils.remove(copy.path).catch(() => undefined)
            return 'blocked'
          }
          if (Services.prefs.getBoolPref(DRY_RUN_PREF, false)) {
            Services.prefs.setStringPref(`${DRY_RUN_PREF}.last`, copy.path)
            return 'app'
          }
          copy.launch()
          return 'app'
        },

        /** Speichert eine Kopie am gewählten Ort; false, wenn der User abbricht. */
        async save(file, name) {
          if (Services.prefs.getBoolPref(DRY_RUN_PREF, false)) {
            const copy = await writeCopy(file, name)
            Services.prefs.setStringPref(`${DRY_RUN_PREF}.last`, copy.path)
            return true
          }
          const target = await pickTarget(windowOf(context), name)
          if (!target) return false
          await IOUtils.write(target.path, new Uint8Array(await file.arrayBuffer()))
          return true
        },

        /** Zeigt im Fenster des Editors die Druckvorschau für den Rahmen mit diesem Namen. */
        async print(frameName) {
          const frame = context.xulBrowser.browsingContext
            .getAllBrowsingContextsInSubtree()
            .find(({ name }) => name === frameName)
          if (!frame) throw new ExtensionUtils.ExtensionError('Nichts zum Drucken')
          const window = windowOf(context)
          ensurePrinting(window)
          window.PrintUtils.startPrintWindow(frame, { printFrameOnly: true })
        },
      },
    }
  }
}
