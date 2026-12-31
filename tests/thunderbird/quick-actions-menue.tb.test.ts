// Quick Actions aus dem Befehlsmenü im echten Thunderbird: Sie verschieben genau die Mails, die beim
// Öffnen des Menüs markiert waren, im selben Hauptfenster, und sonst nichts. Der Weg vom Menü der
// anderen Add-ins bis hierher steht in deren Prüfungen.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { ACTION, ACTION_ID, MailList, mailsOf } from './mail-list'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const POLL = { timeout: 20_000 }
const OTHER_MAILS = '«Archiv» geht nicht: Inzwischen ist etwas anderes markiert.'
const STILL_MOVING = '«Archiv» geht nicht: Es werden gerade Mails verschoben.'

describe('Quick Actions aus dem Befehlsmenü', () => {
  let tb: RunningThunderbird
  let mail: MailClient
  let list: MailList
  let windowId: number

  beforeAll(async () => {
    tb = await startThunderbird({})
    mail = new MailClient(tb.marionette)
    await mail.init()
    list = new MailList(mail)
    await list.offer([ACTION])
    windowId = await list.windowId(0)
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

  /** Ordner mit Mails und ein leerer Zielordner; der erste steht im Hauptfenster */
  async function prepare(name: string, subjects: string[]) {
    await list.createFolder(name, mailsOf(...subjects))
    await list.createFolder(`${name}-Ziel`)
    await list.offer([{ ...ACTION, folderPath: `/${name}-Ziel` }])
    await list.open(name)
  }
  /** Ohne «ungelesen»: Was markiert ist, zeigt Thunderbird, und dann gilt es als gelesen */
  const left = async (name: string) =>
    (await list.contents(name)).map((subject) => subject.replace(' (ungelesen)', ''))
  async function menuFor(id: number | null = windowId) {
    const state = await list.menuState(id)
    if (!state) throw new Error('Keine Auskunft für das Menü')
    return state
  }

  it('verschiebt mehrere Mails als gelesen, in einem Schritt rückgängig zu machen', async () => {
    await prepare('Mehrere', ['M1', 'M2', 'M3'])
    await list.select(['M1', 'M3'])
    const menu = await menuFor()
    expect(menu).toMatchObject({ windowId, refusals: { [ACTION_ID]: null } })
    const steps = await list.undoSteps()

    expect(await list.runFromMenu(ACTION_ID, windowId, menu.selection)).toBeNull()

    await expect.poll(() => list.contents('Mehrere-Ziel'), POLL).toEqual(['M1', 'M3'])
    expect(await left('Mehrere')).toEqual(['M2'])
    await expect.poll(() => list.undoSteps(), POLL).toBe(steps + 1)
    await list.undo()
    await expect.poll(() => list.contents('Mehrere-Ziel'), POLL).toEqual([])
    expect(await list.contents('Mehrere')).toHaveLength(3)
    expect(await list.notices()).toEqual([])
  })

  it('verschiebt nichts, wenn inzwischen etwas anderes markiert ist', async () => {
    await prepare('Anders', ['A1', 'A2', 'A3'])
    await list.select(['A1'])
    const { selection } = await menuFor()

    for (const other of [['A2'], ['A1', 'A2'], []]) {
      await list.select(other)
      expect(await list.runFromMenu(ACTION_ID, windowId, selection)).toBe(OTHER_MAILS)
    }
    // Dieselbe Mail nochmals markiert ist dieselbe Auswahl
    await list.select(['A1'])
    expect((await menuFor()).selection).toBe(selection)

    expect(await left('Anders')).toEqual(['A1', 'A2', 'A3'])
    expect(await list.contents('Anders-Ziel')).toEqual([])
    // Die Absage steht im Menü, das noch offen ist, und nicht im Hauptfenster
    expect(await list.notices()).toEqual([])
  })

  it('wirkt im Hauptfenster, aus dem das Menü kam, auch wenn dort andere Mails markiert sind', async () => {
    await prepare('Fenster', ['F1', 'F2'])
    await list.select(['F1'])
    await list.openSecondWindow()
    await list.open('Fenster', { windowIndex: 1 })
    await list.select(['F2'], 1)
    const second = await list.windowId(1)
    const [first, other] = [await menuFor(), await menuFor(second)]
    expect(other.windowId).toBe(second)
    expect(other.selection).not.toBe(first.selection)

    expect(await list.runFromMenu(ACTION_ID, windowId, other.selection)).toBe(OTHER_MAILS)
    expect(await list.runFromMenu(ACTION_ID, second, other.selection)).toBeNull()

    await expect.poll(() => list.contents('Fenster-Ziel'), POLL).toEqual(['F2'])
    expect(await left('Fenster')).toEqual(['F1'])

    // Aus dem Editor ist bei zwei Hauptfenstern keines gemeint
    expect(await list.menuState(null)).toEqual({ windowId: null, selection: '', refusals: {} })
    await list.closeSecondWindow()
    expect((await menuFor(null)).windowId).toBe(windowId)
    expect(await list.runFromMenu(ACTION_ID, second, other.selection)).toBe(
      '«Archiv» geht nicht: Das Hauptfenster ist geschlossen.',
    )
    expect(await list.menuState(second)).toBeNull()
  })

  it('prüft beim Ausführen nochmals, ob die Quick Action darf und ob es sie noch gibt', async () => {
    await prepare('Nochmals', ['N1'])
    await list.select(['N1'])
    const { selection } = await menuFor()

    await list.offer([{ ...ACTION, folderPath: '/Gibt-es-nicht' }])
    expect(await list.runFromMenu(ACTION_ID, windowId, selection)).toBe(
      '«Archiv» geht nicht: Den Zielordner gibt es nicht mehr.',
    )
    await list.offer([])
    expect(await list.runFromMenu(ACTION_ID, windowId, selection)).toBe(
      'Diese Quick Action wurde inzwischen gelöscht.',
    )
    expect(await left('Nochmals')).toEqual(['N1'])
    expect(await list.notices()).toEqual([])
  })

  it('nimmt keine zweite an, solange im Fenster verschoben wird', async () => {
    await prepare('Zweimal', ['Z1', 'Z2'])
    await list.select(['Z1'])
    const { selection } = await menuFor()
    await list.holdMoves()
    expect(await list.runFromMenu(ACTION_ID, windowId, selection)).toBeNull()

    expect((await menuFor()).refusals[ACTION_ID]?.reason).toBe('moving')
    expect(await list.runFromMenu(ACTION_ID, windowId, selection)).toBe(STILL_MOVING)

    await list.releaseMoves()
    await expect.poll(() => list.contents('Zweimal-Ziel'), POLL).toEqual(['Z1'])
    expect(await left('Zweimal')).toEqual(['Z2'])
  })

  it('wirkt auch aus dem Editor, solange nur ein Hauptfenster offen ist', async () => {
    await prepare('Editor', ['E1', 'E2'])
    await list.select(['E1'])
    await mail.addDefaultAccount()
    await mail.setWorkMode('editorOnly')
    await mail.clickNewButton()
    expect(await mail.waitForEditor()).toBe(1)
    /** Öffnet das Befehlsmenü neu und liest die Zeile der Quick Action */
    const line = () =>
      mail.editorPage<{ detail: string; title: string; isBlocked: boolean }>(`
        const doc = content.document;
        const pause = () => new Promise((r) => setTimeout(r, 100));
        doc.querySelector('.palette-backdrop')
          ?.dispatchEvent(new content.MouseEvent('mousedown', { bubbles: true }));
        await pause();
        doc.querySelector('[data-command="view.palette"]').click();
        const find = () => doc.querySelector('.palette [data-command="quick-action:${ACTION_ID}"]');
        for (let i = 0; i < 100 && !find(); i++) await pause();
        find().scrollIntoView({ block: 'center' });
        return { detail: find().querySelector('.detail').textContent, title: find().title,
          isBlocked: find().getAttribute('aria-disabled') === 'true' };
      `)
    expect((await line()).isBlocked).toBe(false)

    await list.openSecondWindow()
    expect(await line()).toEqual({
      detail: 'Mehrere Hauptfenster offen',
      title: '«Archiv» geht nicht: Es sind mehrere Hauptfenster offen.',
      isBlocked: true,
    })

    await list.closeSecondWindow()
    expect((await line()).isBlocked).toBe(false)
    await mail.screenshotEditor('quick-actions-befehle-editor')
    await mail.editorPage(
      `content.document.querySelector('.palette [data-command="quick-action:${ACTION_ID}"]').click();`,
    )
    await expect.poll(() => list.contents('Editor-Ziel'), POLL).toEqual(['E1'])
    expect(await left('Editor')).toEqual(['E2'])
  })

  it('weckt das Hintergrundskript, und die Markierung gilt weiter', async () => {
    await prepare('Schlaf', ['S1'])
    await list.select(['S1'])
    const { selection } = await menuFor()
    await list.stopBackground()

    expect(await list.runFromMenu(ACTION_ID, windowId, selection)).toBeNull()
    await expect.poll(() => list.contents('Schlaf-Ziel'), POLL).toEqual(['S1'])
  })
})
