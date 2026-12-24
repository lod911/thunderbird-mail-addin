import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Attachment } from '../platform/attachments'
import { type AttachmentPort, AttachmentState } from './attachment-state'

const file = (name: string, content = 'x') => new File([content], name)

/** Verfassen-Fenster im Speicher; `hold` lässt das nächste Anhängen warten. */
function open(initial: string[] = []) {
  let nextId = 1
  const inCompose: Attachment[] = initial.map((name) => ({ id: nextId++, name, size: 1000 }))
  const port = {
    list: vi.fn<AttachmentPort['list']>(async () => [...inCompose]),
    add: vi.fn<AttachmentPort['add']>(async ({ name, size }) => {
      const added = { id: nextId++, name, size }
      inCompose.push(added)
      return added
    }),
    remove: vi.fn<AttachmentPort['remove']>(async (id) => {
      const index = inCompose.findIndex((attachment) => attachment.id === id)
      if (index < 0) throw new Error('unbekannt')
      inCompose.splice(index, 1)
    }),
    load: vi.fn<AttachmentPort['load']>(async (id) => file(`Kopie ${id}`)),
  }
  const state = new AttachmentState([...inCompose], port)
  const holdAdding = () => {
    let release = () => {}
    const { add } = port
    const original = add.getMockImplementation() as AttachmentPort['add']
    add.mockImplementationOnce(async (data) => {
      await new Promise<void>((resolve) => {
        release = resolve
      })
      return original(data)
    })
    return () => release()
  }
  const shown = () => state.entries.map(({ name, status }) => `${name} ${status}`)
  const keyOf = (name: string) => state.entries.find((entry) => entry.name === name)?.key ?? ''
  const names = () => inCompose.map(({ name }) => name)
  return { state, port, inCompose, holdAdding, shown, keyOf, names }
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('Hinzufügen und entfernen', () => {
  it('zeigt neue Dateien sofort und hängt sie im Hintergrund an', async () => {
    const { state, shown, names } = open(['alt.pdf'])
    const changed = vi.fn()
    state.subscribe(changed)
    expect(state.isModified).toBe(false)

    state.add([file('a.txt'), file('b.txt')])

    expect(shown()).toEqual(['alt.pdf attached', 'a.txt adding', 'b.txt adding'])
    expect([state.isModified, state.isPending]).toEqual([true, true])
    await state.flush()
    expect(shown()).toEqual(['alt.pdf attached', 'a.txt attached', 'b.txt attached'])
    expect(names()).toEqual(['alt.pdf', 'a.txt', 'b.txt'])
    expect(state.isPending).toBe(false)
    expect(changed).toHaveBeenCalled()
  })

  it('zählt gar keine Datei nicht als Änderung', () => {
    const { state, port } = open()
    state.add([])
    expect(state.isModified).toBe(false)
    expect(port.list).not.toHaveBeenCalled()
  })

  it('entfernt einen Anhang, zuerst in der Anzeige', async () => {
    const { state, shown, keyOf, names } = open(['a.txt', 'b.txt'])

    state.remove(keyOf('a.txt'))

    expect(shown()).toEqual(['b.txt attached'])
    expect(state.isPending).toBe(true)
    await state.flush()
    expect(names()).toEqual(['b.txt'])
    expect([state.isModified, state.isPending]).toEqual([true, false])
  })

  it('entfernt auch eine Datei, die noch unterwegs ist', async () => {
    const { state, holdAdding, port, shown, keyOf, names } = open()
    const release = holdAdding()
    state.add([file('gross.zip')])
    await vi.waitFor(() => expect(port.add).toHaveBeenCalled())

    state.remove(keyOf('gross.zip'))
    expect(shown()).toEqual([])
    release()
    await state.flush()

    expect(shown()).toEqual([])
    expect(names()).toEqual([])
    expect(state.isPending).toBe(false)
  })

  it('zeigt eine zweimal gewählte Datei nur so oft, wie Thunderbird sie angehängt hat', async () => {
    const { state, port, shown } = open(['a.txt'])
    port.add.mockResolvedValueOnce({ id: 99, name: 'a.txt', size: 1 })

    state.add([file('a.txt')])
    await state.flush()

    expect(shown()).toEqual(['a.txt attached'])
  })

  it('übernimmt, was Thunderbird selbst ändert, ohne es als Änderung zu zählen', async () => {
    const { state, inCompose, shown, port } = open(['a.txt'])
    inCompose.push({ id: 50, name: 'von-thunderbird.txt', size: null })

    state.composeChanged()
    state.composeChanged()

    await vi.waitFor(() =>
      expect(shown()).toEqual(['a.txt attached', 'von-thunderbird.txt attached']),
    )
    expect(port.list).toHaveBeenCalledOnce()
    expect(state.isModified).toBe(false)
  })
})

describe('Vor dem Senden', () => {
  it('wartet, bis alles angehängt ist', async () => {
    const { state, holdAdding, port } = open()
    const release = holdAdding()
    state.add([file('gross.zip')])
    let result: string | null | undefined
    const prepared = state.prepareSend().then((problem) => {
      result = problem
    })
    await vi.waitFor(() => expect(port.add).toHaveBeenCalled())
    expect(result).toBeUndefined()

    release()
    await prepared
    expect(result).toBeNull()
    expect(state.isPending).toBe(false)
  })

  it('nennt die Datei, die sich nicht anhängen liess, und versucht es beim nächsten Mal wieder', async () => {
    const { state, port, shown, names } = open()
    port.add.mockRejectedValueOnce(new Error('voll')).mockRejectedValueOnce(new Error('voll'))
    state.add([file('kaputt.pdf'), file('gut.pdf')])

    // Der erste Versuch läuft im Hintergrund und trifft auch die zweite Datei
    await vi.waitFor(() => expect(shown()).toEqual(['kaputt.pdf failed', 'gut.pdf failed']))
    expect(state.isPending).toBe(true)

    port.add.mockRejectedValueOnce(new Error('voll'))
    const problem = await state.prepareSend()
    expect(problem).toContain('nicht gesendet')
    expect(problem).toContain('«kaputt.pdf»')
    expect(shown()).toEqual(['kaputt.pdf failed', 'gut.pdf attached'])

    expect(await state.prepareSend()).toBeNull()
    expect(names()).toEqual(['gut.pdf', 'kaputt.pdf'])
  })

  it('sendet nach dem Entfernen der gescheiterten Datei', async () => {
    const { state, port, keyOf, shown } = open()
    port.add.mockRejectedValue(new Error('voll'))
    state.add([file('kaputt.pdf')])
    await vi.waitFor(() => expect(shown()).toEqual(['kaputt.pdf failed']))

    state.remove(keyOf('kaputt.pdf'))

    expect(await state.prepareSend()).toBeNull()
  })

  it('hängt nichts an, was sich nicht lesen lässt (Ordner, gelöschte Datei)', async () => {
    const { state, port } = open()
    const folder = file('Ordner')
    vi.spyOn(folder, 'slice').mockReturnValue({
      arrayBuffer: () => Promise.reject(new Error('nicht lesbar')),
    } as unknown as Blob)
    state.add([folder])

    expect(await state.prepareSend()).toContain('«Ordner»')
    expect(port.add).not.toHaveBeenCalled()
  })

  it('sendet nicht mit einem Anhang, der sich nicht entfernen liess', async () => {
    const { state, port, keyOf } = open(['geheim.pdf'])
    port.remove.mockRejectedValue(new Error('klemmt'))
    state.remove(keyOf('geheim.pdf'))

    expect(await state.prepareSend()).toContain('nicht gesendet')
    expect(state.isPending).toBe(true)
  })

  it('stört sich nicht daran, wenn der entfernte Anhang schon weg ist', async () => {
    const { state, inCompose, keyOf } = open(['a.txt'])
    const key = keyOf('a.txt')
    inCompose.length = 0
    state.remove(key)

    expect(await state.prepareSend()).toBeNull()
  })

  it('sendet nicht, wenn unklar ist, was angehängt ist', async () => {
    const { state, port } = open()
    port.list.mockRejectedValue(new Error('weg'))

    expect(await state.prepareSend()).toContain('nicht gesendet')
  })
})

describe('Für eine neue Mail', () => {
  it('liefert eigene Dateien und Kopien der übrigen, ohne die entfernten', async () => {
    const { state, port, keyOf } = open(['original.pdf', 'weg.pdf'])
    state.keepCopies()
    state.add([file('eigene.txt')])
    await state.flush()
    state.remove(keyOf('weg.pdf'))
    port.list.mockRejectedValue(new Error('Verfassen-Fenster zu'))
    port.add.mockRejectedValue(new Error('Verfassen-Fenster zu'))
    state.add([file('zu-spaet.txt')])

    const { files, missing } = await state.collectFiles()

    expect(files.map(({ name }) => name)).toEqual(['Kopie 1', 'eigene.txt', 'zu-spaet.txt'])
    expect(missing).toEqual([])
    expect(port.load.mock.calls).toEqual([[1], [2]])
  })

  it('nennt Anhänge, deren Inhalt fehlt', async () => {
    const { state, port } = open(['original.pdf'])
    port.load.mockRejectedValue(new Error('nicht lesbar'))
    state.keepCopies()

    expect(await state.collectFiles()).toEqual({ files: [], missing: ['original.pdf'] })
  })

  it('holt auch Kopien von Anhängen, die später dazukommen', async () => {
    const { state, inCompose, port } = open()
    state.keepCopies()
    inCompose.push({ id: 50, name: 'spaeter.pdf', size: 1 })

    state.composeChanged()

    await vi.waitFor(() => expect(port.load).toHaveBeenCalledExactlyOnceWith(50))
  })
})
