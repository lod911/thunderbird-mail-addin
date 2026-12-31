import { describe, expect, it } from 'vitest'
import pkg from '../package.json'
import messagesJson from './_locales/de/messages.json'
import manifestJson from './manifest.json'

const manifest: Record<string, unknown> = manifestJson
const messages: Record<string, { message: string } | undefined> = messagesJson

describe('manifest.json', () => {
  it('ist ein Manifest V3', () => {
    expect(manifest.manifest_version).toBe(3)
  })

  it('hat die feste Add-in-Kennung mail-addin@lod911', () => {
    expect(manifest).toMatchObject({
      browser_specific_settings: { gecko: { id: 'mail-addin@lod911' } },
    })
  })

  it('verlangt mindestens Thunderbird 153.0', () => {
    expect(manifest).toMatchObject({
      browser_specific_settings: { gecko: { strict_min_version: '153.0' } },
    })
  })

  it('aktualisiert sich über updates.json im neuesten Release des eigenen Repositories', () => {
    expect(manifest).toMatchObject({
      browser_specific_settings: {
        gecko: {
          update_url:
            'https://github.com/lod911/thunderbird-mail-addin/releases/latest/download/updates.json',
        },
      },
    })
  })

  it('nennt den Autor wie im Urhebervermerk und das Repository als Webseite', () => {
    expect(manifest.author).toBe('Li.O.')
    expect(manifest.homepage_url).toBe('https://github.com/lod911/thunderbird-mail-addin')
  })

  it('hat dieselbe Version wie package.json', () => {
    expect(manifest.version).toBe(pkg.version)
  })

  it('hat einen Knopf im Verfassen-Fenster, den auch ein Tastenkürzel auslöst', () => {
    expect(manifest).toMatchObject({
      compose_action: { default_title: expect.any(String) },
      commands: { _execute_compose_action: { suggested_key: { default: expect.any(String) } } },
    })
  })

  it('bietet «Neue Mail» in allen Bereichen an, auch in denen anderer Add-ins', () => {
    // Leer heisst für Thunderbird: überall; eine Aufzählung liesse Bereiche von Add-ins aus
    expect(manifest).toMatchObject({ action: { allowed_spaces: [] } })
  })

  it('darf Menüeinträge im Mailtext anlegen und den Mailtext lesen', () => {
    expect(manifest.permissions).toEqual(expect.arrayContaining(['menus', 'compose']))
  })

  it('verlangt nur die Rechte, die es braucht, und keinen Zugriff auf Webseiten', () => {
    expect(manifest.permissions).toEqual([
      'menus',
      'compose',
      'compose.send',
      'compose.save',
      'addressBooks',
      'storage',
      'messagesRead',
      'accountsRead',
      'accountsIdentities',
    ])
    expect(manifest.host_permissions).toBeUndefined()
  })

  it('lädt in Add-in-Seiten keine Bilder oder Skripte von aussen (offline)', () => {
    const csp = (manifest.content_security_policy as { extension_pages: string }).extension_pages
    expect(csp).toContain("script-src 'self'")
    expect(csp).toContain("img-src 'self' data: blob:")
    // Das eigene Paket: pdf.js liest daraus Schriften und Zeichentabellen (S8.3). Aus dem Netz nur
    // der veröffentlichte Change-Log (S9.2), siehe platform/published-changelog.test.ts
    expect(csp).toContain("connect-src 'self' https://api.github.com/repos/lod911/")
    expect(csp.match(/https?:|wss?:|\*/g)).toEqual(['https:'])
  })

  it('öffnet über den Schraubenschlüssel der Add-on-Verwaltung einen eigenen Tab mit den Einstellungen', () => {
    expect(manifest.options_ui).toEqual({ page: 'settings/settings.html', open_in_tab: true })
  })

  it('findet jeden __MSG_…__-Schlüssel in _locales/de', () => {
    const keys = [...JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)].map((m) => m[1] ?? '')
    expect(keys.length).toBeGreaterThan(0)
    for (const key of keys) {
      expect(messages[key]?.message, key).toBeTruthy()
    }
  })

  it('nimmt Name und Beschreibung aus _locales/de', () => {
    expect(manifest.default_locale).toBe('de')
    for (const field of ['name', 'description'] as const) {
      const key = String(manifest[field]).match(/^__MSG_(\w+)__$/)?.[1]
      expect(key, field).toBeDefined()
      expect(messages[key ?? '']?.message, field).toBeTruthy()
    }
  })
})
