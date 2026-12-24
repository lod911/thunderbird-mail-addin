import { describe, expect, it } from 'vitest'
import { compareTransfer } from './compare-transfer'

describe('compareTransfer', () => {
  it('meldet identische Übertragung', () => {
    expect(compareTransfer('<p>Hallo</p>', '<p>Hallo</p>')).toEqual({ identical: true })
  })

  it('nennt die Stelle der ersten Abweichung mit Ausschnitten', () => {
    const result = compareTransfer('<p>Hallo Anna</p>', '<p>Hallo Ben</p>')

    expect(result).toEqual({
      identical: false,
      offset: 9,
      expectedExcerpt: '<p>Hallo Anna</p>',
      actualExcerpt: '<p>Hallo Ben</p>',
    })
  })

  it('erkennt fehlenden oder zusätzlichen Text am Ende', () => {
    const result = compareTransfer('<p>A</p>', '<p>A</p>\n')

    expect(result).toMatchObject({ identical: false, offset: 8, expectedExcerpt: '<p>A</p>' })
  })

  it('kürzt die Ausschnitte auf das Umfeld der Abweichung', () => {
    const common = 'x'.repeat(100)

    const result = compareTransfer(`${common}A${common}`, `${common}B${common}`)

    expect(result).toEqual({
      identical: false,
      offset: 100,
      expectedExcerpt: `…${'x'.repeat(40)}A${'x'.repeat(40)}…`,
      actualExcerpt: `…${'x'.repeat(40)}B${'x'.repeat(40)}…`,
    })
  })
})
