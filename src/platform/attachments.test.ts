import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  addAttachment,
  listAttachments,
  loadAttachmentFile,
  onAttachmentsChanged,
  removeAttachment,
} from './attachments'

type Listener = (tab: { id?: number }, detail: unknown) => void

afterEach(() => {
  vi.unstubAllGlobals()
})

function stubCompose() {
  const listeners: Record<'added' | 'removed', Listener[]> = { added: [], removed: [] }
  const compose = {
    listAttachments: vi.fn(async (_tabId: number): Promise<object[]> => []),
    addAttachment: vi.fn(async (_tabId: number, _data: object): Promise<object> => ({ id: 7 })),
    removeAttachment: vi.fn(async () => undefined),
    getAttachmentFile: vi.fn(async () => new File(['x'], 'plan.pdf')),
    onAttachmentAdded: { addListener: (listener: Listener) => listeners.added.push(listener) },
    onAttachmentRemoved: { addListener: (listener: Listener) => listeners.removed.push(listener) },
  }
  vi.stubGlobal('messenger', { compose })
  return { compose, listeners }
}

describe('Anhänge', () => {
  it('listet sie mit Name und Grösse, ohne Grösse, wenn Thunderbird keine kennt', async () => {
    const { compose } = stubCompose()
    compose.listAttachments.mockResolvedValue([
      { id: 1, name: 'plan.pdf', size: 1200 },
      { id: 2, name: 'link.html', size: -1 },
      { id: 3 },
    ])

    expect(await listAttachments(5)).toEqual([
      { id: 1, name: 'plan.pdf', size: 1200 },
      { id: 2, name: 'link.html', size: null },
      { id: 3, name: '', size: null },
    ])
    expect(compose.listAttachments).toHaveBeenCalledExactlyOnceWith(5)
  })

  it('hängt eine Datei an und entfernt sie wieder', async () => {
    const { compose } = stubCompose()
    const file = new File(['x'], 'plan.pdf')
    compose.addAttachment.mockResolvedValue({ id: 7, name: 'plan.pdf', size: 1 })

    expect(await addAttachment(5, file)).toEqual({ id: 7, name: 'plan.pdf', size: 1 })
    expect(compose.addAttachment).toHaveBeenCalledExactlyOnceWith(5, { file })

    await removeAttachment(5, 7)
    expect(compose.removeAttachment).toHaveBeenCalledExactlyOnceWith(5, 7)
  })

  it('liest den Inhalt in den Speicher, mit Name und Typ', async () => {
    const { compose } = stubCompose()
    const original = new File(['Inhalt'], 'plan.pdf', { type: 'application/pdf' })
    compose.getAttachmentFile.mockResolvedValue(original)

    const copy = await loadAttachmentFile(7)

    expect(copy).not.toBe(original)
    expect([copy.name, copy.type, await copy.text()]).toEqual([
      'plan.pdf',
      'application/pdf',
      'Inhalt',
    ])
  })

  it('meldet Änderungen nur für das eigene Verfassen-Fenster', () => {
    const { listeners } = stubCompose()
    const changed = vi.fn()
    onAttachmentsChanged(5, changed)

    for (const listener of [...listeners.added, ...listeners.removed]) {
      listener({ id: 6 }, 1)
      listener({}, 1)
    }
    expect(changed).not.toHaveBeenCalled()

    for (const listener of [...listeners.added, ...listeners.removed]) listener({ id: 5 }, 1)
    expect(changed).toHaveBeenCalledTimes(2)
  })
})
