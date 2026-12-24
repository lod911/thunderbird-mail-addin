// S7.10, S8.7 im echten Thunderbird: «Neue Mail», die drei Antwortknöpfe, die Einträge unter
// «Extras» und die Originalknöpfe, die nur auf Wunsch fehlen.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient

const SIMPLE = 'einfache-mail@example.com'
const ENTRIES = ['Neue Nachricht', 'Antworten', 'Allen antworten', 'Weiterleiten']
const RESPONSES = ['Antworten', 'Allen antworten', 'Weiterleiten']
/** Thunderbirds eigene Knöpfe, siehe `originalButtons`; die der Symbolleiste fehlen ab Werk */
const ORIGINALS = ['#folderPaneWriteMessage', '#hdrSmartReplyButton', '#hdrForwardButton']
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

beforeAll(async () => {
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.addDefaultAccount()
  await mail.importMail('einfache-mail.eml', 'Testmails')
})
afterAll(async () => {
  await tb?.stop()
})
afterEach(async () => {
  await mail.closeAll()
})

// Zuerst: Danach ist immer eine Mail gewählt
it('lässt unter «Extras» ohne gewählte Mail nur «Neue Nachricht» zu', async () => {
  const entries = await mail.thunderbirdMenu()

  expect(entries.map(({ label }) => label)).toEqual(ENTRIES)
  expect(entries.filter(({ enabled }) => enabled).map(({ label }) => label)).toEqual([
    'Neue Nachricht',
  ])
})

describe('Bei «Nur Editor»', () => {
  beforeAll(() => mail.showMail(SIMPLE))

  it('öffnet «Neue Mail» den Editor, per Knopf und nach dem Schlaf per Kürzel', async () => {
    await mail.watchCompose()
    expect(await mail.clickNewButton()).toBe('Neue Mail')
    expect(await mail.waitForEditor()).toBe(1)
    expect(await mail.editorHeader()).toMatchObject({ to: [], subject: '' })
    await mail.closeAll()

    await mail.stopBackground()
    // Nicht «N»: Das ist die Zugriffstaste des Menüs «Nachricht»
    await mail.pressAltShiftInMain('m')
    expect(await mail.waitForEditor()).toBe(1)
    expect(await mail.composeWasVisible()).toBe(false)
  })

  it.each([
    ['Neue Nachricht', ''],
    ['Antworten', 'Re: Projekt Beispiel'],
    ['Allen antworten', 'Re: Projekt Beispiel'],
    ['Weiterleiten', 'Fwd: Projekt Beispiel'],
  ])('öffnet «Extras → %s» das Thunderbird-Fenster ohne Editor', async (label, subject) => {
    await mail.stopBackground()
    const entries = await mail.thunderbirdMenu(label)
    expect(entries.every(({ enabled }) => enabled)).toBe(true)
    await mail.waitForCompose()
    await pause(1500)

    expect(await mail.composeWindows()).toEqual({ open: 1, visible: 1 })
    expect(await mail.editorWindowCount()).toBe(0)
    expect((await mail.composeFields()).subject).toBe(subject)
    expect(await mail.composeShownHint()).toBeNull()

    // Das gilt nur für dieses eine Fenster
    await mail.pressCtrlInMain('r')
    expect(await mail.waitForEditor()).toBe(1)
    expect(await mail.composeWindows()).toEqual({ open: 2, visible: 1 })
  })

  it('stehen die drei Antwortknöpfe im Hauptfenster, im Tab und im eigenen Fenster', async () => {
    const buttons = { labels: RESPONSES, overflowing: [] }
    expect(await mail.responseButtons()).toEqual([buttons])
    await mail.openMailIn('tab', SIMPLE)
    await mail.openMailIn('window', SIMPLE)
    expect(await mail.responseButtons()).toEqual([buttons, buttons, buttons])

    // Antwortet auf die Mail in genau diesem Fenster, auch nach dem Schlaf des Hintergrundskripts
    await mail.stopBackground()
    await mail.respondFromHeader('Weiterleiten', 'window')
    expect(await mail.waitForEditor()).toBe(1)
    expect((await mail.composeFields()).subject).toBe('Fwd: Projekt Beispiel')
  })
})

it('lässt Thunderbirds eigene Knöpfe stehen und blendet sie nur auf Wunsch aus', async () => {
  expect(await mail.originalButtons()).toEqual(ORIGINALS)
  await mail.clickNewButton()
  await mail.waitForEditor()

  await mail.toggleHideOriginals()
  expect(await mail.originalButtons()).toEqual([])
  await mail.openMailIn('tab', SIMPLE)
  await mail.openMailIn('window', SIMPLE)
  expect(await mail.originalButtons()).toEqual([])
  expect((await mail.responseButtons())[0]?.labels).toEqual(RESPONSES)

  // In der anderen Arbeitsweise braucht man sie immer
  await mail.chooseWorkMode('Editor und Thunderbird-Fenster')
  expect(await mail.originalButtons()).toEqual(ORIGINALS)
  expect(await mail.thunderbirdMenu()).toEqual([])

  await mail.chooseWorkMode('Nur Editor')
  expect(await mail.originalButtons()).toEqual([])
  expect(await mail.thunderbirdMenu()).toHaveLength(4)
})

it('lässt nichts zurück, sobald das Add-in ausgeschaltet ist', async () => {
  await mail.setAddonEnabled(false)
  try {
    expect(await mail.originalButtons()).toEqual(ORIGINALS)
    expect((await mail.responseButtons())[0]).toEqual({ labels: [], overflowing: [] })
  } finally {
    await mail.setAddonEnabled(true)
  }
  expect(await mail.originalButtons()).toEqual([])
  expect((await mail.responseButtons())[0]?.labels).toEqual(RESPONSES)
})

it('öffnet «Neue Mail» bei «Editor und Verfassen-Fenster» beide Fenster', async () => {
  await mail.setWorkMode('sideBySide')
  await mail.clickNewButton()

  expect(await mail.waitForEditor()).toBe(1)
  expect(await mail.composeWindows()).toEqual({ open: 1, visible: 1 })
  expect(await mail.editorText('button.apply')).toBe('Übernehmen')
})
