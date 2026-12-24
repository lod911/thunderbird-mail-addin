import { describe, expect, it } from 'vitest'
import { decodeWords, parseMailFile } from './eml'

const mail = (...lines: string[]) => new TextEncoder().encode(lines.join('\r\n'))

const MIXED = mail(
  'Return-Path: <anna@example.com>',
  'From: =?UTF-8?Q?Anna_M=C3=BCller?= <anna@example.com>',
  'To: Ben <ben@example.com>,',
  '\tCarla <carla@example.com>',
  'Subject: =?utf-8?B?T2ZmZXJ0ZSBmw7xy?= =?utf-8?B?IE3DpHJ6?=',
  'Date: Tue, 22 Dec 2026 08:30:00 +0100',
  'Content-Type: multipart/mixed; boundary="aussen"',
  '',
  'Vorspann',
  '--aussen',
  'Content-Type: multipart/alternative; boundary=innen',
  '',
  '--innen',
  'Content-Type: text/plain; charset=iso-8859-1',
  'Content-Transfer-Encoding: quoted-printable',
  '',
  'Gr=FCsse aus =',
  'Bern',
  '--innen',
  'Content-Type: text/html; charset=utf-8',
  '',
  '<p>Grüsse</p>',
  '--innen--',
  '--aussen',
  "Content-Type: application/pdf; name*=utf-8''Pl%C3%A4ne.pdf",
  'Content-Transfer-Encoding: base64',
  "Content-Disposition: attachment; filename*0*=utf-8''Pl%C3%A4ne; filename*1=%20neu.pdf",
  '',
  'QUJDRA==',
  '--aussen--',
)

describe('parseMailFile', () => {
  it('liest Kopf, Text und Anhänge einer verschachtelten Mail', () => {
    expect(parseMailFile(MIXED)).toEqual({
      from: 'Anna Müller <anna@example.com>',
      to: 'Ben <ben@example.com>, Carla <carla@example.com>',
      cc: '',
      subject: 'Offerte für März',
      date: new Date('2026-12-22T07:30:00Z'),
      body: 'Grüsse aus Bern',
      isHtml: false,
      attachments: [{ name: 'Pläne neu.pdf', size: 4 }],
    })
  })

  it('nimmt HTML nur, wenn es keinen reinen Text gibt', () => {
    const parsed = parseMailFile(
      mail('From: a@example.com', 'Content-Type: text/html', '', '<p>Nur <b>HTML</b></p>'),
    )
    expect(parsed).toMatchObject({ isHtml: true, body: '<p>Nur <b>HTML</b></p>' })
  })

  it('nennt angehängte Mails mit ihrem Betreff', () => {
    const parsed = parseMailFile(
      mail(
        'Subject: Weitergeleitet',
        'Content-Type: multipart/mixed; boundary=x',
        '',
        '--x',
        '',
        'Siehe Anhang',
        '--x',
        'Content-Type: message/rfc822',
        '',
        'From: b@example.com',
        'Subject: Original',
        '',
        'Text',
        '--x--',
      ),
    )
    expect(parsed?.body.trim()).toBe('Siehe Anhang')
    expect(parsed?.attachments.map(({ name }) => name)).toEqual(['Original'])
  })

  it('kommt mit einer abgeschnittenen Mail und fehlenden Angaben zurecht', () => {
    const cut = parseMailFile(MIXED.subarray(0, MIXED.length - 60))
    expect(cut?.body).toBe('Grüsse aus Bern')
    expect(parseMailFile(mail('Subject: Leer'))).toMatchObject({ body: '', date: null, from: '' })
    expect(parseMailFile(mail('Date: Unsinn', '', 'x'))?.date).toBeNull()
  })

  it('erkennt, dass etwas keine Mail ist', () => {
    expect(parseMailFile(new TextEncoder().encode('Nur Text ohne Kopf'))).toBeNull()
    expect(parseMailFile(new Uint8Array())).toBeNull()
  })
})

describe('decodeWords', () => {
  it('fügt ein Zeichen zusammen, das auf zwei Stücke verteilt ist', () => {
    expect(decodeWords('=?utf-8?Q?M=C3?= =?utf-8?Q?=A4rz?= 2026')).toBe('März 2026')
  })

  it('liest auch andere Zeichensätze und lässt gewöhnlichen Text in Ruhe', () => {
    expect(decodeWords('=?iso-8859-1?Q?Z=FCrich?=')).toBe('Zürich')
    expect(decodeWords('1 + 1 =? 2')).toBe('1 + 1 =? 2')
  })
})
