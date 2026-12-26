import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { fontStackOf } from '../../core/content/bulletproof'
import type { App } from '../app'
import { insertImages } from '../images'
import { handleEditorKey, handleMailShortcut, handleShortcut } from '../keyboard'
import { attachMouse } from '../mouse'
import { attachTabOrder } from '../tab-order'
import { AttachButton, AttachmentBar } from './AttachmentBar'
import { ContextBar } from './ContextBar'
import { useApp } from './controls'
import { Dialogs } from './dialogs'
import { EditorOverlay } from './EditorOverlay'
import { FindBar } from './FindBar'
import { HtmlView } from './HtmlView'
import { Inspector } from './Inspector'
import { MailHeader } from './MailHeader'
import { MailOptionsMenu } from './MailOptionsMenu'
import { OriginalMailView } from './OriginalMailView'
import { Palette } from './Palette'
import { PreviewPanel } from './PreviewPanel'
import type { RecipientEntry } from './recipient-entry'
import { SidePane } from './SidePane'
import { StatusBar } from './StatusBar'
import { Toolbar } from './Toolbar'

interface EditorAppProps {
  app: App
  /** Editor ist gezeichnet und nimmt Eingaben an */
  onReady?: () => void
  /** Textfeld für neue Empfänger, mit Vorschlägen aus dem Adressbuch */
  recipientEntry?: RecipientEntry
}

/** Das Editor-Fenster: Leisten, eigener Text, Original-Mail und Seitenansichten. */
export function EditorApp({ app, onReady, recipientEntry }: EditorAppProps) {
  useApp(app)
  const areaRef = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState<HTMLDivElement | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const { session, notice, view, settings, mailHeader } = app
  // Ohne Empfänger (Weiterleiten) beginnt man oben, sonst im Text
  const [startsInHeader] = useState(() => mailHeader?.hasRecipients === false)

  // Der Inhalt gehört ab hier dem Bearbeitungsbereich, nicht Preact: nur einmal setzen
  useLayoutEffect(() => {
    const area = areaRef.current
    if (!area || !page) return
    const detach = app.attach(area)
    const detachMouse = attachMouse(app, area, page)
    const onKeyDown = (event: KeyboardEvent) => {
      if (handleEditorKey(app, event)) event.preventDefault()
    }
    area.addEventListener('keydown', onKeyDown)
    // Geladene Bilder und Schriften verschieben die Griffe
    const resizeObserver = new ResizeObserver(() => app.refresh())
    resizeObserver.observe(area)
    if (!startsInHeader) area.focus()
    return () => {
      resizeObserver.disconnect()
      area.removeEventListener('keydown', onKeyDown)
      detachMouse()
      detach()
    }
  }, [app, page, startsInHeader])

  const hasHeader = Boolean(mailHeader)
  useEffect(() => {
    const root = areaRef.current?.closest<HTMLElement>('.editor')
    if (!hasHeader || !root) return
    return attachTabOrder(root, () => app.editor?.focus())
  }, [app, hasHeader, page])

  useEffect(() => {
    // «Bedienbar» = einmal gezeichnet: rAF läuft vor dem Zeichnen, setTimeout danach
    requestAnimationFrame(() => setTimeout(() => onReady?.()))
  }, [onReady])

  useEffect(() => {
    // Kürzel gelten auch, wenn der Fokus in einer Leiste oder Seitenansicht steht
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || app.view.dialog || app.view.palette) return
      const target = event.target as Element
      // Eine offene Auswahlliste schliesst der Browser mit Esc; das Fenster bleibt
      if (event.key === 'Escape' && target.matches('select')) return
      // Im Kopfbereich auch auf den Knöpfen der Empfänger: Ctrl+Z träfe sonst den Mailtext
      const isField = target.matches('input, textarea, select, .mail-header *')
      const isHandled =
        isField && !/^F\d+$/.test(event.key)
          ? handleMailShortcut(app, event)
          : handleShortcut(app, event)
      if (isHandled) event.preventDefault()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [app])

  // Was man während des Sendens änderte, stünde nicht mehr in der Mail
  const isLocked = app.purpose === 'send' && view.busy
  const wasLocked = useRef(false)
  useEffect(() => {
    if (isLocked) wasLocked.current = true
    if (isLocked || view.dialog || !wasLocked.current) return
    wasLocked.current = false
    // Die Sperre hat den Fokus weggenommen; nach einem Fehler geht es im Text weiter
    if (document.activeElement === document.body) app.editor?.focus()
  }, [app, isLocked, view.dialog])

  if (notice || !session) {
    return (
      <div class="editor">
        <div class="document">
          <p class="notice">{notice}</p>
        </div>
      </div>
    )
  }

  const original = session.originalMail ? <OriginalMailView html={session.originalMail} /> : null
  const pageClass = ['page', view.pen && `pen-${view.pen.tool}`, view.painter && 'painting']
  return (
    <div class="editor">
      {mailHeader && (
        <div inert={isLocked}>
          <MailHeader
            fields={mailHeader.fields}
            identities={mailHeader.identities}
            onChange={(patch) => mailHeader.change(patch)}
            Entry={recipientEntry}
            focusTo={startsInHeader}
            commitRef={mailHeader.commitRef}
            optionsMenu={<MailOptionsMenu app={app} options={mailHeader.fields} />}
            actions={app.attachments && <AttachButton app={app} />}
          >
            {app.attachments && <AttachmentBar app={app} />}
          </MailHeader>
        </div>
      )}
      <div inert={isLocked}>
        <Toolbar app={app} />
        <ContextBar app={app} />
      </div>
      <div class="workspace" inert={isLocked}>
        <div class="document" hidden={view.mode === 'html'}>
          {session.originalPosition === 'above' && original}
          <div
            ref={setPage}
            class={pageClass.filter(Boolean).join(' ')}
            style={{
              '--mail-font': fontStackOf(settings.font),
              '--mail-size': settings.fontSize,
              '--mail-spacing': `${settings.paragraphSpacing}px`,
              '--mail-line-height': settings.lineHeight,
            }}
          >
            {/* biome-ignore lint/a11y/useSemanticElements: Rich-Text braucht contenteditable, eine <textarea> kann keine Formatierung */}
            <div
              ref={areaRef}
              class="editing-area"
              role="textbox"
              aria-multiline="true"
              aria-label="Eigener Text"
              tabIndex={0}
              spellcheck
              contentEditable
            />
            <EditorOverlay app={app} host={page} />
          </div>
          {session.originalPosition !== 'above' && original}
        </div>
        {view.mode !== 'edit' && <HtmlView app={app} />}
        {view.preview && <PreviewPanel app={app} />}
        {view.inspector && <Inspector app={app} />}
        <SidePane app={app} />
      </div>
      {view.find && view.mode !== 'html' && (
        <div inert={isLocked}>
          <FindBar app={app} />
        </div>
      )}
      <StatusBar app={app} />
      <input
        ref={fileRef}
        class="image-file"
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(event) => {
          const input = event.currentTarget
          void insertImages(app, [...(input.files ?? [])])
          input.value = ''
        }}
      />
      {view.palette && <Palette app={app} />}
      <Dialogs key={view.dialog?.kind} app={app} />
    </div>
  )
}
