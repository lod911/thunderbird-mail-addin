/**
 * Regeln für die Empfänger-Brille: was ein Client weglässt und wie er im Dunkelmodus umfärbt.
 * Bewusst eine kleine, selbst gepflegte Liste der Fälle, die unser HTML betreffen; die Brille
 * ist eine Annäherung und ersetzt keine Testmail.
 */
export type DarkMode =
  /** lässt Mails unverändert hell */
  | 'none'
  /** färbt helle Flächen dunkel und dunklen Text hell */
  | 'invert'
  /** nur Mails bzw. Stellen ohne eigene Farben werden dunkel */
  | 'plain-only'

export interface Client {
  id: string
  name: string
  /** CSS-Eigenschaften, die der Client ignoriert */
  unsupported: readonly string[]
  /** Eigenschaften, die er nur auf bestimmten Elementen ignoriert */
  unsupportedOn?: Readonly<Record<string, readonly string[]>>
  stylesheets: boolean
  dark: DarkMode
}

export const CLIENTS: readonly Client[] = [
  {
    id: 'gmail',
    name: 'Gmail (Web)',
    unsupported: ['position', 'box-shadow', 'transform', 'filter'],
    stylesheets: true,
    dark: 'none',
  },
  {
    id: 'gmail-app',
    name: 'Gmail (App)',
    unsupported: ['position', 'box-shadow', 'transform', 'filter'],
    stylesheets: false,
    dark: 'invert',
  },
  {
    id: 'gmx',
    name: 'GMX / WEB.DE',
    unsupported: ['position', 'transform', 'filter'],
    stylesheets: false,
    dark: 'none',
  },
  {
    id: 'outlook',
    name: 'Outlook (Windows)',
    unsupported: [
      'border-radius',
      'box-shadow',
      'max-width',
      'min-width',
      'overflow',
      'overflow-x',
      'overflow-y',
      'opacity',
      'position',
      'float',
      'transform',
      'filter',
      'text-shadow',
      'background-image',
    ],
    unsupportedOn: {
      p: ['padding'],
      div: ['padding'],
      a: ['padding', 'display'],
      span: ['padding', 'display'],
      code: ['padding'],
      img: ['margin', 'border', 'object-fit'],
      pre: ['padding'],
    },
    stylesheets: false,
    dark: 'invert',
  },
  {
    id: 'outlook-web',
    name: 'Outlook (neu, Web)',
    unsupported: ['position', 'box-shadow', 'transform', 'filter', 'background-image'],
    stylesheets: false,
    dark: 'invert',
  },
  {
    id: 'apple',
    name: 'Apple Mail (iPhone, Mac)',
    unsupported: [],
    stylesheets: true,
    dark: 'plain-only',
  },
]

export const clientById = (id: string): Client =>
  CLIENTS.find((client) => client.id === id) ?? (CLIENTS[0] as Client)

/** Bildschirmbreiten der Brille */
export const SCREENS = [
  { id: 'phone', name: 'Handy', width: 375 },
  { id: 'tablet', name: 'Tablet', width: 768 },
  { id: 'desktop', name: 'Desktop', width: 1100 },
] as const

export type ScreenId = (typeof SCREENS)[number]['id']
