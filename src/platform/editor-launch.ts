/** Was der Hintergrund dem Editor-Fenster beim Öffnen über die URL mitgibt. */
export interface EditorLaunchParams {
  composeTabId: number
  /** Date.now() beim Klick im Verfassen-Fenster; für die Messung bis «bedienbar» */
  clickedAt: number | null
  /** Das Verfassen-Fenster ist versteckt; der Editor sendet selbst */
  isHidden?: boolean
}

export function buildEditorLaunchQuery(params: EditorLaunchParams): string {
  const query = new URLSearchParams({ composeTabId: String(params.composeTabId) })
  if (params.clickedAt !== null) query.set('clickedAt', String(params.clickedAt))
  if (params.isHidden) query.set('hidden', '1')
  return `?${query}`
}

export function parseEditorLaunchParams(search: string): EditorLaunchParams | null {
  const query = new URLSearchParams(search)
  const composeTabId = Number(query.get('composeTabId') ?? Number.NaN)
  if (!Number.isInteger(composeTabId) || composeTabId < 0) return null

  const clickedAt = Number(query.get('clickedAt') ?? Number.NaN)
  return {
    composeTabId,
    clickedAt: Number.isFinite(clickedAt) ? clickedAt : null,
    ...(query.get('hidden') === '1' && { isHidden: true }),
  }
}

/** Dasselbe Editor-Fenster, aber für die Signatur einer Identität. */
export const buildSignatureQuery = (identityId: string): string =>
  `?${new URLSearchParams({ identityId })}`

export const parseSignatureIdentity = (search: string): string | null =>
  new URLSearchParams(search).get('identityId') || null
