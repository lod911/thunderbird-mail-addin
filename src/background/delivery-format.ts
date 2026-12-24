import type { DeliveryFormat } from '../platform/compose'

/**
 * Versandformat beim Senden: «HTML und Text» erzwingen, damit Empfänger nie nur
 * den Nur-Text-Teil (Courier) sehen. Bewusst gewähltes «nur Text» bleibt.
 * Gibt das neue Format zurück oder null, wenn nichts zu ändern ist.
 * `undefined` = Nur-Text-Verfassen-Fenster (Thunderbird liefert dann kein Format).
 */
export function decideDeliveryFormat(current: DeliveryFormat | undefined): DeliveryFormat | null {
  if (current === 'auto' || current === 'html') return 'both'
  return null
}
