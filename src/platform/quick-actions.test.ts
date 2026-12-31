import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MailAction } from '../core/mail-actions/mail-actions'

const event = () => {
  const listeners = new Set<(...args: unknown[]) => unknown>()
  return {
    addListener: (listener: (...args: unknown[]) => unknown) => listeners.add(listener),
    emit: (...args: unknown[]) => {
      for (const listener of listeners) listener(...args)
    },
  }
}

interface Folder {
  id: string
  path: string
  name: string
  isVirtual?: boolean
  specialUse?: string[]
  subFolders?: Folder[]
}
const folder = (path: string, name: string, more: Partial<Folder> = {}): Folder => ({
  id: `account1:/${path}`,
  path,
  name,
  ...more,
})

const OFFICE = {
  id: 'account1',
  type: 'imap',
  name: 'Büro',
  identities: [{ email: 'anna@example.org' }, { email: 'zweite@example.org' }],
  rootFolder: folder('/', 'Büro', {
    subFolders: [
      folder('/INBOX', 'Posteingang', {
        subFolders: [folder('/INBOX/K&APw-ndigungen', 'Kündigungen')],
      }),
      folder('/Gesucht', 'Gesucht', { isVirtual: true }),
      folder('/Outbox', 'Postausgang', {
        specialUse: ['outbox'],
        subFolders: [folder('/Outbox/Darunter', 'Darunter')],
      }),
      folder('/Nur lesen', 'Nur lesen'),
    ],
  }),
}
const LOCAL = {
  id: 'account2',
  type: 'local',
  name: 'Lokale Ordner',
  identities: [],
  rootFolder: folder('/', 'Lokale Ordner'),
}
const NEWS = { id: 'account3', type: 'nntp', name: 'News', identities: [] }

const ACTION: MailAction = {
  id: 'a1',
  name: 'Kündigungen',
  color: '#1f6feb',
  accountId: 'account1',
  folderPath: '/INBOX/K&APw-ndigungen',
}

let stored: unknown
let events: Record<string, ReturnType<typeof event>>
let access: typeof import('./quick-actions').quickActionsAccess
let transfer: typeof import('./quick-actions').quickActionsTransfer

const on = (name: string) => {
  events[name] ??= event()
  return events[name]
}

