// Der Editor-Baustein steht für sich: Er braucht nichts von Linus-Mail und kein Paket. Nur so
// lässt er sich in ein anderes Add-in einpacken.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(import.meta.dirname, '../../src/editor-module')
const IMPORT = /(?:import|export)[^'"]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g

const sources = fs
  .readdirSync(ROOT, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))

function importsOf(file: string): string[] {
  const text = fs.readFileSync(path.join(ROOT, file), 'utf8')
  return [...text.matchAll(IMPORT)].map((match) => match[1] ?? match[2] ?? '')
}

describe('Grenze des Editor-Bausteins', () => {
  it('enthält den Kern des Editors', () => {
    expect(sources).toEqual(expect.arrayContaining(['index.ts', 'editor.ts']))
    expect(sources.length).toBeGreaterThan(30)
  })

  it('bindet kein Paket ein', () => {
    const packages = sources.flatMap((file) =>
      importsOf(file)
        .filter((spec) => !spec.startsWith('.'))
        .map((spec) => `${file}: ${spec}`),
    )

    expect(packages).toEqual([])
  })

  it('greift nicht aus seinem Ordner hinaus', () => {
    const outside = sources.flatMap((file) =>
      importsOf(file)
        .filter((spec) => {
          const target = path.resolve(ROOT, path.dirname(file), spec)
          return path.relative(ROOT, target).startsWith('..')
        })
        .map((spec) => `${file}: ${spec}`),
    )

    expect(outside).toEqual([])
  })

  it('nennt im Einstieg, was andere Add-ins brauchen', async () => {
    const entry = await import('../../src/editor-module/index')

    expect(Object.keys(entry).sort()).toEqual(
      [
        'DEFAULT_LAYOUT',
        'EDITOR_MODULE_VERSION',
        'Editor',
        'PLAIN_FORMAT',
        'applyLayout',
        'caretInCell',
        'cellContext',
        'cleanClipboardHtml',
        'createTable',
        'deleteColumns',
        'deleteRows',
        'deleteTable',
        'firstCaretPoint',
        'handleCellKey',
        'insertBlock',
        'insertColumns',
        'insertRows',
        'listKindOf',
        'moveToNextCell',
        'parseFragment',
        'pasteTable',
        'toggleList',
      ].sort(),
    )
    expect(entry.EDITOR_MODULE_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
  })
})
