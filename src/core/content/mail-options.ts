/** Prioritäten in der Schreibweise der compose-API, angeschrieben wie in Thunderbird. */
export const PRIORITIES = [
  { id: 'highest', label: 'Höchste' },
  { id: 'high', label: 'Hoch' },
  { id: 'normal', label: 'Normal' },
  { id: 'low', label: 'Niedrig' },
  { id: 'lowest', label: 'Niedrigste' },
] as const

/** Seltene Angaben zur Mail, im Menü «Optionen». */
export interface MailOptions {
  priority: (typeof PRIORITIES)[number]['id']
  /** Der Empfänger wird gebeten, das Lesen zu bestätigen */
  returnReceipt: boolean
}

export const DEFAULT_MAIL_OPTIONS: MailOptions = { priority: 'normal', returnReceipt: false }

/** Was vom Üblichen abweicht, zum Anschreiben neben dem Menü. */
export function describeMailOptions({ priority, returnReceipt }: MailOptions): string[] {
  const { label } = PRIORITIES.find(({ id }) => id === priority) ?? PRIORITIES[2]
  return [
    ...(priority === DEFAULT_MAIL_OPTIONS.priority ? [] : [`Priorität: ${label}`]),
    ...(returnReceipt ? ['Lesebestätigung'] : []),
  ]
}
