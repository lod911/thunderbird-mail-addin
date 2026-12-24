import type { CheckFinding } from '../../core/content/send-check'

/** Funde der Senden-Prüfung; schwere sind rot. */
export function CheckFindingList({ findings }: { findings: readonly CheckFinding[] }) {
  return (
    <ul class="check-findings">
      {findings.map(({ severity, text }) => (
        <li key={text} class={severity}>
          {text}
        </li>
      ))}
    </ul>
  )
}
