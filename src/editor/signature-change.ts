import { findComposeSignature, replaceSignatureBelow } from '../core/content/compose-signature'
import type { Editor } from '../editor-module/editor'
import type { App } from './app'

/**
 * Nach einem Absenderwechsel: übernimmt die Signatur, die Thunderbird in `mailHtml` gesetzt hat.
 * Der übrige eigene Text bleibt, wie er im Editor steht.
 */
export function adoptSignature(app: App, mailHtml: string): void {
  // Sonst schriebe die HTML-Ansicht danach ihren Stand mit der alten Signatur zurück
  app.flushInput?.()
  const { editor, session } = app
  if (!editor || !session) return
  const signature = findComposeSignature(mailHtml)
  const isBelow = session.originalPosition === 'below' && signature?.isBelowOriginal === true
  if (session.originalPosition === 'below' && session.originalMail) {
    session.originalMail = replaceSignatureBelow(
      session.originalMail,
      isBelow ? signature.html : null,
    )
  }
  replaceOwnSignature(editor, signature && !isBelow ? signature.html : null)
  app.refresh()
}

function replaceOwnSignature(editor: Editor, html: string | null): void {
  editor.endPreview()
  const existing = [...editor.root.querySelectorAll('.moz-signature')]
    .filter((element) => !element.closest('blockquote, table'))
    .at(-1)
  const next = html ? elementFrom(html) : null
  if (existing ? next?.isEqualNode(existing) : !next) return
  // Nicht über `editor.run`: Das holte den Fokus aus dem Kopfbereich in den Text. In Gecko tut
  // das auch, wer die Markierung im Text setzt.
  const hasFocus = editor.root.contains(document.activeElement)
  editor.history.seal()
  editor.area.transact('changeSender', (edit) => {
    if (!hasFocus) edit.selection = null
    if (next) edit.insertNode(next, existing?.parentNode ?? edit.root, existing ?? null)
    if (existing) edit.removeNode(existing)
  })
  editor.history.seal()
}

function elementFrom(html: string): Element | null {
  const template = document.createElement('template')
  template.innerHTML = html
  const element = template.content.firstElementChild
  element?.remove()
  return element && document.adoptNode(element)
}
