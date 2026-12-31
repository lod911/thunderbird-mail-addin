// S10.3 im echten Thunderbird: Der Knopf einer Quick Action ist grau, solange ein Klick nichts tun
// könnte, und nennt den Grund im Tooltip. Jeder Test hat eigene Ordner im Testkonto.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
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
const NOTHING_SELECTED = grey('Es ist keine Mail markiert.')
const OTHER_ACCOUNT = grey('Der Zielordner liegt in einem anderen Konto.')
const SEVERAL_ACCOUNTS = grey('Die markierten Mails liegen in mehreren Konten.')
const FOLDER_MISSING = grey('Den Zielordner gibt es nicht mehr.')
const ALREADY_THERE = grey('Die Mails liegen schon im Zielordner.')
const MOVING = grey('Es werden gerade Mails verschoben.')

describe('Grauer Knopf einer Quick Action', () => {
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
  })
  afterEach(async () => {
    await list.releaseMoves()
    await list.closeSecondWindow()
    await list.closeOtherTabs()
    await list.dismissNotices()
  })
  afterAll(async () => {
    await tb?.stop()
  })

  const target = (name: string) => list.offer([{ ...ACTION, folderPath: `/${name}` }])
  const expectButton = (state: typeof FREE, windowIndex = 0) =>
    expect.poll(() => list.button(windowIndex), POLL).toEqual(state)

  it('ist grau, solange keine Mail markiert ist', async () => {
    await list.createFolder('Leer', mailsOf('L1', 'L2'))
    await list.createFolder('Leer-Ziel')
    await target('Leer-Ziel')
    await list.open('Leer')
    await list.select([])
    await expectButton(NOTHING_SELECTED)

    await list.select(['L1', 'L2'])
    await expectButton(FREE)

    await list.select([])
    await expectButton(NOTHING_SELECTED)
  })

  it('zeigt den Grund, wenn die Maus auf dem grauen Knopf steht, und bleibt gesperrt', async () => {
    const button = `#unifiedToolbarContent li[item-id="mail-addin-action-${ACTION_ID}"] button`
    await list.createFolder('Maus', mailsOf('H1'))
    await list.createFolder('Maus-Ziel')
    await target('Maus-Ziel')
    await list.open('Maus')
    await list.select([])
    await expectButton(NOTHING_SELECTED)
    expect(await mail.tooltipOf(button)).toBe(NOTHING_SELECTED.title)

    // Thunderbird zeichnet ihn neu, zum Beispiel nach dem Anpassen der Leiste
    await mail.chrome(`
      document.querySelector('${button}').closest('li').remove();
      Services.obs.notifyObservers(null, 'unified-toolbar-state-change');
    `)
    await expectButton(NOTHING_SELECTED)
    expect(await mail.tooltipOf(button)).toBe(NOTHING_SELECTED.title)

    await list.select(['H1'])
    await expectButton(FREE)
    expect(await mail.tooltipOf(button)).toBe(FREE.title)

    await list.deleteFolder('Maus-Ziel')
    await expectButton(FOLDER_MISSING)
    expect(await mail.tooltipOf(button)).toBe(FOLDER_MISSING.title)
    await mail.tooltipOf(button, { click: true })
    expect(await list.notices()).toEqual([])
    expect(await list.contents('Maus')).toHaveLength(1)
  })

  it('ist grau in einer Lasche ohne Mails und wieder frei zurück in der Mailliste', async () => {
    await list.createFolder('Lasche', mailsOf('A1'))
    await list.createFolder('Lasche-Ziel')
    await target('Lasche-Ziel')
    await list.open('Lasche')
    await list.select(['A1'])
    await expectButton(FREE)

    await list.openTabWithoutMails()
    await expectButton(NOTHING_SELECTED)

    await list.closeOtherTabs()
    await expectButton(FREE)
  })

  it('folgt dem Ordner: grau im Zielordner und in einem anderen Konto', async () => {
    await list.createFolder('Ordner', mailsOf('O1'))
    await list.createFolder('Ordner-Ziel', mailsOf('O2'))
    await list.createFolder('Ordner-Fremd', mailsOf('O3'), LOCAL_FOLDERS)
    await target('Ordner-Ziel')

    await list.open('Ordner-Ziel')
    await list.select(['O2'])
    await expectButton(ALREADY_THERE)

    await list.open('Ordner-Fremd', { account: LOCAL_FOLDERS })
    await list.select(['O3'])
    await expectButton(OTHER_ACCOUNT)

    await list.open('Ordner')
    await list.select(['O1'])
    await expectButton(FREE)
  })

  it('ist in einem Ordner über mehrere Konten grau, sobald eine Mail eines anderen Kontos dabei ist', async () => {
    await list.createFolder('Gemeinsam-A', mailsOf('G1'))
    await list.createFolder('Gemeinsam-B', mailsOf('G2'), LOCAL_FOLDERS)
    await list.createFolder('Gemeinsam-Ziel')
    await list.createSearchFolder('Gemeinsam', ['Gemeinsam-A'], ['Gemeinsam-B'])
    await target('Gemeinsam-Ziel')
    await list.open('Gemeinsam')

    await list.select(['G1', 'G2'])
    await expectButton(SEVERAL_ACCOUNTS)

    await list.select(['G1'])
    await expectButton(FREE)

    await list.select(['G2'])
    await expectButton(OTHER_ACCOUNT)
  })

  it('folgt dem Zielordner: grau, bis es ihn gibt, und sobald er gelöscht ist', async () => {
    await list.createFolder('Ziel', mailsOf('Z1'))
    await target('Ziel-Neu')
    await list.open('Ziel')
    await list.select(['Z1'])
    await expectButton(FOLDER_MISSING)

    await list.createFolder('Ziel-Neu')
    await expectButton(FREE)

    await list.deleteFolder('Ziel-Neu')
    await expectButton(FOLDER_MISSING)
  })

  it('folgt der gespeicherten Quick Action, wenn sie einen anderen Zielordner bekommt', async () => {
    await list.createFolder('Anders', mailsOf('N1'))
    await list.createFolder('Anders-Ziel')
    await target('Anders-Ziel')
    await list.open('Anders')
    await list.select(['N1'])
    await expectButton(FREE)

    await target('Anders')

    await expectButton(ALREADY_THERE)
  })

  it('ist je Hauptfenster getrennt grau', async () => {
    await list.createFolder('Zwei', mailsOf('W1'))
    await list.createFolder('Zwei-Ziel', mailsOf('W2'))
    await target('Zwei-Ziel')
    await list.open('Zwei')
    await list.select(['W1'])
    await list.openSecondWindow()
    await list.open('Zwei-Ziel', { windowIndex: 1 })
    await list.select(['W2'], 1)

    await expectButton(ALREADY_THERE, 1)
    await expectButton(FREE, 0)
  })

  it('ist grau, solange im Fenster verschoben wird, im anderen nur für dieselben Mails', async () => {
    await list.createFolder('Lauf', mailsOf('V1', 'V2', 'V3'))
    await list.createFolder('Lauf-Ziel')
    await target('Lauf-Ziel')
    await list.open('Lauf')
    await list.select(['V1'])
    await list.openSecondWindow()
    await list.open('Lauf', { windowIndex: 1 })
    await list.select(['V1'], 1)
    await list.holdMoves()

    await list.press()
    await expectButton(MOVING)
    await expectButton(MOVING, 1)
    await list.select(['V2'])
    await list.select(['V3'], 1)
    await expectButton(FREE, 1)
    expect(await list.button()).toEqual(MOVING)

    await list.releaseMoves()
    await expectButton(FREE)
  })

  it('nennt dem Hintergrundskript für ein Hauptfenster dieselben Gründe', async () => {
    await list.createFolder('Frage', mailsOf('F1'))
    await list.createFolder('Frage-Ziel', mailsOf('F2'))
    await target('Frage-Ziel')
    await list.open('Frage')
    await list.select(['F1'])
    await list.openSecondWindow()
    await list.open('Frage-Ziel', { windowIndex: 1 })
    await list.select(['F2'], 1)

    expect(await list.refusals(0)).toEqual({ [ACTION_ID]: null })
    expect(await list.refusals(1)).toEqual({ [ACTION_ID]: ALREADY_THERE.title })
  })

  it('wirkt auch für eine Mail im eigenen Tab', async () => {
    await list.createFolder('Tab', mailsOf('T1', 'T2'))
    await list.createFolder('Tab-Ziel')
    await target('Tab-Ziel')
    await list.open('Tab')
    await list.select([])
    await expectButton(NOTHING_SELECTED)

    await list.openInTab('Tab', 'T1')
    expect(await list.isButtonShown()).toBe(true)
    await expectButton(FREE)
    await list.press()

    // Ob die Mails gelesen sind, hängt davon ab, welche der Tab danach zeigt
    await expect.poll(() => list.contents('Tab-Ziel'), POLL).toEqual([expect.stringMatching(/^T1/)])
    expect(await list.contents('Tab')).toEqual([expect.stringMatching(/^T2/)])
  })

  it('bleibt frei, wenn das Hintergrundskript nicht antwortet, und fragt bei der nächsten Auswahl neu', async () => {
    await list.createFolder('Stumm', mailsOf('S1'))
    await list.createFolder('Stumm-Ziel', mailsOf('S2'))
    await target('Stumm-Ziel')
    await list.open('Stumm')
    await list.select([])
    await expectButton(NOTHING_SELECTED)

    await list.withSilentBackground(async () => {
      await list.select(['S1'])
      await expect.poll(() => list.button(), { timeout: 30_000 }).toEqual(FREE)
    })

    await list.open('Stumm-Ziel')
    await list.select(['S2'])
    await expectButton(ALREADY_THERE)
  })

  it('lässt beim Blättern durch 100 Mails das Hintergrundskript schlafen und braucht kaum Zeit', async () => {
    const subjects = Array.from({ length: 101 }, (_, i) => `B${String(i).padStart(3, '0')}`)
    await list.createFolder('Blättern', mailsOf(...subjects))
    await list.createFolder('Blättern-Ziel')
    await target('Blättern-Ziel')
    await list.open('Blättern')
    await list.select(['B000'])
    await expectButton(FREE)
    await list.stopBackground()

    const { checks, longestMs, totalMs } = await list.pageDownBy(100)

    console.info(`100 Mails: ${checks} Prüfungen, zusammen ${totalMs} ms, längste ${longestMs} ms`)
    expect(await list.selected()).toEqual(['B100'])
    expect(await list.backgroundState()).toBe('stopped')
    expect(checks).toBeGreaterThan(0)
    // Ein Bild dauert bei 60 Bildern je Sekunde 16 ms
    expect(longestMs).toBeLessThan(16)
    expect(await list.button()).toEqual(FREE)
  })
})
