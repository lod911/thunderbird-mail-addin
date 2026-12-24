import { useEffect, useRef } from 'preact/hooks'
import type { CheckFinding } from '../core/content/send-check'
import { CheckFindingList } from '../editor/ui/CheckFindingList'

interface SendCheckViewProps {
  findings: readonly CheckFinding[]
  onAnswer: (send: boolean) => void
}

/** Rückfrage vor dem Senden. Enter und Escape führen zurück zur Mail, nie zum Senden. */
export function SendCheckView({ findings, onAnswer }: SendCheckViewProps) {
  const backRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    backRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onAnswer(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onAnswer])

  return (
    <main class="question send-check">
      <h1>Diese Mail kommt vielleicht nicht gut an</h1>
      <CheckFindingList findings={findings} />
      <div class="answers">
        <button type="button" class="answer" onClick={() => onAnswer(true)}>
          Trotzdem senden
        </button>
        <button type="button" class="answer primary" ref={backRef} onClick={() => onAnswer(false)}>
          Zurück zur Mail
        </button>
      </div>
    </main>
  )
}
