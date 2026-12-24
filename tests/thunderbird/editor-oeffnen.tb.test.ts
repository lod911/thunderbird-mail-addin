// S0.5 im echten Thunderbird: Editor öffnen per Knopf, Tastenkürzel und Rechtsklick.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import messages from '../../src/_locales/de/messages.json'
import { MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient

beforeAll(async () => {
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.setWorkMode('sideBySide')
})
afterAll(async () => {
  await tb?.stop()
})
afterEach(async () => {
  await mail.closeAll()
})

describe('Editor öffnen', () => {
  it('öffnet per Knopf im Verfassen-Fenster genau ein Editor-Fenster', async () => {
    await mail.openCompose('new')

    expect(await mail.openEditor('button')).toBe(1)
    expect(await mail.openEditor('button')).toBe(1)
  })

  it('öffnet per Ctrl+Shift+E', async () => {
    await mail.openCompose('new')

    expect(await mail.openEditor('shortcut')).toBe(1)
  })

  it('bietet im Mailtext den Rechtsklick-Eintrag an und öffnet damit den Editor', async () => {
    await mail.openCompose('new')

    expect(await mail.contextMenuLabel()).toBe(messages.openEditorMenu.message)
    expect(await mail.openEditor('menu')).toBe(1)
  })

  it('setzt den Cursor in den Bearbeitungsbereich', async () => {
    await mail.openCompose('new')
    await mail.openEditor('button')

    const focused = await mail.editorPage<string | null>(
      'return content.document.activeElement && content.document.activeElement.className;',
    )
    expect(focused).toBe('editing-area')
  })
})
