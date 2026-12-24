import { render } from 'preact'
import { parseEditorLaunchParams } from '../platform/editor-launch'
import {
  answerSendCheck,
  keepSendCheckAwake,
  requestFindings,
} from '../platform/send-check-channel'
import { closeCurrentWindow } from '../platform/windows'
import { SendCheckView } from './SendCheckView'
import '../editor/editor.css'

async function start(root: HTMLElement): Promise<void> {
  const params = parseEditorLaunchParams(location.search)
  if (!params) return
  const { composeTabId } = params
  keepSendCheckAwake()
  const onAnswer = async (send: boolean) => {
    await answerSendCheck(composeTabId, send)
    await closeCurrentWindow()
  }
  render(<SendCheckView findings={await requestFindings(composeTabId)} onAnswer={onAnswer} />, root)
}

const root = document.getElementById('app')
if (root) start(root).catch((error) => console.error('[Mail-Editor] Senden-Prüfung', error))
