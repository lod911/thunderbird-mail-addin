import { afterEach, describe, expect, it, vi } from 'vitest'
import { describeAbout, hostAbout, REPOSITORY } from './about'

const source = (published: () => Promise<unknown>) => ({
  version: '2.2.7',
  loadPublished: published,
})

afterEach(() => vi.unstubAllGlobals())

describe('Linus-Mail beschreibt sich für «Über»', () => {
  it('mit dem, was im Add-in liegt: Change-Log bis zur Version, Pakete, Vermerk und Lizenz', async () => {
    const about = await describeAbout(source(async () => []))
    expect(about).toMatchObject({
      name: 'Linus-Mail mit Linus-Editor',
      version: '2.2.7',
      repository: REPOSITORY,
    })
    expect(about.licenseNote).toContain('GNU General Public License, Version 3 oder später')
    expect(about.changelog[0]?.version).toBe('2.2.7')
    expect(about.libraries.bundled.map((library) => library.name)).toContain('preact')
    expect(about.libraries.tools.map((library) => library.name)).toContain('vitest')
    expect(about.libraries.note).toContain('pdfjs-dist')
    expect(about.notice).toContain('Li.O.')
    expect(about.license).toContain('GNU GENERAL PUBLIC LICENSE')
    expect(about.newer).toEqual([])
  })

  it('nennt, was neuer veröffentlicht ist, und kommt auch ohne Netz zurecht', async () => {
    const newer = { version: '99.0.0', date: '2027-01-10', changes: ['Etwas Neues'] }
    expect((await describeAbout(source(async () => [newer]))).newer).toEqual([newer])
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const offline = await describeAbout(source(() => Promise.reject(new Error('kein Netz'))))
    quiet.mockRestore()
    expect(offline.newer).toBeNull()
    expect(offline.changelog.length).toBeGreaterThan(0)
  })
})

describe('Über-Gespräch, Seite Linus-Mail', () => {
  type Listener = (message: unknown, sender: { id?: string }) => Promise<unknown> | undefined

  function hosted(): Listener {
    let listener: Listener | undefined
    vi.stubGlobal('messenger', {
      runtime: {
        getManifest: () => ({ version: '2.2.7' }),
        onMessageExternal: {
          addListener: (added: Listener) => {
            listener = added
          },
        },
      },
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => [] })),
    )
    hostAbout()
    if (!listener) throw new Error('Niemand hört zu')
    return listener
  }

  it('beschreibt sich einem anderen Linus-Add-in mit der Version aus dem Manifest', async () => {
    const said = await hosted()({ type: 'about' }, { id: 'calendar-addin@lod911' })
    expect(said).toMatchObject({ name: 'Linus-Mail mit Linus-Editor', version: '2.2.7', newer: [] })
  })

  it('antwortet keinem Fremden und auf keine andere Frage', () => {
    const listener = hosted()
    expect(listener({ type: 'about' }, { id: 'fremd@example.com' })).toBeUndefined()
    expect(listener({ type: 'settings' }, { id: 'calendar-addin@lod911' })).toBeUndefined()
  })
})
