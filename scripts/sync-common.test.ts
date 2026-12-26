import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  checksumOf,
  readModule,
  SOURCE_FILE,
  type SourceInfo,
  syncCommon,
  verifySnapshot,
} from './sync-common.ts'

const REPO = path.resolve(import.meta.dirname, '..')
const SNAPSHOT = path.join(REPO, 'src/linus-common')
/** Die Quelle liegt nur auf dem Rechner, auf dem auch Linus-Kalender ausgecheckt ist */
const SOURCE = path.resolve(REPO, '../thunderbird-calendar-addin/src/linus-common')

let work: string
const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(work, file)), { recursive: true })
  fs.writeFileSync(path.join(work, file), text)
}

beforeEach(() => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'sync-common-'))
  write('quelle/index.ts', "export const LINUS_COMMON_VERSION = '1.2.3'\n")
  write('quelle/addons.ts', 'export const LINUS_ADDONS = []\n')
  write('quelle/SettingsDialog.tsx', 'export function SettingsDialog() {}\n')
  write('quelle/settings-dialog.css', '.lsd {}\n')
  write('quelle/README.md', '# linus-common\n')
  write('quelle/addons.test.ts', 'nur ein Test\n')
  write('quelle/SettingsDialog.browser.test.tsx', 'nur ein Test\n')
})
afterEach(() => fs.rmSync(work, { recursive: true, force: true }))

describe('Abbild des gemeinsamen Bausteins', () => {
  it('nimmt Code, Stile und Beschreibung, aber keine Tests', () => {
    expect(readModule(path.join(work, 'quelle')).map(({ file }) => file)).toEqual([
      'README.md',
      'SettingsDialog.tsx',
      'addons.ts',
      'index.ts',
      'settings-dialog.css',
    ])
  })

  it('legt das Abbild ab und nennt Quelle, Version und Prüfsumme', () => {
    const info = syncCommon(path.join(work, 'quelle'), path.join(work, 'abbild'))

    expect(fs.readFileSync(path.join(work, 'abbild/settings-dialog.css'), 'utf8')).toBe('.lsd {}\n')
    expect(info).toEqual({
      name: 'linus-common',
      source: 'https://github.com/lod911/thunderbird-calendar-addin',
      path: 'src/linus-common',
      version: '1.2.3',
      files: 5,
      sha256: checksumOf(readModule(path.join(work, 'quelle'))),
    })
    expect(JSON.parse(fs.readFileSync(path.join(work, 'abbild', SOURCE_FILE), 'utf8'))).toEqual(
      info,
    )
    expect(JSON.stringify(info)).not.toContain(work)
  })

  it('räumt weg, was es in der Quelle nicht mehr gibt', () => {
    write('abbild/alt.ts', 'verwaist\n')

    syncCommon(path.join(work, 'quelle'), path.join(work, 'abbild'))

    expect(fs.existsSync(path.join(work, 'abbild/alt.ts'))).toBe(false)
  })

  it('verlangt eine Version im Einstieg', () => {
    write('quelle/index.ts', 'export {}\n')

    expect(() => syncCommon(path.join(work, 'quelle'), path.join(work, 'abbild'))).toThrow(
      'Version',
    )
  })

  it('merkt, wenn im Abbild etwas geändert wurde', () => {
    syncCommon(path.join(work, 'quelle'), path.join(work, 'abbild'))
    expect(verifySnapshot(path.join(work, 'abbild'))).toEqual([])

    write('abbild/addons.ts', 'export const LINUS_ADDONS = [1]\n')

    expect(verifySnapshot(path.join(work, 'abbild'))).toEqual([
      'Das Abbild passt nicht zu seiner Prüfsumme: Geändert wird nur in der Quelle.',
    ])
  })

  it('merkt, wenn die Quelle weitergegangen ist', () => {
    syncCommon(path.join(work, 'quelle'), path.join(work, 'abbild'))
    write('quelle/addons.ts', 'export const LINUS_ADDONS = [2]\n')

    expect(verifySnapshot(path.join(work, 'abbild'), path.join(work, 'quelle'))).toEqual([
      'Die Quelle hat sich geändert: «npm run sync-common» ausführen.',
    ])
  })
})

describe('Das Abbild in diesem Repository', () => {
  it('ist unverändert und nennt seine Herkunft', () => {
    const info = JSON.parse(fs.readFileSync(path.join(SNAPSHOT, SOURCE_FILE), 'utf8')) as SourceInfo

    expect(verifySnapshot(SNAPSHOT)).toEqual([])
    expect(info.source).toBe('https://github.com/lod911/thunderbird-calendar-addin')
    expect(info.files).toBe(readModule(SNAPSHOT).length)
  })

  it.skipIf(!fs.existsSync(SOURCE))('ist auf dem Stand der Quelle nebenan', () => {
    expect(verifySnapshot(SNAPSHOT, SOURCE)).toEqual([])
  })
})
