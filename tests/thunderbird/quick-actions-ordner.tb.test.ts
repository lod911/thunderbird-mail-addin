// S10.3b im echten Thunderbird: Der Knopf einer Quick Action zeigt weiter auf seinen Zielordner,
// wenn der User Ordner umbenennt oder verschiebt, und ist grau, wenn er ihn löscht.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { MailAction } from '../../src/core/mail-actions/mail-actions'
import { MailClient } from './mail-client'
import { ACCOUNT, ACTION_ID, MailList, mailsOf } from './mail-list'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const LOCAL_FOLDERS = 'account1'
const POLL = { timeout: 20_000 }

const ACTION: MailAction = {
  id: ACTION_ID,
  name: 'Archiv',
  color: '#1a7f37',
  accountId: ACCOUNT,
  folderPath: '/fehlt',
}

const FREE = { title: 'Archiv', disabled: false }
const grey = (reason: string) => ({ title: `«Archiv» geht nicht: ${reason}`, disabled: true })
const FOLDER_MISSING = grey('Den Zielordner gibt es nicht mehr.')
const OTHER_ACCOUNT = grey('Der Zielordner liegt in einem anderen Konto.')

describe('Zielordner einer Quick Action', () => {
  let tb: RunningThunderbird
  let mail: MailClient
  let list: MailList

  beforeAll(async () => {
    tb = await startThunderbird({})
    mail = new MailClient(tb.marionette)
    await mail.init()
    list = new MailList(mail)
    await list.offer([ACTION])
    await list.place(ACTION.id)
    await list.createFolder('Start', mailsOf('S1', 'S2', 'S3', 'S4', 'S5', 'S6'))
  })
  beforeEach(async () => {
    await list.open('Start')
    await list.select([(await list.contents('Start'))[0]?.replace(' (ungelesen)', '') ?? ''])
  })
  afterAll(async () => {
    await tb?.stop()
  })

  const expectButton = (state: typeof FREE) => expect.poll(() => list.button(), POLL).toEqual(state)
  const savedPlaces = async () =>
    (await list.saved()).map(({ accountId, folderPath }) => [accountId, folderPath])
  const expectSaved = (...paths: string[]) =>
    expect.poll(savedPlaces, POLL).toEqual(paths.map((path) => [ACCOUNT, path]))
  const target = async (path: string) => {
    await list.offer([{ ...ACTION, folderPath: path }])
    await expectButton(FREE)
  }

  it('führt den Pfad nach, wenn der Zielordner umbenannt wird, auch bei schlafendem Hintergrundskript', async () => {
    await list.createFolder('Um')
    await target('/Um')
    await list.stopBackground()

    await list.renameFolder('Um', 'Übrig & «Büro» 100%')

    await expectSaved('/Übrig & «Büro» 100%')
    await expectButton(FREE)
    await list.press()
    await expect.poll(() => list.contents('Übrig & «Büro» 100%'), POLL).toEqual(['S1'])
  })

  it('führt den Pfad nach, wenn ein Ordner darüber umbenannt oder verschoben wird', async () => {
    await list.createFolder('Kunden')
    await list.createFolder('Kunden/Muster')
    await list.createFolder('Kunden/Muster/Offen')
    await list.createFolder('Kunden alt')
    await list.createFolder('Kunden alt/Offen')
    await list.createFolder('Ablage')
    await list.offer([
      { ...ACTION, folderPath: '/Kunden/Muster/Offen' },
      { ...ACTION, id: 'gleich', folderPath: '/Kunden/Muster/Offen' },
      { ...ACTION, id: 'alt', folderPath: '/Kunden alt/Offen' },
    ])

    await list.renameFolder('Kunden', 'Klienten')
    await expectSaved('/Klienten/Muster/Offen', '/Klienten/Muster/Offen', '/Kunden alt/Offen')
    await expectButton(FREE)

    await list.moveFolder('Klienten/Muster', 'Ablage')
    await expectSaved('/Ablage/Muster/Offen', '/Ablage/Muster/Offen', '/Kunden alt/Offen')
    await expectButton(FREE)
  })

  it('führt alle Quick Actions nach, wenn mehrere Ordner unmittelbar nacheinander umbenannt werden', async () => {
    const names = ['R1', 'R2', 'R3', 'R4']
    for (const name of names) await list.createFolder(name)
    await list.offer(
      names.map((name, i) => ({ ...ACTION, id: i ? name : ACTION_ID, folderPath: `/${name}` })),
    )
    await list.stopBackground()

    await list.run(
      `for (const name of arguments[0]) folderOf(name).rename(name + ' neu', mainWindows()[0].msgWindow);`,
      [names],
    )

    await expectSaved(...names.map((name) => `/${name} neu`))
    await expectButton(FREE)
  })

  // Ein schlafendes Hintergrundskript erführe vom Klick vor dem Umbenennen
  it.each(['schlafendem', 'wachem'])(
    'verschiebt in den richtigen Ordner, wenn ein anderer seinen Namen übernimmt und der User sofort klickt, bei %s Hintergrundskript',
    async (state) => {
      const own = `eigen ${state}`
      const other = `fremd ${state}`
      const renamed = `neu ${state}`
      await list.createFolder(own)
      await list.createFolder(other)
      await target(`/${own}`)
      const [first] = await list.contents('Start')
      if (state === 'schlafendem') await list.stopBackground()

      await list.run(
        `
      const [id, own, other, renamed] = arguments;
      const [win] = mainWindows();
      folderOf(own).rename(renamed, win.msgWindow);
      folderOf(other).rename(own, win.msgWindow);
      win.document.querySelector(
        '#unifiedToolbarContent li[item-id="' + PREFIX + id + '"] button').click();
      `,
        [ACTION_ID, own, other, renamed],
      )

      await expect.poll(() => list.contents('Start'), POLL).not.toContain(first)
      expect([await list.contents(renamed), await list.contents(own)]).toEqual([[first], []])
      await expectSaved(`/${renamed}`)
      await expectButton(FREE)
    },
  )

  it('ist grau, solange der Zielordner im Papierkorb liegt, und danach wieder frei', async () => {
    await list.createFolder('Weg')
    await target('/Weg')

    const trashed = await list.trashFolder('Weg')
    await expectButton(FOLDER_MISSING)
    await expectSaved('/Weg')

    await list.moveFolder(trashed, '')
    await expectButton(FREE)
    await expectSaved('/Weg')
  })

  // Thunderbird kopiert den Ordner dabei nur, der alte bleibt stehen
  it('bleibt beim Zielordner, wenn der User ihn in ein anderes Konto zieht', async () => {
    await list.createFolder('Umzug')
    await target('/Umzug')

    await list.moveFolder('Umzug', '', LOCAL_FOLDERS)
    expect(await list.contents('Umzug', LOCAL_FOLDERS)).toEqual([])

    await new Promise((done) => setTimeout(done, 1500))
    await expectSaved('/Umzug')
    await expectButton(FREE)
  })

  it('ist grau, wenn der Zielordner bei ausgeschaltetem Add-in umbenannt wurde', async () => {
    await list.createFolder('Still')
    await target('/Still')

    await mail.setAddonEnabled(false)
    await list.renameFolder('Still', 'Still neu')
    await mail.setAddonEnabled(true)

    await list.select(['S6'])
    await expectButton(FOLDER_MISSING)
    await expectSaved('/Still')
  })

  it('ist grau, wenn das ganze Konto gelöscht wird, und bleibt gespeichert', async () => {
    const account = await list.addLocalAccount('weg')
    await list.createFolder('Fort', [], account)
    await list.offer([{ ...ACTION, accountId: account, folderPath: '/Fort' }])
    await expectButton(OTHER_ACCOUNT)
    await list.stopBackground()

    await list.removeAccount(account)

    await expectButton(FOLDER_MISSING)
    expect(await savedPlaces()).toEqual([[account, '/Fort']])
  })
})