beforeEach(async () => {
  stored = undefined
  events = {}
  vi.stubGlobal('messenger', {
    accounts: {
      list: vi.fn(async (includeFolders?: boolean) =>
        [OFFICE, LOCAL, NEWS].map((account) =>
          includeFolders ? account : { ...account, rootFolder: folder('/', account.name) },
        ),
      ),
      onCreated: on('accountCreated'),
      onDeleted: on('accountDeleted'),
      onUpdated: on('accountUpdated'),
    },
    folders: {
      query: async ({ path }: { path: string }) => (path === '/Weg' ? [] : [{ id: path }]),
      getFolderCapabilities: async (id: string) => ({ canAddMessages: id !== '/Nur lesen' }),
      onCreated: on('created'),
      onRenamed: on('renamed'),
      onMoved: on('moved'),
      onCopied: on('copied'),
      onDeleted: on('deleted'),
    },
    storage: {
      local: {
        get: async () => ({ mailActions: stored }),
        set: async (values: { mailActions: unknown }) => {
          stored = values.mailActions
        },
      },
      onChanged: on('stored'),
    },
  })
  vi.resetModules()
  const loaded = await import('./quick-actions')
  access = loaded.quickActionsAccess
  transfer = loaded.quickActionsTransfer
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const add = (changes: Partial<Omit<MailAction, 'id'>>) => {
  const { id: _, ...draft } = { ...ACTION, ...changes }
  return access.change({ kind: 'add', draft })
}

describe('Konten und Ordner für die Einstellungen', () => {
  it('nennt je Konto Name, Adresse und die Ordner, in die Mails gehören', async () => {
    const state = await access.load()
    expect(state?.accounts).toEqual([
      {
        id: 'account1',
        name: 'Büro',
        address: 'anna@example.org',
        folders: [
          {
            path: '/INBOX',
            name: 'Posteingang',
            folders: [{ path: '/INBOX/K&APw-ndigungen', name: 'Kündigungen' }],
          },
          { path: '/Nur lesen', name: 'Nur lesen' },
        ],
      },
      { id: 'account2', name: 'Lokale Ordner', folders: [] },
    ])
  })

  it('nennt zu jeder Quick Action den Namen des Ordners, auch wenn Ordner oder Konto fehlt', async () => {
    stored = [
      { ...ACTION, folderPath: '/INBOX' },
      { ...ACTION, id: 'a2', folderPath: '/B&APw-ro' },
      { ...ACTION, id: 'a3', accountId: 'weg', folderPath: '/Alt/Belege' },
      { kaputt: true },
    ]
    const state = await access.load()
    expect(state?.actions.map(({ id, folderName }) => [id, folderName])).toEqual([
      ['a1', 'Posteingang'],
      ['a2', 'Büro'],
      ['a3', 'Belege'],
    ])
  })
})

describe('Ändern', () => {
  it('speichert eine neue und nennt ihre Kennung, die in die Leiste passt', async () => {
    const answer = await add({})
    expect(answer?.id).toMatch(/^[\w-]+$/)
    expect(stored).toEqual([{ ...ACTION, id: answer?.id }])
    expect(answer?.state.actions).toMatchObject([{ id: answer?.id, folderName: 'Kündigungen' }])
  })

  it('lehnt einen Ordner ab, den es nicht gibt oder der keine Mails aufnimmt', async () => {
    // In den Postausgang verschobene Mails würde Thunderbird senden
    for (const folderPath of ['/Weg', '/Outbox', '/Gesucht']) {
      expect((await add({ folderPath }))?.problem).toBe('folderMissing')
    }
    expect((await add({ folderPath: '/Nur lesen' }))?.problem).toBe('folderReadOnly')
    expect(stored).toBeUndefined()
  })

  it('fragt nicht nach dem Ordner, wenn nur der Name ändert', async () => {
    stored = [{ ...ACTION, folderPath: '/Weg' }]
    const answer = await access.change({ kind: 'edit', id: 'a1', changes: { name: 'Neu' } })
    expect(answer?.problem).toBeUndefined()
    expect(stored).toEqual([{ ...ACTION, folderPath: '/Weg', name: 'Neu' }])
  })

  it('holt auch ohne Zielordner zurück, aber nie in einen, der keine Mails aufnehmen soll', async () => {
    const restore = (changes: Partial<MailAction>) =>
      access.change({ kind: 'restore', action: { ...ACTION, ...changes }, at: 0 })
    for (const folderPath of ['/Outbox', '/Gesucht']) {
      expect((await restore({ folderPath }))?.problem).toBe('folderReadOnly')
    }
    expect(stored).toBeUndefined()

    await restore({ folderPath: '/Weg' })
    await restore({ id: 'a2', accountId: 'weg' })
    expect(stored).toMatchObject([{ id: 'a2' }, { id: 'a1', folderPath: '/Weg' }])
  })

  it('lässt von zwei Fenstern, die gleichzeitig denselben Namen anlegen, eines gewinnen', async () => {
    const answers = await Promise.all([add({ name: 'Neu' }), add({ name: 'neu' })])
    expect(answers.map((answer) => answer?.problem)).toEqual([undefined, 'nameTaken'])
    expect(stored).toHaveLength(1)
  })
})

describe('Auf einen anderen Computer übertragen', () => {
  const [{ email: address }, { email: secondAddress }] = OFFICE.identities as [
    { email: string },
    { email: string },
  ]
  const { name, color, folderPath } = ACTION
  const ENTRY = { name, color, folderPath, address }

  it('gibt den gespeicherten Stand mit der Hauptadresse des Kontos hinaus', async () => {
    stored = [
      ACTION,
      { ...ACTION, id: 'a2', accountId: LOCAL.id },
      { ...ACTION, id: 'a3', accountId: 'weg' },
    ]
    expect(await transfer.exportAll()).toEqual({
      entries: [ENTRY, { name, color, folderPath, localFolders: true }],
      leftOut: [{ label: '«Kündigungen»', reason: 'accountGone' }],
    })
  })

  it('ergänzt beim Einlesen; bei gleichem Namen bleiben Kennung und Platz', async () => {
    stored = [
      { ...ACTION, folderPath: '/Weg' },
      { ...ACTION, id: 'a2', name: 'Andere' },
    ]
    const answer = await transfer.importAll([
      { ...ENTRY, color: '#cf222e' },
      { ...ENTRY, name: 'Zweite', address: secondAddress.toUpperCase() },
      { name, color, folderPath: '/Weg', localFolders: true },
    ])
    expect(answer).toEqual({
      added: 2,
      replaced: 1,
      leftOut: [],
      tooMany: 0,
      isUnreadable: false,
    })
    const newId = expect.stringMatching(/^[\w-]+$/)
    expect(stored).toEqual([
      { ...ACTION, color: '#cf222e' },
      { ...ACTION, id: 'a2', name: 'Andere' },
      { ...ACTION, id: newId, name: 'Zweite' },
      { ...ACTION, id: newId, accountId: LOCAL.id, folderPath: '/Weg' },
    ])
  })

  it('legt nie eine an, die Mails in Postausgang oder Suchordner brächte', async () => {
    const file = ['/Outbox', '/Outbox/Darunter', '/Gesucht'].map((path) => ({
      ...ENTRY,
      folderPath: path,
    }))
    const answer = await transfer.importAll(file)
    expect(answer.leftOut.map(({ reason }) => reason)).toEqual(file.map(() => 'folderBlocked'))
    expect(stored).toBeUndefined()
  })

  it('verliert nichts, wenn gleichzeitig ein anderes Fenster eine anlegt', async () => {
    await Promise.all([add({ name: 'Neu' }), transfer.importAll([ENTRY])])
    expect((stored as MailAction[]).map((action) => action.name).sort()).toEqual([
      'Kündigungen',
      'Neu',
    ])
  })
})

describe('Änderungen melden', () => {
  it('fasst mehrere Ereignisse zusammen, bis sich der Zuhörer abmeldet', async () => {
    vi.useFakeTimers()
    const listener = vi.fn()
    const stop = access.onChanged?.(listener)
    const names = ['created', 'renamed', 'moved', 'copied', 'deleted']
    for (const name of [...names, 'accountCreated', 'accountDeleted', 'accountUpdated']) {
      on(name).emit()
      await vi.runAllTimersAsync()
    }
    expect(listener).toHaveBeenCalledTimes(8)

    on('renamed').emit()
    on('stored').emit({ mailActions: { newValue: [] } }, 'local')
    await vi.runAllTimersAsync()
    expect(listener).toHaveBeenCalledTimes(9)

    on('stored').emit({ settings: { newValue: {} } }, 'local')
    stop?.()
    on('renamed').emit()
    await vi.runAllTimersAsync()
    expect(listener).toHaveBeenCalledTimes(9)
  })
})
