import { describe, expect, it } from 'vitest'
import { hasEncodedData, readCalendar, readContacts } from './cards'

const lines = (...parts: string[]) => parts.join('\r\n')
const LONG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ'.repeat(5)

const EVENT = lines(
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'BEGIN:VTIMEZONE',
  'TZID:Europe/Zurich',
  'END:VTIMEZONE',
  'BEGIN:VEVENT',
  'SUMMARY:Sitzung\\, Budget',
  'DTSTART;TZID=Europe/Zurich:20261224T140000',
  'DTEND;TZID=Europe/Zurich:20261224T153000',
  'RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=5',
  'LOCATION:Bern',
  'ORGANIZER;CN="Muster, Anna":mailto:anna@example.com',
  'ATTENDEE;ROLE=REQ-PARTICIPANT;CN=Ben:mailto:ben@example.com',
  'ATTENDEE:mailto:carla@example.com',
  'DESCRIPTION:Erste Zeile\\nzweite Zeile mit lan',
  ' gem Text',
  'BEGIN:VALARM',
  'DESCRIPTION:Erinnerung',
  'END:VALARM',
  'END:VEVENT',
  'END:VCALENDAR',
)

describe('readCalendar', () => {
  it('nennt die Angaben eines Termins', () => {
    expect(readCalendar(EVENT)).toEqual([
      {
        title: 'Sitzung, Budget',
        fields: [
          { label: 'Beginn', value: '24.12.2026 14:00 (Europe/Zurich)' },
          { label: 'Ende', value: '24.12.2026 15:30 (Europe/Zurich)' },
          { label: 'Wiederholung', value: 'alle 2 Wochen, 5-mal' },
          { label: 'Ort', value: 'Bern' },
          { label: 'Organisation', value: 'Muster, Anna <anna@example.com>' },
          { label: 'Teilnehmende', value: 'Ben <ben@example.com>\ncarla@example.com' },
          { label: 'Beschreibung', value: 'Erste Zeile\nzweite Zeile mit langem Text' },
        ],
      },
    ])
  })

  it('zeigt ganztägige Termine mit dem letzten Tag, nicht dem danach', () => {
    const [card] = readCalendar(
      lines(
        'BEGIN:VEVENT',
        'DTSTART;VALUE=DATE:20261230',
        'DTEND;VALUE=DATE:20270101',
        'END:VEVENT',
      ),
    )
    expect(card).toEqual({
      title: 'Ohne Titel',
      fields: [
        { label: 'Beginn', value: '30.12.2026' },
        { label: 'Ende', value: '31.12.2026' },
      ],
    })
  })

  it('rechnet UTC in die Zeit dieses Computers um', () => {
    const [card] = readCalendar(lines('BEGIN:VEVENT', 'DTSTART:20261224T130000Z', 'END:VEVENT'))
    const local = new Date(Date.UTC(2026, 11, 24, 13, 0))
    expect(card?.fields[0]?.value).toContain(`${local.getHours()}`.padStart(2, '0'))
    expect(card?.fields[0]?.value).not.toContain('(')
  })
})

describe('readContacts', () => {
  it('nennt die Angaben eines Kontakts', () => {
    const text = lines(
      'BEGIN:VCARD',
      'VERSION:3.0',
      'N:Müller;Anna;;;',
      'FN:Anna Müller',
      'ORG:Beispiel AG;Einkauf',
      'TITLE:Leiterin',
      'item1.TEL;TYPE=WORK,VOICE:+41 31 000 00 00',
      'TEL;CELL:079 000 00 00',
      'EMAIL;TYPE=INTERNET:anna@example.com',
      'ADR;TYPE=HOME:;;Beispielweg 1;Bern;;3000;Schweiz',
      'BDAY:1980-02-29',
      'END:VCARD',
      'BEGIN:VCARD',
      'N:Muster;Ben',
      'END:VCARD',
    )
    expect(readContacts(text)).toEqual([
      {
        title: 'Anna Müller',
        fields: [
          { label: 'Firma', value: 'Beispiel AG, Einkauf' },
          { label: 'Funktion', value: 'Leiterin' },
          { label: 'Telefon (Geschäft)', value: '+41 31 000 00 00' },
          { label: 'Telefon (mobil)', value: '079 000 00 00' },
          { label: 'E-Mail', value: 'anna@example.com' },
          { label: 'Adresse (privat)', value: 'Beispielweg 1\n3000 Bern\nSchweiz' },
          { label: 'Geburtstag', value: '29.02.1980' },
        ],
      },
      { title: 'Ben Muster', fields: [] },
    ])
  })

  it('liest alte Kontakte von Outlook in Quoted-Printable', () => {
    const [card] = readContacts(
      lines(
        'BEGIN:VCARD',
        'VERSION:2.1',
        'FN;CHARSET=Windows-1252;ENCODING=QUOTED-PRINTABLE:J=FCrg Muster',
        'NOTE;ENCODING=QUOTED-PRINTABLE:Gr=C3=BCsse =',
        'aus Bern',
        'END:VCARD',
      ),
    )
    expect(card).toEqual({
      title: 'Jürg Muster',
      fields: [{ label: 'Notiz', value: 'Grüsse aus Bern' }],
    })
  })
})

describe('hasEncodedData', () => {
  it('lässt gewöhnliche Termine und Kontakte zu, auch mit langen Links', () => {
    expect(hasEncodedData(EVENT)).toBe(false)
    expect(hasEncodedData(`DESCRIPTION:Beitreten https://example.com/join/${LONG}`)).toBe(false)
    expect(hasEncodedData('NOTE;ENCODING=QUOTED-PRINTABLE:Gr=C3=BCsse')).toBe(false)
  })

  it('erkennt Binärdaten und base64 in jeder Schreibweise', () => {
    const wrapped = (LONG.match(/.{1,70}/g) ?? []).join('\r\n ')
    const cases = [
      `PHOTO;ENCODING=b;TYPE=PNG:${wrapped}`,
      'PHOTO;ENCODING=BASE64;PNG:QUJD',
      'PHOTO;PNG;BASE64:QUJD',
      'ATTACH;VALUE=BINARY;ENCODING=BASE64:QUJD',
      'ATTACH;ENCODING="BASE64":QUJD',
      'PHOTO:data:image/png;base64,QUJD',
      `NOTE:${wrapped}`,
      'NOTE:A\u0000B',
      'NOTE:A\u0001B',
    ]
    for (const text of cases) {
      expect(hasEncodedData(`BEGIN:VCARD\r\n${text}\r\nEND:VCARD`), text.slice(0, 40)).toBe(true)
    }
  })
})
