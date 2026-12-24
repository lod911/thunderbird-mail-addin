export function measureOpenDuration(clickedAt: number | null, readyAt: number): number | null {
  if (clickedAt === null) return null
  return Math.max(0, Math.round(readyAt - clickedAt))
}
