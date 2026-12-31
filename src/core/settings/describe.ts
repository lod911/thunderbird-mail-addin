// Die Einstellungen als Beschreibung: Abschnitte mit Feldern, jedes mit Beschriftung, Wert und
// Wahlmöglichkeiten. Hier wird eine Einstellung angemeldet: Der Dialog «Einstellungen» im Editor
// zeichnet sie daraus, und die anderen Linus-Add-ins zeigen sie in ihrem Dialog neben den eigenen.
// Die Feldarten stehen im gemeinsamen Baustein (`src/linus-common/settings.ts`).
import { FONT_SIZES, FONTS } from '../../editor-module/format/styles'
import type { SettingField, SettingOption, SettingSection } from '../../linus-common/settings'
import type { Settings, WorkMode } from './settings'

export type { SettingField, SettingOption, SettingSection } from '../../linus-common/settings'

const WORK_MODE_HINTS: Record<WorkMode, string> = {
  editorOnly:
    'Jede neue Mail, Antwort und jeder Entwurf öffnet sich direkt im Editor, und du sendest von dort. Nur-Text-Mails bleiben bei Thunderbird. Ausnahmsweise im Thunderbird-Fenster schreiben: im Editor über «Optionen → Im Thunderbird-Fenster weiterschreiben», oder im Hauptfenster über «Extras → Im Thunderbird-Fenster schreiben».',
  sideBySide:
    'Das Thunderbird-Fenster bleibt sichtbar. Du öffnest den Editor von dort, wählst «Übernehmen» und sendest im Thunderbird-Fenster.',
}

const options = (...pairs: [value: string, label: string][]): SettingOption[] =>
  pairs.map(([value, label]) => ({ value, label }))

export function describeSettings(settings: Settings): SettingSection[] {
  const select = (
    key: keyof Settings,
    label: string,
    choices: SettingOption[],
    hint?: string,
  ): SettingField => ({
    key,
    kind: 'select',
    label,
    ...(hint && { hint }),
    value: String(settings[key]),
    options: choices,
  })
  const check = (key: keyof Settings, label: string): SettingField => ({
    key,
    kind: 'check',
    label,
    value: settings[key] === true,
  })
  return [
    {
      id: 'work',
      title: 'Arbeitsweise',
      fields: [
        select(
          'workMode',
          'Mails schreiben',
          options(['editorOnly', 'Nur Editor'], ['sideBySide', 'Editor und Thunderbird-Fenster']),
          `${WORK_MODE_HINTS[settings.workMode]} Eine Änderung gilt ab der nächsten Mail.`,
        ),
        ...(settings.workMode === 'editorOnly'
          ? [
              check(
                'hideOriginalButtons',
                'Thunderbirds eigene Knöpfe «Neue Nachricht», «Antworten» und «Weiterleiten» in Ordnerspalte und Lesefenster ausblenden',
              ),
            ]
          : []),
      ],
    },
    {
      id: 'text',
      title: 'Text',
      fields: [
        select(
          'font',
          'Schriftart',
          FONTS.map(({ name, safe }) => ({
            value: name,
            label: safe ? name : `${name} (mit Ersatzschrift)`,
          })),
        ),
        select(
          'fontSize',
          'Schriftgrösse',
          FONT_SIZES.map((size) => ({ value: size, label: size })),
        ),
        select(
          'paragraphSpacing',
          'Abstand nach einem Absatz',
          options(['0', 'Keiner (wie Outlook)'], ['4', 'Klein'], ['8', 'Normal'], ['14', 'Gross']),
        ),
        select(
          'lineHeight',
          'Zeilenabstand',
          options(
            ['normal', 'Standard der Schrift'],
            ['1', '1.0'],
            ['1.15', '1.15'],
            ['1.5', '1.5'],
            ['2', '2.0'],
          ),
        ),
        check(
          'autoFormat',
          'Beim Tippen automatisch formatieren: «1. » und «- » am Zeilenanfang werden Listen, «->» wird zum Pfeil, «:)» zum Emoji',
        ),
      ],
    },
    {
      id: 'send',
      title: 'Antworten und Senden',
      fields: [
        check('replyHeader', 'Antwortkopf wie in Outlook (Von, Gesendet, An, Betreff)'),
        select(
          'sendCheck',
          'Prüfung beim Senden',
          options(
            ['errors', 'Nur bei schweren Problemen anhalten'],
            ['all', 'Auch bei Hinweisen anhalten'],
            ['off', 'Aus'],
          ),
        ),
      ],
    },
    {
      id: 'images',
      title: 'Bilder und Sicherung',
      fields: [
        select(
          'imageMaxWidth',
          'Bilder verkleinern auf höchstens',
          options(
            ['800', '800 Pixel'],
            ['1200', '1200 Pixel'],
            ['1600', '1600 Pixel'],
            ['0', 'Nie verkleinern'],
          ),
        ),
        select(
          'snapshotDays',
          'Gesicherte Texte aufbewahren',
          options(['3', '3 Tage'], ['14', '14 Tage'], ['60', '60 Tage']),
        ),
      ],
    },
  ]
}

/**
 * Die Einstellungen mit einem geänderten Feld. `null`: Das Feld steht gerade nicht zur Wahl, oder
 * der Wert ist keiner seiner Wahlmöglichkeiten.
 */
export function withSetting(settings: Settings, key: unknown, value: unknown): Settings | null {
  const field = describeSettings(settings)
    .flatMap((section) => section.fields)
    .find((candidate) => candidate.key === key)
  if (!field) return null
  if (field.kind === 'check') {
    return typeof value === 'boolean' ? { ...settings, [field.key]: value } : null
  }
  if (field.kind !== 'select' || typeof value !== 'string') return null
  if (!field.options.some((option) => option.value === value)) return null
  const name = field.key as keyof Settings
  return { ...settings, [name]: typeof settings[name] === 'number' ? Number(value) : value }
}
