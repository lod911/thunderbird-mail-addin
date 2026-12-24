/** Nicht übernommener Stand eines Editors; überlebt einen Absturz. */
export interface DraftSnapshot {
  id: string
  /** Zeitpunkt in Millisekunden */
  savedAt: number
  subject: string
  /** Inhalt des Editors (eigener Text) */
  html: string
  /** Anfang des Texts für die Liste */
  preview: string
}

const MAX_SNAPSHOTS = 20
const DAY_MS = 24 * 60 * 60 * 1000

export function previewText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelector('.moz-signature')?.remove()
  for (const block of doc.querySelectorAll('p, div, li, td, th, br, h1, h2, h3')) block.append(' ')
  return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 120)
}

/** Fügt einen Stand hinzu bzw. ersetzt den älteren desselben Editors. */
export function withSnapshot(
  list: readonly DraftSnapshot[],
  snapshot: DraftSnapshot,
): DraftSnapshot[] {
  return [snapshot, ...list.filter(({ id }) => id !== snapshot.id)].slice(0, MAX_SNAPSHOTS)
}

export function withoutSnapshot(list: readonly DraftSnapshot[], id: string): DraftSnapshot[] {
  return list.filter((snapshot) => snapshot.id !== id)
}

/** Entfernt abgelaufene und unlesbare Einträge. */
export function cleanSnapshots(input: unknown, days: number, now: number): DraftSnapshot[] {
  if (!Array.isArray(input)) return []
  return input.filter(
    (entry): entry is DraftSnapshot =>
      typeof entry === 'object' &&
      entry !== null &&
      typeof entry.id === 'string' &&
      typeof entry.html === 'string' &&
      typeof entry.savedAt === 'number' &&
      now - entry.savedAt < days * DAY_MS,
  )
}
