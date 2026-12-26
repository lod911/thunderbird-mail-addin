// Legt das Abbild des gemeinsamen Bausteins der Linus-Add-ins in src/linus-common/ ab: wer
// dazugehört, die Gespräche über Einstellungen und Befehle, der Dialog «Einstellungen».
// Geändert wird der Baustein nur in Linus-Kalender; hier liegt eine geprüfte Kopie, damit dieses
// Repository für sich allein baut.
// Aufruf: npm run sync-common   (Linus-Kalender liegt als Nachbarordner thunderbird-calendar-addin)
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const SOURCE_FILE = 'SOURCE.json'

export interface SourceInfo {
  name: string
  source: string
  path: string
  version: string
  files: number
  sha256: string
}

export interface ModuleFile {
  /** Pfad im Baustein, mit «/» getrennt */
  file: string
  text: string
}

const isPart = (file: string): boolean =>
  /\.(tsx?|css|md)$/.test(file) && !/\.test\.tsx?$/.test(file)

/** Der Baustein ohne seine Tests, nach Pfad geordnet */
export function readModule(dir: string): ModuleFile[] {
  return fs
    .readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((file) => file.split(path.sep).join('/'))
    .filter(isPart)
    .sort()
    .map((file) => ({ file, text: fs.readFileSync(path.join(dir, file), 'utf8') }))
}

export function checksumOf(files: ModuleFile[]): string {
  const hash = createHash('sha256')
  for (const { file, text } of files) hash.update(`${file}\n${text}\n`)
  return hash.digest('hex')
}

function versionOf(files: ModuleFile[]): string {
  const entry = files.find(({ file }) => file === 'index.ts')?.text ?? ''
  const version = /LINUS_COMMON_VERSION = '(\d+\.\d+\.\d+)'/.exec(entry)?.[1]
  if (!version) throw new Error('Der Einstieg des Bausteins nennt keine Version')
  return version
}

export function syncCommon(sourceDir: string, targetDir: string): SourceInfo {
  const files = readModule(sourceDir)
  const version = versionOf(files)
  fs.rmSync(targetDir, { recursive: true, force: true })
  for (const { file, text } of files) {
    fs.mkdirSync(path.dirname(path.join(targetDir, file)), { recursive: true })
    fs.writeFileSync(path.join(targetDir, file), text)
  }
  const info: SourceInfo = {
    name: 'linus-common',
    source: 'https://github.com/lod911/thunderbird-calendar-addin',
    path: 'src/linus-common',
    version,
    files: files.length,
    sha256: checksumOf(files),
  }
  fs.writeFileSync(path.join(targetDir, SOURCE_FILE), `${JSON.stringify(info, null, 2)}\n`)
  return info
}

/**
 * Prüft das Abbild gegen seine Prüfsumme und, wo die Quelle vorhanden ist, gegen die Quelle.
 * @returns Was nicht stimmt; leer, wenn alles passt
 */
export function verifySnapshot(targetDir: string, sourceDir?: string): string[] {
  const info = JSON.parse(fs.readFileSync(path.join(targetDir, SOURCE_FILE), 'utf8')) as SourceInfo
  const problems: string[] = []
  if (checksumOf(readModule(targetDir)) !== info.sha256) {
    problems.push('Das Abbild passt nicht zu seiner Prüfsumme: Geändert wird nur in der Quelle.')
  }
  if (sourceDir && checksumOf(readModule(sourceDir)) !== info.sha256) {
    problems.push('Die Quelle hat sich geändert: «npm run sync-common» ausführen.')
  }
  return problems
}

const isCli =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) {
  const repo = path.resolve(import.meta.dirname, '..')
  const source = path.resolve(repo, '../thunderbird-calendar-addin/src/linus-common')
  if (!fs.existsSync(source)) {
    console.error('Linus-Kalender fehlt als Nachbarordner «thunderbird-calendar-addin».')
    process.exit(1)
  }
  const info = syncCommon(source, path.join(repo, 'src/linus-common'))
  console.log(`linus-common ${info.version}: ${info.files} Dateien, sha256 ${info.sha256}`)
}
