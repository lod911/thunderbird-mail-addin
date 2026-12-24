import { type MailFile, parseMailFile } from '../../core/attachments/eml'
import { htmlToText } from '../../core/attachments/html-to-text'
import { isProgram } from '../../core/attachments/preview-kind'
import { formatDateTime } from '../../core/content/reply-header'
import { formatBytes } from '../../core/content/send-check'
import { Loaded } from './Loaded'
import type { PreviewProps } from './viewers'

/** Der Text steht in einer Mail vorn; was danach käme, sind nur noch grosse Anhänge */
const MAIL_LIMIT = 30_000_000

async function readMail(file: File): Promise<MailFile | null> {
  const mail = parseMailFile(new Uint8Array(await file.slice(0, MAIL_LIMIT).arrayBuffer()))
  return mail && { ...mail, body: mail.isHtml ? htmlToText(mail.body) : mail.body }
}

/** Gespeicherte Mail: Kopf, reiner Text und die Namen der Anhänge. Nie HTML, nie Bilder. */
export default function MailPreview({ file }: PreviewProps) {
  return (
    <Loaded file={file} load={readMail} empty="Diese Datei enthält keine lesbare Mail.">
      {(mail) => (
        <div class="preview-scroll">
          <dl class="preview-fields">
            <Field label="Von" value={mail.from} />
            <Field label="An" value={mail.to} />
            <Field label="Cc" value={mail.cc} />
            <Field label="Datum" value={mail.date ? formatDateTime(mail.date) : ''} />
            <Field label="Betreff" value={mail.subject} />
          </dl>
          <div class="preview-mail">{mail.body.trim() || 'Diese Mail enthält keinen Text.'}</div>
          {mail.attachments.length > 0 && (
            <section class="preview-list">
              <h2>Anhänge</h2>
              <ul>
                {mail.attachments.map(({ name, size }, index) => (
                  <li key={index}>
                    {name} <span class="preview-muted">{formatBytes(size)}</span>
                    {isProgram(name) && <span class="preview-danger">Programm</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Loaded>
  )
}

export function Field({ label, value }: { label: string; value: string }) {
  if (!value) return null
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}
