import { describe, expect, it } from 'vitest'
import experiment from '../../experiment/attachment-viewer.js?raw'
import { isProgram, PROGRAM_NAME, previewKind } from './preview-kind'

describe('Art der Vorschau', () => {
  it.each([
    ['foto.JPG', '', 'image'],
    ['logo.svg', '', 'image'],
    ['plan.pdf', 'application/octet-stream', 'pdf'],
    ['ohne-endung', 'application/pdf', 'pdf'],
    ['protokoll.log', '', 'text'],
    ['daten.json', 'application/json', 'text'],
    ['liste.csv', 'application/vnd.ms-excel', 'csv'],
    ['liste.tsv', '', 'csv'],
    ['Unterlagen.eml', 'message/rfc822', 'mail'],
    ['Weitergeleitete Mail', 'message/rfc822', 'mail'],
    ['paket.zip', '', 'zip'],
    ['termin.ics', '', 'calendar'],
    ['anna.vcf', '', 'contact'],
  ])('%s (%s) → %s', (name, type, kind) => {
    expect(previewKind(name, type)).toBe(kind)
  })

  // Entscheid des Users vom 2026-12-22: zu unsicher
  it.each([
    ['brief.docx', ''],
    ['zahlen.xlsx', ''],
    ['alt.doc', 'application/msword'],
    ['folien.pptx', ''],
    ['seite.html', 'text/html'],
    ['seite.htm', ''],
    ['seite.xhtml', ''],
    ['ohne-endung', 'text/html'],
    ['lied.mp3', 'audio/mpeg'],
    ['film.mp4', 'video/mp4'],
    ['ohne-endung', 'video/webm'],
    ['unbekannt.xyz', ''],
    ['unbekannt', ''],
  ])('%s (%s) hat keine', (name, type) => {
    expect(previewKind(name, type)).toBeNull()
  })

  it('richtet sich nach der Endung, nicht nach dem behaupteten Typ', () => {
    expect(previewKind('seite.html', 'text/plain')).toBeNull()
    expect(previewKind('setup.exe', 'image/png')).toBeNull()
    expect(previewKind('makro.js', 'text/plain')).toBeNull()
  })
})

describe('Programme', () => {
  it('erkennt Programme und Skripte an der Endung', () => {
    expect(isProgram('setup.EXE')).toBe(true)
    expect(isProgram('rechnung.pdf.js')).toBe(true)
    expect(isProgram('rechnung.pdf')).toBe(false)
  })

  it('kennt dieselben Endungen wie das Experiment, das sie sperrt', () => {
    expect(experiment).toContain(`${PROGRAM_NAME}`)
  })
})
