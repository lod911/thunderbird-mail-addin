import { describe, expect, it } from 'vitest'
import { decideDeliveryFormat } from './delivery-format'

describe('decideDeliveryFormat', () => {
  it.each([
    ['auto', 'both'],
    ['html', 'both'],
  ] as const)('ändert «%s» auf «HTML und Text»', (current, expected) => {
    expect(decideDeliveryFormat(current)).toBe(expected)
  })

  it('respektiert bewusst gewähltes «nur Text»', () => {
    expect(decideDeliveryFormat('plaintext')).toBeNull()
  })

  it('ändert nichts, wenn schon «HTML und Text» gilt', () => {
    expect(decideDeliveryFormat('both')).toBeNull()
  })

  it('ändert nichts bei einer Nur-Text-Mail (Thunderbird liefert dann kein Versandformat)', () => {
    expect(decideDeliveryFormat(undefined)).toBeNull()
  })
})
