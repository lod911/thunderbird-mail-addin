import { parseColor, toHex } from '../../editor-module/color'

export interface NamedColor {
  name: string
  value: string
}

/** Kräftige Farben für Text, Linien und Kopfzeilen */
export const STRONG_COLORS: readonly NamedColor[] = [
  { name: 'Schwarz', value: '#1f2328' },
  { name: 'Grau', value: '#57606a' },
  { name: 'Rot', value: '#cf222e' },
  { name: 'Orange', value: '#bc4c00' },
  { name: 'Braun', value: '#7d4e00' },
  { name: 'Grün', value: '#1a7f37' },
  { name: 'Türkis', value: '#0f766e' },
  { name: 'Blau', value: '#1f5fa8' },
  { name: 'Violett', value: '#8250df' },
  { name: 'Pink', value: '#bf3989' },
]

/** Helle Farben für Marker und Zellen */
export const LIGHT_COLORS: readonly NamedColor[] = [
  { name: 'Weiss', value: '#ffffff' },
  { name: 'Hellgrau', value: '#eaeef2' },
  { name: 'Hellrot', value: '#ffd7d5' },
  { name: 'Hellorange', value: '#ffe2c7' },
  { name: 'Gelb', value: '#fff2a8' },
  { name: 'Hellgrün', value: '#d7f5dd' },
  { name: 'Helltürkis', value: '#d3f3f0' },
  { name: 'Hellblau', value: '#dceaf9' },
  { name: 'Hellviolett', value: '#ecdfff' },
  { name: 'Hellpink', value: '#ffdcec' },
]

const ENGLISH: Record<string, string> = {
  black: 'schwarz',
  gray: 'grau',
  grey: 'grau',
  red: 'rot',
  brown: 'braun',
  green: 'grün',
  gruen: 'grün',
  blue: 'blau',
  purple: 'violett',
  lila: 'violett',
  yellow: 'gelb',
  white: 'weiss',
}

/** Farbname oder Hex-Wert; für Flächen gewinnt der helle Ton («blau» → Hellblau). */
export function parseColorName(text: string, preferLight: boolean): NamedColor | null {
  const wanted = ENGLISH[text.toLowerCase()] ?? text.toLowerCase()
  const find = (list: readonly NamedColor[], name: string) =>
    list.find((color) => color.name.toLowerCase() === name)
  const light = find(LIGHT_COLORS, `hell${wanted}`) ?? find(LIGHT_COLORS, wanted)
  const strong = find(STRONG_COLORS, wanted)
  const named = preferLight ? (light ?? strong) : (strong ?? light)
  if (named) return named
  if (!/^#?[\da-f]{3}([\da-f]{3})?$/i.test(text)) return null
  const hex = toHex(text.startsWith('#') ? text : `#${text}`)
  return parseColor(hex) ? { name: hex, value: hex } : null
}
