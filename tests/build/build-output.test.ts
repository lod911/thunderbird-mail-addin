import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

let outDir: string

beforeAll(async () => {
  outDir = mkdtempSync(join(tmpdir(), 'mail-addin-build-'))
  await build({ logLevel: 'silent', build: { outDir } })
}, 30_000)

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true })
})

const builtFile = (path: string) => join(outDir, path)

describe('Build-Ergebnis', () => {
  it('enthält manifest.json und die deutschen UI-Texte', () => {
    expect(existsSync(builtFile('manifest.json'))).toBe(true)
    expect(existsSync(builtFile('_locales/de/messages.json'))).toBe(true)
  })

  it('enthält jede Datei, auf die das Manifest verweist', () => {
    const manifest = JSON.parse(readFileSync(builtFile('manifest.json'), 'utf8')) as {
      icons: Record<string, string>
      background: { scripts: string[] }
    }
    const referenced = [...Object.values(manifest.icons), ...manifest.background.scripts]
    for (const path of referenced) {
      expect(existsSync(builtFile(path)), path).toBe(true)
    }
  })

  it('enthält Schema und Skript des Experiments', () => {
    const { experiment_apis } = JSON.parse(readFileSync(builtFile('manifest.json'), 'utf8')) as {
      experiment_apis: Record<string, { schema: string; parent: { script: string } }>
    }
    for (const { schema, parent } of Object.values(experiment_apis)) {
      expect(existsSync(builtFile(schema)), schema).toBe(true)
      expect(existsSync(builtFile(parent.script)), parent.script).toBe(true)
    }
  })

  it('lässt sich ohne Experiment bauen, falls Thunderbird solche Add-ins sperrt', async () => {
    const plainDir = join(outDir, 'ohne-experiment')
    await build({ logLevel: 'silent', mode: 'no-experiment', build: { outDir: plainDir } })

    const manifest = JSON.parse(readFileSync(join(plainDir, 'manifest.json'), 'utf8'))
    expect(manifest.experiment_apis).toBeUndefined()
    expect(manifest.version).toBeTruthy()
    expect(existsSync(join(plainDir, 'experiment'))).toBe(false)
    expect(existsSync(join(plainDir, 'editor/editor.html'))).toBe(true)
  }, 30_000)

  it('enthält die Editor-Seite', () => {
    expect(existsSync(builtFile('editor/editor.html'))).toBe(true)
  })

  it('übernimmt keine Platzhalter- oder Testdateien', () => {
    expect(existsSync(builtFile('assets/.gitkeep'))).toBe(false)
    expect(existsSync(builtFile('manifest.test.ts'))).toBe(false)
  })
})
