// «Übertragen» im echten Thunderbird: Die Quick Actions gehen mit den Einstellungen hinaus und
// kommen beim Einlesen zurück, ohne dass ein gesetzter Knopf seinen Platz in der Leiste verliert.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { ACCOUNT, ACTION, LOCAL_FOLDERS, MailList, mailsOf } from './mail-list'
import { SettingsTab } from './settings-tab'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const POLL = { timeout: 20_000 }
const TARGET = { ...ACTION, folderPath: '/Ziel' }
const PROOFS = { ...ACTION, id: 'belege', name: 'Belege', color: '#cf222e', folderPath: '/Belege' }
/** Dieselbe Bezeichnung in «Lokale Ordner», das keine Adresse hat */
const LOCAL = { ...PROOFS, id: 'lokal', accountId: LOCAL_FOLDERS, folderPath: '/Lokal' }

interface TransferredFile {
  quickActions: Record<string, unknown>[]
}

describe('Quick Actions mit «Übertragen»', () => {
  let tb: RunningThunderbird
  let mail: MailClient
  let list: MailList
  let tab: SettingsTab

  beforeAll(async () => {
    tb = await startThunderbird({})
    mail = new MailClient(tb.marionette)
    await mail.init()
    list = new MailList(mail)
    await list.createFolder('Start', mailsOf('S1', 'S2'))
    await list.createFolder('Ziel')
    await list.createFolder('Anderswo')
    await list.createFolder('Belege')
    await list.createFolder('Lokal', [], LOCAL_FOLDERS)
    await list.offer([TARGET, PROOFS, LOCAL])
    await list.place(ACTION.id)
    tab = new SettingsTab(mail)
    await tab.open()
  })
  afterAll(async () => {
    await tb?.stop()
  })

  const showTab = (index: number) =>
    list.run(
      `mainWindows()[0].document.getElementById('tabmail').switchToTab(arguments[0]);
       await new Promise((r) => setTimeout(r, 500));`,
      [index],
    )
  /** Im Dialog «Symbolleiste anpassen» zu haben */
  const offered = () =>
    list.run<string[]>(`
      const { default: items } =
        ChromeUtils.importESModule('resource:///modules/CustomizableItemsDetails.mjs');
      return items.map(({ id }) => id).filter((id) => id.startsWith(PREFIX))
        .map((id) => id.slice(PREFIX.length));
    `)
  const layout = () => list.run<string[]>('return getState().mail ?? [];')
  const status = async () => (await tab.texts('[data-section="transfer"] [role="status"]'))[0]

  /** Der User klickt «Kopieren»; der Test liest die Zwischenablage. */
  async function copy(): Promise<string> {
    await tab.click('#settings-tab-transfer')
    await tab.run('content.document.notifyUserGestureActivation();')
    await tab.click('[data-section="transfer"] .choices button:nth-of-type(2)')
    await expect.poll(status, POLL).toBe('In die Zwischenablage kopiert.')
    return list.run<string>(`
      const transferable = Cc['@mozilla.org/widget/transferable;1']
        .createInstance(Ci.nsITransferable);
      transferable.init(null);
      transferable.addDataFlavor('text/plain');
      Services.clipboard.getData(transferable, Ci.nsIClipboard.kGlobalClipboard);
      const data = {};
      transferable.getTransferData('text/plain', data);
      return data.value.QueryInterface(Ci.nsISupportsString).data;
    `)
  }

  async function read(text: string): Promise<void> {
    await tab.click('#settings-tab-transfer')
    await tab.type('[data-section="transfer"] input[type="text"]', text)
    await tab.click('[data-section="transfer"] > button')
  }

  let copied = ''

  it('nimmt sie mit der Adresse des Kontos mit, «Lokale Ordner» ohne', async () => {
    copied = await copy()
    const address = await list.run<string>(
      `return MailServices.accounts.getAccount('${ACCOUNT}').defaultIdentity.email;`,
    )
    expect((JSON.parse(copied) as TransferredFile).quickActions).toEqual([
      { name: 'Archiv', color: ACTION.color, address, folderPath: '/Ziel' },
      { name: 'Belege', color: '#cf222e', address, folderPath: '/Belege' },
      { name: 'Belege', color: '#cf222e', localFolders: true, folderPath: '/Lokal' },
    ])
  })

  it('bietet eine gelöschte nach dem Einlesen wieder in «Symbolleiste anpassen» an', async () => {
    await tab.click('#settings-tab-quick-actions')
    await tab.click(`[data-remove="${PROOFS.id}"]`)
    await expect.poll(offered, POLL).toEqual([ACTION.id, LOCAL.id])

    await read(copied)

    await expect.poll(async () => (await offered()).length, POLL).toBe(3)
    expect(await status()).toBe(
      'Einstellungen übernommen, dazu 3 Quick Actions. ' +
        'Neue Knöpfe ziehst du über «Anpassen…» in die oberste Leiste.',
    )
    const saved = await list.saved()
    expect(saved).toEqual([TARGET, LOCAL, { ...PROOFS, id: expect.any(String) }])
    await showTab(0)
    await list.place(saved[2]?.id ?? '')
  })

  it('lässt den gesetzten Knopf in der Leiste, er zeigt auf den Ordner aus der Datei', async () => {
    const others = (await list.saved()).slice(1)
    await list.offer([{ ...TARGET, folderPath: '/Anderswo', color: '#000000' }, ...others])
    const before = await layout()
    expect(before).toContain(`mail-addin-action-${ACTION.id}`)
    await showTab(1)

    await read(copied)

    await expect.poll(() => list.saved(), POLL).toEqual([TARGET, ...others])
    expect(await layout()).toEqual(before)
    await showTab(0)
    await list.open('Start')
    await list.select(['S1'])
    await list.press()
    await expect.poll(() => list.contents('Ziel'), POLL).toEqual(['S1'])
    expect(await list.contents('Anderswo')).toEqual([])
  })
})
