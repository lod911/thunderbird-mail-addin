import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import texts from '../_locales/de/messages.json'
import type { BlockReason } from '../core/mail-actions/block-reason'
import type { MailAction } from '../core/mail-actions/mail-actions'
import {
  answerQuickActionCommands,
  parseQuickActionMenu,
} from '../linus-common/quick-action-commands'
import type { MailActionRefusals } from './mail-action-buttons'
import { quickActionCommandsAccess } from './mail-action-menu'

const action = (id: string, name: string, accountId = 'account1'): MailAction => ({
  id,
  name,
  color: '#1f6feb',
  accountId,
  folderPath: '/Archiv',
})
const refused = (reason: BlockReason) => ({ reason, text: `«Name» geht nicht: ${reason}` })

let stored: unknown
let refusals: MailActionRefusals
const getMenuState = vi.fn(
  async (windowId: number | null): Promise<unknown> => ({
    windowId: windowId ?? 9,
    selection: 'abc',
    refusals,
  }),
)
const runAction = vi.fn(async (..._args: unknown[]): Promise<string | null> => null)

beforeEach(() => {
  stored = [action('a', 'Offerten'), action('b', 'Familie', 'account2')]
  refusals = { a: null, b: refused('otherAccount') }
  getMenuState.mockClear()
  runAction.mockReset().mockResolvedValue(null)
  const getMessage = (key: keyof typeof texts, substitutions: string[] = []) =>
    (texts[key]?.message ?? '').replace(/\$(\d)/g, (_, n) => substitutions[n - 1] ?? '')
  vi.stubGlobal('messenger', {
    i18n: { getMessage },
    accounts: {
      list: async () => [
        { id: 'account1', name: 'Büro' },
        { id: 'account2', name: 'Privat' },
      ],
    },
    storage: { local: { get: async () => ({ mailActions: stored }) } },
    mailActions: { getMenuState, runAction },
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const load = (windowId: number | null = 3) => quickActionCommandsAccess.load(windowId)
const details = async () => (await load())?.actions.map(({ id, detail }) => [id, detail])

describe('Quick Actions fürs Befehlsmenü', () => {
  it('nennen rechts das Konto, gesperrte kurz den Grund und ganz im Tooltip', async () => {
    const menu = await load()

    expect(getMenuState).toHaveBeenCalledWith(3)
    expect(menu).toMatchObject({ windowId: 3, selection: 'abc' })
    expect(menu?.actions).toEqual([
      {
        id: 'a',
        name: 'Offerten',
        color: '#1f6feb',
        detail: 'Büro',
        keywords: ['Büro', 'verschieben', 'Ordner'],
      },
      {
        id: 'b',
        name: 'Familie',
        color: '#1f6feb',
        detail: 'Nur für Mails aus Privat',
        hint: '«Name» geht nicht: otherAccount',
        blocked: true,
        keywords: ['Privat', 'verschieben', 'Ordner'],
      },
    ])
    // Die anderen Add-ins nehmen es unverändert an
    expect(parseQuickActionMenu(structuredClone(menu))).toEqual(menu)
  })

  it.each([
    ['folderMissing', 'Zielordner fehlt'],
    ['targetUncertain', 'Zielordner unklar'],
    ['folderReadOnly', 'Zielordner nimmt keine Mails an'],
    ['nothingSelected', 'Keine Mail markiert'],
    ['severalAccounts', 'Mails aus mehreren Konten'],
    ['alreadyThere', 'Schon im Zielordner'],
    ['sourceReadOnly', 'Mails lassen sich nicht verschieben'],
    ['moving', 'Mails werden gerade verschoben'],
  ] as const)('sagen bei «%s» kurz, warum es nicht geht', async (reason, text) => {
    refusals = { a: refused(reason), b: null }
    expect(await details()).toEqual([
      ['a', text],
      ['b', 'Privat'],
    ])
  })

  it('nennen bei gleichem Namen das Konto auch, wenn sie gesperrt sind', async () => {
    stored = [action('a', 'Belege'), action('b', 'Belege', 'account2'), action('c', 'Offerten')]
    refusals = {
      a: refused('nothingSelected'),
      b: refused('nothingSelected'),
      c: refused('nothingSelected'),
    }
    expect(await details()).toEqual([
      ['a', 'Büro · Keine Mail markiert'],
      ['b', 'Privat · Keine Mail markiert'],
      ['c', 'Keine Mail markiert'],
    ])

    refusals = { a: null, b: refused('otherAccount'), c: null }
    expect(await details()).toEqual([
      ['a', 'Büro'],
      ['b', 'Nur für Mails aus Privat'],
      ['c', 'Büro'],
    ])
  })

  it('sind alle gesperrt, wenn das Hauptfenster nicht eindeutig ist', async () => {
    getMenuState.mockResolvedValueOnce({ windowId: null, selection: '', refusals: {} })

    const menu = await load(null)

    expect(getMenuState).toHaveBeenCalledWith(null)
    expect(menu?.windowId).toBeNull()
    expect(menu?.actions).toMatchObject([
      {
        detail: 'Mehrere Hauptfenster offen',
        hint: '«Offerten» geht nicht: Es sind mehrere Hauptfenster offen.',
        blocked: true,
      },
      { blocked: true },
    ])
  })

  it('zeigen nur, wofür es eine Auskunft gibt', async () => {
    refusals = { a: null }
    expect(await details()).toEqual([['a', 'Büro']])
  })

  it('fehlen ohne Hauptfenster, ohne Experiment und wenn es keine gibt', async () => {
    getMenuState.mockResolvedValueOnce(null)
    expect(await load()).toBeNull()

    stored = undefined
    getMenuState.mockClear()
    expect(await load()).toBeNull()
    expect(getMenuState).not.toHaveBeenCalled()

    stored = [action('a', 'Offerten')]
    Object.assign(messenger, { mailActions: undefined })
    expect(await load()).toBeNull()
  })

  it('fehlen, wenn die Auskunft scheitert, und das steht in der Fehlerkonsole', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    getMenuState.mockRejectedValueOnce(new Error('kaputt'))
    expect(await load()).toBeNull()
    expect(error).toHaveBeenCalledOnce()
    error.mockRestore()
  })
})

describe('Ausführen aus dem Befehlsmenü', () => {
  const RUN = { id: 'a', windowId: 3, selection: 'abc' }

  it('geht mit Fenster und Markierung an die Leiste', async () => {
    expect(await quickActionCommandsAccess.run(RUN)).toEqual({ ok: true })
    expect(runAction).toHaveBeenCalledWith('a', 3, 'abc')
  })

  it('nennt den Grund, wenn nichts verschoben wurde', async () => {
    runAction.mockResolvedValue('«Offerten» geht nicht: Es sind inzwischen andere Mails markiert.')
    expect(await quickActionCommandsAccess.run(RUN)).toEqual({
      ok: false,
      message: '«Offerten» geht nicht: Es sind inzwischen andere Mails markiert.',
    })
  })

  it('behauptet nach einem unerwarteten Fehler nicht, die Mails seien noch am alten Ort', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    runAction.mockRejectedValue(new Error('kaputt'))
    const message = { type: 'runQuickAction', ...RUN }
    expect(await answerQuickActionCommands(quickActionCommandsAccess, message)).toEqual({
      ok: false,
      message: 'Die Quick Action hat nicht geklappt. Sieh nach, ob die Mails verschoben wurden.',
    })
    error.mockRestore()
  })
})
