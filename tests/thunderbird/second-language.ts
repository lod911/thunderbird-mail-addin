// Ein Sprachpaket, zur Laufzeit aus Thunderbirds englischen Texten erzeugt: So lässt sich prüfen, ob
// Thunderbird mit dem Add-in in einer zweiten Sprache bleibt, ohne ein fremdes Paket mitzuführen.
import fs from 'node:fs'
import path from 'node:path'
import { packXpi } from '../../scripts/pack-xpi'
import type { MailClient } from './mail-client'
import { ARTIFACTS_DIR } from './thunderbird'

/** Eine Sprache, für die Thunderbird kein eigenes Paket mitbringt */
const LANGUAGE = 'eo'
const MARK = 'Zweitsprache'

/** «Verfassen», wie `writeLabel` es in beiden Sprachen liefern muss */
export const WRITE = { english: 'Write', second: `${MARK} Write` }

/** Übersetzt alle Texte, die das Hauptfenster verlangt; fehlte eine Datei, bliebe es englisch. */
export async function buildLanguagePack(mail: MailClient): Promise<string> {
  const { version, texts } = await mail.chrome<{ version: string; texts: [string, string][] }>(`
    const { document } = Services.wm.getMostRecentWindow('mail:3pane');
    const files = [...document.querySelectorAll('link[rel="localization"]')]
      .map((link) => link.getAttribute('href'));
    const read = async (file) => {
      for (const root of ['resource:///', 'resource://gre/']) {
        const response = await fetch(root + 'localization/en-US/' + file).catch(() => null);
        if (response) return [file, await response.text()];
      }
      throw new Error('Texte fehlen: ' + file);
    };
    return { version: Services.appinfo.version, texts: await Promise.all(files.map(read)) };
  `)
  const major = version.split('.')[0]
  const dir = path.join(ARTIFACTS_DIR, 'zweitsprache')
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
    fs.writeFileSync(path.join(dir, file), text)
  }
  for (const [file, text] of texts) {
    write(
      `localization/${LANGUAGE}/${file}`,
      text.replace(/^(toolbar-[\w-]+-label = )/gm, `$1${MARK} `),
    )
  }
  write(
    'manifest.json',
    JSON.stringify({
      manifest_version: 2,
      name: MARK,
      version: '1.0',
      langpack_id: LANGUAGE,
      browser_specific_settings: {
        gecko: {
          id: `langpack-${LANGUAGE}@zweitsprache.test`,
          strict_min_version: `${major}.0`,
          strict_max_version: `${major}.*`,
        },
      },
      languages: { [LANGUAGE]: { version: '20260101000000', chrome_resources: {} } },
    }),
  )
  const xpi = path.join(ARTIFACTS_DIR, 'zweitsprache.xpi')
  await packXpi(dir, xpi)
  return xpi
}

/** Schaltet um wie Thunderbirds Einstellung «Sprache» und wartet, bis die Fenster nachgezogen haben. */
export function switchLanguage(mail: MailClient, to: 'second' | 'english'): Promise<void> {
  return mail.chrome(
    `
    const [locale] = arguments;
    await waitFor(() => Services.locale.availableLocales.includes(locale), 'Sprache ' + locale);
    Services.locale.requestedLocales = [locale];
    await waitFor(() => Services.locale.appLocaleAsBCP47 === locale, 'Umschalten auf ' + locale);
    await new Promise((r) => setTimeout(r, 500));
    `,
    [to === 'second' ? LANGUAGE : 'en-US'],
  )
}

/** Beschriftung von Thunderbirds Knopf «Verfassen», wie das Hauptfenster sie jetzt neu holt */
export function writeLabel(mail: MailClient): Promise<string> {
  return mail.chrome(`
    await new Promise((r) => setTimeout(r, 1000));
    return Services.wm.getMostRecentWindow('mail:3pane').document.l10n
      .formatValue('toolbar-write-message-label');
  `)
}
