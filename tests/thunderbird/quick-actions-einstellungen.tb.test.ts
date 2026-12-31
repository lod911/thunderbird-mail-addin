// Quick Actions in den Einstellungen im echten Thunderbird: Was der User dort anlegt, kopiert,
// löscht und zurückholt, wirkt sofort auf den Knopf in der obersten Leiste.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { ACCOUNT, LOCAL_FOLDERS, MailList } from './mail-list'
import { SettingsTab } from './settings-tab'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const POLL = { timeout: 20_000 }

describe('Quick Actions in den Einstellungen', () => {
  let tb: RunningThunderbird
  let mail: MailClient
  let list: MailList
  let tab: SettingsTab

  beforeAll(async () => {
    tb = await startThunderbird({})
    mail = new MailClient(tb.marionette)
    await mail.init()
    list = new MailList(mail)
    await list.createFolder('Kunden')
    await list.createFolder('Kunden/Übrig & «Büro»')
    tab = new SettingsTab(mail)
    await tab.open()
    await tab.click('#settings-tab-quick-actions')
  })
  afterAll(async () => {
    await tb?.stop()
  })

  const offered = () =>
    list.run<string[]>(`
      const { default: items } =
        ChromeUtils.importESModule('resource:///modules/CustomizableItemsDetails.mjs');
      return items.map(({ id }) => id).filter((id) => id.startsWith(PREFIX))
        .map((id) => id.slice(PREFIX.length));
    `)
  /** Die Belegung der Leiste im Bereich «E-Mail», wie Thunderbird sie speichert */
  const layout = () => list.run<string[]>('return getState().mail ?? [];')
  const itemOf = (id: string) => `mail-addin-action-${id}`
  /** Der Tab «Einstellungen» hat eine eigene Belegung; den Knopf setzt der User in «E-Mail» */
  const showTab = (index: number) =>
    list.run(
      `mainWindows()[0].document.getElementById('tabmail').switchToTab(arguments[0]);
       await new Promise((r) => setTimeout(r, 500));`,
      [index],
    )
  const rows = () => tab.texts(`[data-account="${ACCOUNT}"] .qa .t`)
  const row = (path: string) => `.qad [role="treeitem"][data-path=${JSON.stringify(path)}]`

  async function create(name: string, path: string): Promise<string> {
    const before = await offered()
    await tab.click(`[data-add="${ACCOUNT}"]`)
    await tab.type('.qad .qname', name)
    await tab.type('.qad .qfind', path.slice(path.lastIndexOf('/') + 1))
    await tab.click(row(path))
    await tab.click('.qad [data-act="save"]')
    await expect.poll(async () => (await offered()).length, POLL).toBe(before.length + 1)
    return (await offered()).find((id) => !before.includes(id)) ?? ''
  }

  it('zeigt je Konto eine Liste, zuerst ohne Quick Action', async () => {
    await expect
      .poll(() => tab.texts(`[data-account="${ACCOUNT}"] .none`), POLL)
      .toEqual(['Noch keine Quick Action'])
  })

  it('bietet eine angelegte sofort in «Symbolleiste anpassen» an', async () => {
    const id = await create('Büro', '/Kunden/Übrig & «Büro»')

    expect(await rows()).toEqual(['BüroKunden / Übrig & «Büro»'])
    expect(await list.saved()).toMatchObject([
      { id, name: 'Büro', accountId: ACCOUNT, folderPath: '/Kunden/Übrig & «Büro»' },
    ])
    await showTab(0)
    await list.place(id)
    await showTab(1)
    expect(await layout()).toContain(itemOf(id))
  })

  it('zeigt einen umbenannten Zielordner nach, ohne dass der User etwas tut', async () => {
    await list.renameFolder('Kunden', 'Klienten')
    await expect.poll(rows, POLL).toEqual(['BüroKlienten / Übrig & «Büro»'])
  })

  it('nimmt beim Löschen den Knopf weg und bietet ihn nach «Rückgängig» wieder an', async () => {
    const [id = ''] = await offered()
    await tab.click(`[data-remove="${id}"]`)
    await expect.poll(offered, POLL).toEqual([])
    await expect.poll(layout, POLL).not.toContain(itemOf(id))

    await tab.click('.qas [data-act="undo"]')
    await expect.poll(offered, POLL).toEqual([id])
    expect(await rows()).toEqual(['BüroKlienten / Übrig & «Büro»'])
  })

  it('setzt den Knopf nach «Rückgängig» wieder an seinen Platz', async () => {
    const [id = ''] = await offered()
    const before = await layout()
    expect(before).toContain(itemOf(id))
    await tab.click(`[data-remove="${id}"]`)
    await expect.poll(layout, POLL).not.toContain(itemOf(id))

    await tab.click('.qas [data-act="undo"]')
    await expect.poll(layout, POLL).toEqual(before)
  })

  it('kopiert in ein anderes Konto, sobald es den Zielordner dort gibt', async () => {
    const [id = ''] = await offered()
    const before = await layout()
    const [original] = await list.saved()
    const errors = () => tab.texts('.qad [role="alert"]')
    await tab.click(`[data-copy="${id}"]`)
    await expect
      .poll(errors, POLL)
      .toEqual([expect.stringMatching(/^Den Ordner «Klienten \/ Übrig & «Büro»» gibt es in /)])

    await list.createFolder('Klienten', [], LOCAL_FOLDERS)
    await list.createFolder('Klienten/Übrig & «Büro»', [], LOCAL_FOLDERS)
    // Der Baum bleibt, wie er war; darunter steht der Ordner, der jetzt gewählt ist
    await expect.poll(errors, POLL).toEqual([])
    expect(await tab.texts('.qad .qfl > .hint')).toContain('Klienten / Übrig & «Büro»')
    await tab.click('.qad [data-act="save"]')

    await expect.poll(async () => (await offered()).length, POLL).toBe(2)
    const copyId = (await offered()).find((each) => each !== id)
    expect(await list.saved()).toEqual([
      original,
      { ...original, id: copyId, accountId: LOCAL_FOLDERS },
    ])
    expect(await tab.texts(`[data-account="${LOCAL_FOLDERS}"] .qa .t`)).toEqual([
      'BüroKlienten / Übrig & «Büro»',
    ])
    expect(await rows()).toEqual(['BüroKlienten / Übrig & «Büro»'])
    // Der Knopf der Kopie kommt von Hand in die Leiste
    expect(await layout()).toEqual(before)
  })
})
