import { type Card, hasEncodedData, readCalendar, readContacts } from '../../core/attachments/cards'
import { previewKind } from '../../core/attachments/preview-kind'
import { BINARY, CutNote, Loaded } from './Loaded'
import { Field } from './MailPreview'
import { readText, TEXT_LIMIT } from './read-text'
import type { PreviewProps } from './viewers'

const BLOCKED =
  'Diese Datei enthält eingebettete Daten, etwa ein Foto. Zur Sicherheit zeigt der Editor sie nicht. Ein Doppelklick auf den Anhang öffnet sie im passenden Programm.'

async function readCards(file: File): Promise<Card[] | 'blocked' | null> {
  const content = await readText(file)
  if (!content) return null
  if (hasEncodedData(content.text)) return 'blocked'
  const isContact = previewKind(file.name, file.type) === 'contact'
  return (isContact ? readContacts : readCalendar)(content.text)
}

/** Termine und Kontakte als Text; mit Binärdaten oder base64 darin gar nicht (Entscheid des Users). */
export default function CardPreview({ file }: PreviewProps) {
  return (
    <Loaded file={file} load={readCards} empty={BINARY}>
      {(cards) => {
        if (cards === 'blocked') return <p class="preview-note">{BLOCKED}</p>
        if (cards.length === 0) {
          return <p class="preview-note">In dieser Datei steht kein Termin und kein Kontakt.</p>
        }
        return (
          <>
            {file.size > TEXT_LIMIT && <CutNote file={file} />}
            <div class="preview-scroll">
              {cards.map(({ title, fields }, index) => (
                <article key={index} class="preview-card">
                  <h2>{title}</h2>
                  <dl class="preview-fields">
                    {fields.map(({ label, value }, at) => (
                      <Field key={at} label={label} value={value} />
                    ))}
                  </dl>
                </article>
              ))}
            </div>
          </>
        )
      }}
    </Loaded>
  )
}
