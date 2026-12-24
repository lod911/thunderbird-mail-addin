import type { ComponentType } from 'preact'
import type { PreviewKind } from '../../core/attachments/preview-kind'
import type { App } from '../app'

export interface PreviewProps {
  app: App
  file: File
  name: string
}

export type Viewer = ComponentType<PreviewProps>

/** Jeder Betrachter wird erst geladen, wenn man ihn braucht: Der Editor startet ohne sie. */
const LOADERS: Partial<Record<PreviewKind, () => Promise<{ default: Viewer }>>> = {
  image: () => import('./ImagePreview'),
  pdf: () => import('./pdf/PdfPreview'),
  text: () => import('./TextPreview'),
  csv: () => import('./CsvPreview'),
  mail: () => import('./MailPreview'),
  zip: () => import('./ZipPreview'),
  calendar: () => import('./CardPreview'),
  contact: () => import('./CardPreview'),
}

const loaded = new Map<PreviewKind, Promise<Viewer | null>>()

/** Lädt den Betrachter; null, wenn es für diese Art keinen gibt. */
export function loadViewer(kind: PreviewKind): Promise<Viewer | null> {
  const known = loaded.get(kind)
  if (known) return known
  const viewer = LOADERS[kind]?.().then((module) => module.default) ?? Promise.resolve(null)
  loaded.set(kind, viewer)
  // Nach einem Fehler soll der nächste Klick es nochmals versuchen
  viewer.catch(() => loaded.delete(kind))
  return viewer
}
