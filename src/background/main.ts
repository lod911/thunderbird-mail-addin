import { parseMailActions } from '../core/mail-actions/mail-actions'
import { parseSettings } from '../core/settings/settings'
import { EDITOR_MENU } from '../editor/context-menu'
import { hostAbout } from '../platform/about'
import { hostCalendarBridge } from '../platform/calendar-bridge'
import {
  type BeforeSendDecision,
  type BeforeSendMail,
  composeSettled,
  loadComposeBody,
  onBeforeSend,
  onComposeActionClicked,
  onComposeOpened,
} from '../platform/compose'
import {
  adoptCompose,
  closeHiddenCompose,
  isComposeHidden,
  isEditorSending,
  openVisible,
  showHiddenCompose,
} from '../platform/compose-visibility'
import { loadTrashPaths, onAccountDeleted, onFolderChanged } from '../platform/folder-events'
import { getMessage } from '../platform/i18n'
import {
  onMailActionClicked,
  onMailSelectionChanged,
  recheckMailActionButtons,
  setMailActionButtons,
} from '../platform/mail-action-buttons'
import { quickActionCommandsAccess } from '../platform/mail-action-menu'
import { refusalText } from '../platform/mail-action-messages'
import { findTargetFolder } from '../platform/mail-action-target'
import { createMenus, onOpenEditorMenu } from '../platform/menus'
import { quickActionsAccess } from '../platform/quick-actions'
import {
  beginNewMail,
  beginResponse,
  onNewMail,
  onRespond,
  type ResponseKind,
} from '../platform/respond'
import { getAddonVersion } from '../platform/runtime'
import { hostSendCheck } from '../platform/send-check-channel'
import {
  changeMailActions,
  loadStoredMailActions,
  loadStoredSettings,
  onStoredMailActionsChanged,
  recallComposeOf,
  recallEditorWindow,
  rememberEditorWindow,
  storeSettings,
} from '../platform/storage'
import { onThunderbirdMenu, watchThunderbirdMenus } from '../platform/thunderbird-menus'
import { focusWindow, onWindowClosed, openCheckWindow, openEditorWindow } from '../platform/windows'
import { applyWorkMode } from '../platform/work-mode'
import { decideDeliveryFormat } from './delivery-format'
import { EditorRegistry } from './editor-registry'
import { decideMailAction, mailActionRefusals } from './mail-action-decision'
import { MailActionFollower } from './mail-action-follower'
import { findingsInMail, SendQuestions } from './send-check'
import { takeOverCompose } from './take-over'

const editors = new EditorRegistry({
  openEditor: async (composeTabId, clickedAt) =>
    openEditorWindow({ composeTabId, clickedAt, isHidden: await isComposeHidden(composeTabId) }),
  focusWindow,
  recall: recallEditorWindow,
  remember: rememberEditorWindow,
})
const questions = new SendQuestions(openCheckWindow)

// Zeitstempel so früh wie möglich: Messung «Klick bis bedienbar» (Prüfpunkt 2)
function openOrFocusEditor(composeTabId: number, clickedAt = Date.now()): void {
  editors.openOrFocus(composeTabId, clickedAt).catch((error: unknown) => {
    console.error('[Mail-Editor] Editor konnte nicht geöffnet werden', error)
  })
}

async function maySend({ composeTabId, html }: BeforeSendMail): Promise<boolean> {
  if (html === null) return true
  try {
    // Der Editor hat vor dem Senden selbst schon gefragt
    if (await isEditorSending(composeTabId)) return true
    const { sendCheck } = parseSettings(await loadStoredSettings())
    const findings = findingsInMail(html, sendCheck)
    return findings.length === 0 || (await questions.ask(composeTabId, findings))
  } catch (error) {
    // Ein Fehler der Prüfung darf das Senden nie verhindern
    console.error('[Mail-Editor] Senden-Prüfung fehlgeschlagen', error)
    return true
  }
}

const isEditorOnly = async () => parseSettings(await loadStoredSettings()).workMode === 'editorOnly'

const takeOver = (composeTabId: number, clickedAt: number): Promise<boolean> =>
  takeOverCompose(composeTabId, {
    adopt: async (id) => adoptCompose(id, await isEditorOnly()),
    async loadBody(id) {
      await composeSettled(id)
      return loadComposeBody(id)
    },
    openEditor: (id) => editors.openOrFocus(id, clickedAt),
    show: showHiddenCompose,
  })

/** «Neue Mail», «Antworten» usw.: öffnet mit `begin` eine Mail und dazu den Editor. */
async function openInEditor(begin: () => Promise<number>): Promise<void> {
  const clickedAt = Date.now()
  const composeTabId = await begin()
  // Versteckte Fenster übernimmt auch `onComposeOpened`; beide zusammen öffnen nur einen Editor
  if (await takeOver(composeTabId, clickedAt)) return
  const isPlainText = async () => (await loadComposeBody(composeTabId)).isPlainText
  if ((await isEditorOnly()) && (await isPlainText())) return
  openOrFocusEditor(composeTabId, clickedAt)
}

