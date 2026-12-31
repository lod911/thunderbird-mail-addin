// Was der User nach «Übertragen» über seine Quick Actions liest.
import {
  type ExportedActions,
  type ImportedActions,
  type LeftOut,
  type LeftOutReason,
  MAX_TRANSFERRED,
} from './transfer'

/** So viele nennt die Meldung je Grund mit Namen, den Rest zählt sie */
const MAX_NAMED = 5
const MAX_DETAIL_LENGTH = 60

const REASONS: Record<LeftOutReason, string> = {
  unreadable: 'Nicht lesbar',
  name: 'Name fehlt oder ist zu lang',
  color: 'Farbe ungültig',
  folder: 'Ordnerpfad ungültig',
  account: 'Angabe zum Konto fehlt oder ist ungültig',
  accountMissing: 'Kein Konto mit dieser Adresse',
  localFoldersMissing: '«Lokale Ordner» gibt es hier nicht',
  folderBlocked: 'In diesen Ordner lassen sich keine Mails legen',
  duplicate: 'Name kommt in der Datei im selben Konto mehrmals vor',
  accountGone: 'Konto gelöscht',
  accountWithoutAddress: 'Konto ohne Mail-Adresse',
}

const countText = (count: number): string =>
  `${count} ${count === 1 ? 'Quick Action' : 'Quick Actions'}`

function nameOf({ label, detail }: LeftOut): string {
  if (!detail) return label
  const isLong = detail.length > MAX_DETAIL_LENGTH
  return `${label} (${isLong ? `${detail.slice(0, MAX_DETAIL_LENGTH)}…` : detail})`
}

function reasonText(reason: LeftOutReason, group: readonly LeftOut[]): string {
  const named = group.slice(0, MAX_NAMED).map(nameOf).join(', ')
  const more = group.length - MAX_NAMED
  return `${REASONS[reason]}: ${named}${more > 0 ? ` und ${more} weitere` : ''}.`
}

export function leftOutText(leftOut: readonly LeftOut[], tooMany = 0): string {
  const total = leftOut.length + tooMany
  if (total === 0) return ''
  const reasons = [...new Set(leftOut.map(({ reason }) => reason))]
  return [
    `Weggelassen: ${countText(total)}.`,
    ...reasons.map((reason) =>
      reasonText(
        reason,
        leftOut.filter((one) => one.reason === reason),
      ),
    ),
    ...(tooMany > 0 ? [`Mehr als ${MAX_TRANSFERRED} in der Datei: ${tooMany} nicht gelesen.`] : []),
  ].join(' ')
}

const sentences = (...parts: string[]): string => parts.filter((part) => part !== '').join(' ')

/** `null`: Die Quick Actions liessen sich nicht speichern */
export function importReport(imported: ImportedActions | null): string {
  if (!imported) {
    return 'Einstellungen übernommen, aber die Quick Actions nicht. Versuche es nochmals.'
  }
  const { added, replaced, leftOut, tooMany, isUnreadable } = imported
  const taken = added + replaced
  return sentences(
    taken > 0 ? `Einstellungen übernommen, dazu ${countText(taken)}.` : 'Einstellungen übernommen.',
    isUnreadable ? 'Die Quick Actions in der Datei sind nicht lesbar und fehlen.' : '',
    added > 0 ? 'Neue Knöpfe ziehst du über «Anpassen…» in die oberste Leiste.' : '',
    leftOutText(leftOut, tooMany),
  )
}

/** `null`: Die Quick Actions liessen sich nicht lesen */
export const exportReport = (
  done: string,
  exported: Pick<ExportedActions, 'leftOut'> | null,
): string =>
  sentences(
    done,
    exported
      ? leftOutText(exported.leftOut)
      : 'Die Quick Actions fehlen: Sie liessen sich nicht lesen.',
  )
