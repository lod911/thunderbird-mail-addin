import type { ComponentChildren } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { useDraggable } from './drag-dialog'

interface QuestionDialogProps {
  title: string
  text?: string
  cancelLabel: string
  onCancel: () => void
  answers: { label: string; onSelect: () => void; isPrimary?: boolean }[]
  class?: string
  /** Mehr zur Frage, z. B. eine Liste oder ein Diff */
  children?: ComponentChildren
}

/** Modale Rückfrage. «Abbrechen» steht zuerst und erhält den Fokus: Enter richtet nie Schaden an. */
export function QuestionDialog({
  title,
  text,
  cancelLabel,
  onCancel,
  answers,
  class: className = '',
  children,
}: QuestionDialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  useDraggable(ref)
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    // Im Inhalt kann etwas stehen, das den Fokus sonst zuerst bekäme
    cancelRef.current?.focus()
    // close() gibt den Fokus an das vorherige Element zurück
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={ref}
      class={`question ${className}`.trim()}
      aria-labelledby="question-title"
      aria-describedby={text ? 'question-text' : undefined}
      onCancel={(event) => {
        // Escape: Der Zustand liegt bei der aufrufenden Komponente, nicht beim <dialog>
        event.preventDefault()
        onCancel()
      }}
    >
      <h1 id="question-title">{title}</h1>
      {text && <p id="question-text">{text}</p>}
      {children}
      <div class="answers">
        <button type="button" ref={cancelRef} onClick={onCancel}>
          {cancelLabel}
        </button>
        {answers.map(({ label, onSelect, isPrimary }) => (
          <button
            key={label}
            type="button"
            class={isPrimary ? 'answer primary' : 'answer'}
            onClick={onSelect}
          >
            {label}
          </button>
        ))}
      </div>
    </dialog>
  )
}
