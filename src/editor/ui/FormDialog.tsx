import type { ComponentChildren } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'
import type { App } from '../app'
import { useDraggable } from './drag-dialog'

interface FormDialogProps {
  app: App
  title: string
  submitLabel?: string
  canSubmit?: boolean
  onSubmit?: () => void
  class?: string
  children: ComponentChildren
}

/** Modaler Dialog mit Formular: Enter bestätigt, Escape schliesst, der Text behält den Fokus. */
export function FormDialog({
  app,
  title,
  submitLabel,
  canSubmit = true,
  onSubmit,
  class: className = '',
  children,
}: FormDialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  useDraggable(ref)
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    dialog?.querySelector<HTMLInputElement>('[data-autofocus]')?.select()
    return () => {
      dialog?.close()
      app.editor?.focus()
    }
  }, [app])
  const close = () => {
    app.endPreview()
    app.update({ dialog: null })
  }
  return (
    <dialog
      ref={ref}
      class={`question form ${className}`}
      aria-labelledby="dialog-title"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!canSubmit) return
          close()
          onSubmit?.()
        }}
      >
        <h1 id="dialog-title">{title}</h1>
        {children}
        <div class="answers">
          <button type="button" onClick={close}>
            {onSubmit ? 'Abbrechen' : 'Schliessen'}
          </button>
          {onSubmit && (
            <button type="submit" class="primary" disabled={!canSubmit}>
              {submitLabel ?? 'OK'}
            </button>
          )}
        </div>
      </form>
    </dialog>
  )
}
