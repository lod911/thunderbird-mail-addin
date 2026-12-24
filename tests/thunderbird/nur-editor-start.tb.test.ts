// S7.9 im echten Thunderbird: «Nur Editor» gilt schon für eine Mail, mit der Thunderbird startet.
// Dafür braucht es ein fest installiertes Add-in und einen Neustart mit demselben Profil.
import path from 'node:path'
import { afterEach, beforeAll, expect, it } from 'vitest'
import { packXpi } from '../../scripts/pack-xpi'
import { MailClient } from './mail-client'
import { ADDON_DIR, ARTIFACTS_DIR, type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird | null = null
let profileDir: string

async function start(args: string[] = []): Promise<MailClient> {
  tb = await startThunderbird({ loadDevBuild: false, profileDir, args })
  const mail = new MailClient(tb.marionette)
  await mail.init()
  return mail
}

async function stop(): Promise<void> {
  await tb?.stop()
  tb = null
}

beforeAll(async () => {
  const xpi = path.join(ARTIFACTS_DIR, 'nur-editor-start.xpi')
  await packXpi(ADDON_DIR, xpi)
  tb = await startThunderbird({ loadDevBuild: false })
  profileDir = tb.profileDir
  await tb.marionette.send('Addon:Install', { path: xpi, temporary: false })
  await tb.marionette.setContext('chrome')
  const mail = new MailClient(tb.marionette)
  await mail.addDefaultAccount()
  await mail.setWorkMode('editorOnly')
  await stop()
})
afterEach(stop)

it('öffnet den Editor zu einem Mail-Link, mit dem Thunderbird startet', async () => {
  const mail = await start(['mailto:anna.beispiel@example.com?subject=Kaltstart'])

  await mail.waitForEditor()

  expect(await mail.editorWindowCount()).toBe(1)
  expect(await mail.composeWindows()).toEqual({ open: 1, visible: 0 })
  expect(await mail.editorHeader()).toMatchObject({ subject: 'Kaltstart' })
})

it('und zu «-compose», das keine Angaben zum Format mitgibt', async () => {
  const mail = await start(['-compose', "to='anna.beispiel@example.com',subject='Kaltstart'"])

  await mail.waitForEditor()

  expect(await mail.editorWindowCount()).toBe(1)
  expect(await mail.composeWindows()).toEqual({ open: 1, visible: 0 })
})

it('lässt nach einem Neustart mit «Editor und Verfassen-Fenster» alles sichtbar', async () => {
  const before = await start()
  await before.setWorkMode('sideBySide')
  await stop()

  const mail = await start(['mailto:anna.beispiel@example.com'])
  await mail.waitForCompose()
  await new Promise((resolve) => setTimeout(resolve, 1500))

  expect(await mail.composeWindows()).toEqual({ open: 1, visible: 1 })
  expect(await mail.editorWindowCount()).toBe(0)
})
