import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import preact from '@preact/preset-vite'
import { playwright } from '@vitest/browser-playwright'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { readLibraries } from './scripts/libraries.ts'

const src = (path: string) => fileURLToPath(new URL(`./src/${path}`, import.meta.url))

// Dateien, die Thunderbird direkt liest und die kein Skript importiert
const STATIC_ADDON_FILES = ['manifest.json', '_locales', 'assets']
// Liegen an der Wurzel des Repositories; die Lizenz verlangt sie in jeder Kopie, also auch im .xpi
const LEGAL_FILES = ['LICENSE', 'NOTICE']
const EXPERIMENT_DIR = 'experiment'
/** `vite build --mode no-experiment`: für den Fall, dass Thunderbird Experiment-Add-ins sperrt */
const NO_EXPERIMENT = 'no-experiment'

function withoutExperiment(manifest: Buffer): string {
  const { experiment_apis: _, ...rest } = JSON.parse(manifest.toString('utf8'))
  return `${JSON.stringify(rest, null, 2)}\n`
}

function copyStaticAddonFiles(): Plugin {
  const srcRoot = src('')
  let hasExperiment = true
  const collect = (path: string): string[] =>
    readdirSync(path, { withFileTypes: true, recursive: true })
      .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
      .map((entry) => join(entry.parentPath, entry.name))

  return {
    name: 'copy-static-addon-files',
    configResolved({ mode }) {
      hasExperiment = mode !== NO_EXPERIMENT
    },
    generateBundle() {
      for (const fileName of LEGAL_FILES) {
        const path = fileURLToPath(new URL(`./${fileName}`, import.meta.url))
        this.emitFile({ type: 'asset', fileName, source: readFileSync(path) })
      }
      for (const name of [...STATIC_ADDON_FILES, ...(hasExperiment ? [EXPERIMENT_DIR] : [])]) {
        const path = src(name)
        const files = name.includes('.') ? [path] : collect(path)
        for (const file of files) {
          const content = readFileSync(file)
          this.emitFile({
            type: 'asset',
            fileName: relative(srcRoot, file),
            source:
              name === 'manifest.json' && !hasExperiment ? withoutExperiment(content) : content,
          })
        }
      }
    },
  }
}

/** Browser-Tests, die mit Strg+C, X und V die echte Zwischenablage des Rechners benutzen */
const CLIPBOARD_TESTS = [
  'src/editor-module/editing/clipboard.browser.test.ts',
  'src/editor-module/editing/editing-area.browser.test.ts',
  'src/editor/ui/MailHeader.browser.test.tsx',
]

const PDFJS = fileURLToPath(new URL('./node_modules/pdfjs-dist/', import.meta.url))
/**
 * Was pdf.js bei Bedarf nachlädt: Zeichentabellen für asiatische Schriften, die zwei Symbolschriften
 * (alle anderen kommen vom System) und die Entpacker für JBIG2 und JPEG 2000, ohne WebAssembly.
 */
const PDFJS_FILES =
  /^(LICENSE|cmaps\/.*|standard_fonts\/(FoxitSymbol\.pfb|FoxitDingbats\.pfb|LICENSE_FOXIT)|wasm\/(\w+_nowasm_fallback\.js|LICENSE_\w*(JBIG2|OPENJPEG)))$/

function pdfjsFiles(): Plugin {
  return {
    name: 'pdfjs-files',
    generateBundle() {
      for (const entry of readdirSync(PDFJS, { withFileTypes: true, recursive: true })) {
        const path = join(entry.parentPath, entry.name)
        const name = relative(PDFJS, path).replaceAll('\\', '/')
        if (!entry.isFile() || !PDFJS_FILES.test(name)) continue
        this.emitFile({ type: 'asset', fileName: `pdfjs/${name}`, source: readFileSync(path) })
      }
    },
    // In den Browser-Tests dieselben Adressen wie im Add-in
    configureServer({ middlewares }) {
      // Unverändert wie im Paket: Vite bräuchte darin seinen Client, den es im Worker nicht gibt
      middlewares.use((request, response, next) => {
        if (request.url !== '/node_modules/pdfjs-dist/build/pdf.worker.min.mjs') return next()
        response.setHeader('Content-Type', 'text/javascript')
        response.end(readFileSync(join(PDFJS, 'build/pdf.worker.min.mjs')))
      })
      middlewares.use('/pdfjs', (request, response, next) => {
        const name = (request.url ?? '').slice(1).replace(/\?.*$/, '')
        if (!PDFJS_FILES.test(name) || name.includes('..')) return next()
        if (name.endsWith('.js')) response.setHeader('Content-Type', 'text/javascript')
        response.end(readFileSync(join(PDFJS, name)))
      })
    },
  }
}

/** `import … from 'virtual:libraries'`: die verwendeten Pakete, immer passend zum Build */
function libraryList(): Plugin {
  const id = 'virtual:libraries'
  return {
    name: 'library-list',
    resolveId: (source) => (source === id ? `\0${id}` : null),
    load(resolved) {
      if (resolved !== `\0${id}`) return null
      return `export default ${JSON.stringify(readLibraries(fileURLToPath(new URL('.', import.meta.url))))}`
    },
  }
}

export default defineConfig({
  root: 'src',
  plugins: [preact(), copyStaticAddonFiles(), pdfjsFiles(), libraryList()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    // Sourcemaps: Fehler in der Thunderbird-Fehlerkonsole zeigen auf den TypeScript-Quelltext
    sourcemap: true,
    rolldownOptions: {
      input: {
        background: src('background/main.ts'),
        editor: src('editor/editor.html'),
        // Der Tab, den der Schraubenschlüssel der Add-on-Verwaltung öffnet: nur die Einstellungen
        settings: src('settings/settings.html'),
        check: src('check/check.html'),
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        // Der Worker von pdf.js heisst .mjs; nur .js gilt überall sicher als JavaScript
        assetFileNames: ({ names }) =>
          names.some((name) => name.endsWith('.mjs'))
            ? 'assets/[name]-[hash].js'
            : 'assets/[name]-[hash][extname]',
      },
    },
  },
  test: {
    root: '.',
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: ['{src,tests,scripts}/**/*.test.{ts,tsx}'],
          exclude: [
            '**/*.browser.test.{ts,tsx}',
            'tests/e2e/**',
            'tests/thunderbird/**',
            'node_modules/**',
          ],
        },
      },
      {
        // Lokale Prüfungen im installierten Thunderbird (npm run test:tb), nicht in der CI.
        extends: true,
        test: {
          name: 'thunderbird',
          environment: 'node',
          include: ['tests/thunderbird/**/*.tb.test.ts'],
          testTimeout: 60_000,
          hookTimeout: 120_000,
          // Jede Datei startet ein eigenes Thunderbird mit eigenem Profil
          maxWorkers: '50%',
        },
      },
      {
        extends: true,
        // Sonst entdeckt Vite pdf.js erst mitten im Lauf und lädt die Testseite neu
        optimizeDeps: { include: ['pdfjs-dist'] },
        test: {
          name: 'browser',
          include: ['{src,tests}/**/*.browser.test.{ts,tsx}'],
          exclude: ['node_modules/**', ...CLIPBOARD_TESTS],
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            instances: [{ browser: 'firefox' }],
          },
        },
      },
      {
        extends: true,
        test: {
          name: 'clipboard',
          include: CLIPBOARD_TESTS,
          // Diese Dateien teilen sich die echte Zwischenablage; gleichzeitig stören sie sich
          fileParallelism: false,
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            instances: [{ browser: 'firefox' }],
          },
        },
      },
    ],
  },
})