/** Editor zu, aber nicht gesendet: Die Mail darf nicht unsichtbar liegen bleiben. */
async function closeComposeOf(editorWindowId: number): Promise<void> {
  const composeTabId = await recallComposeOf(editorWindowId)
  if (composeTabId !== null) await closeHiddenCompose(composeTabId)
}

const report = (text: string) => (error: unknown) => console.error(`[Mail-Editor] ${text}`, error)

const respondInEditor = (kind: ResponseKind, messageId: number) => {
  openInEditor(() => beginResponse(kind, messageId)).catch(
    report('Antwort konnte nicht geöffnet werden'),
  )
}
onRespond(respondInEditor)
// Was die anderen Linus-Add-ins unter «Über» in der Gruppe von Linus-Mail zeigen
hostAbout()
hostCalendarBridge({
  respond: respondInEditor,
  newMail: () => {
    openInEditor(() => beginNewMail(undefined, { isPlainText: false })).catch(
      report('Neue Mail konnte nicht geöffnet werden'),
    )
  },
  loadSettings: async () => parseSettings(await loadStoredSettings()),
  // Offene Editoren erfahren es über den Speicher, wie bei einer Änderung in einem anderen Editor
  saveSettings: (settings) => storeSettings(settings).then(() => applyWorkMode(settings)),
  quickActions: quickActionsAccess,
  quickActionCommands: quickActionCommandsAccess,
})
onNewMail((tabId) => {
  // Wer ausdrücklich den Editor wählt, will HTML, auch wenn der Absender sonst «nur Text» schreibt
  openInEditor(() => beginNewMail(tabId, { isPlainText: false })).catch(
    report('Neue Mail konnte nicht geöffnet werden'),
  )
})
onThunderbirdMenu((start, messageId, tabId) => {
  openVisible(() =>
    start === 'new' || messageId === null ? beginNewMail(tabId) : beginResponse(start, messageId),
  ).catch(report('Thunderbird-Fenster konnte nicht geöffnet werden'))
})
onComposeOpened((composeTabId) => {
  takeOver(composeTabId, Date.now()).catch(report('Mail konnte nicht im Editor geöffnet werden'))
})
onComposeActionClicked((composeTabId) => openOrFocusEditor(composeTabId))
onOpenEditorMenu((composeTabId) => openOrFocusEditor(composeTabId))
const menusReady = createMenus(getMessage('openEditorMenu'), EDITOR_MENU)
  // Nach Installation und Update weiss Thunderbird noch nichts von der Arbeitsweise
  .then(async () => applyWorkMode(parseSettings(await loadStoredSettings())))
  .catch(report('Arbeitsweise konnte nicht gesetzt werden'))
watchThunderbirdMenus(menusReady)
hostSendCheck(questions)
const refreshMailActions = () =>
  loadStoredMailActions()
    .then(setMailActionButtons)
    .catch(report('Quick Actions konnten nicht in die Symbolleiste gesetzt werden'))
const recheckMailActions = () =>
  recheckMailActionButtons().catch(
    report('Knöpfe der Quick Actions konnten nicht nachgeführt werden'),
  )
onStoredMailActionsChanged(() => {
  refreshMailActions().then(recheckMailActions)
})
refreshMailActions()
const mailActionFollower = new MailActionFollower({
  changeActions: changeMailActions,
  loadTrashPaths,
})
const mailActionOps = {
  loadActions: async () => {
    await mailActionFollower.settled()
    return parseMailActions(await loadStoredMailActions())
  },
  areTargetsCurrent: () => mailActionFollower.areTargetsCurrent(),
  findTarget: findTargetFolder,
  refusalText,
}
onFolderChanged((from, to) =>
  mailActionFollower.folderChanged(from, to).catch((error: unknown) => {
    report('Zielordner einer Quick Action konnte nicht nachgeführt werden')(error)
    return recheckMailActions()
  }),
)
onAccountDeleted(recheckMailActions)
onMailActionClicked((id, windowId, sources) => {
  console.info('[Mail-Editor] Quick Action angeklickt', id, windowId)
  return decideMailAction(id, sources, mailActionOps)
})
onMailSelectionChanged((selection) => mailActionRefusals(selection, mailActionOps))
onWindowClosed((windowId) => {
  questions.windowClosed(windowId)
  closeComposeOf(windowId).catch((error: unknown) => {
    // Nach dem Senden oder Verwerfen gibt es das Verfassen-Fenster nicht mehr
    console.info('[Mail-Editor] Kein Verfassen-Fenster mehr zu schliessen', error)
  })
})
onBeforeSend(async (mail): Promise<BeforeSendDecision> => {
  if (!(await maySend(mail))) return { cancel: true }
  const format = decideDeliveryFormat(mail.deliveryFormat)
  return format ? { deliveryFormat: format } : {}
})

console.info(`[Mail-Editor] Hintergrundskript gestartet, Version ${getAddonVersion()}`)
