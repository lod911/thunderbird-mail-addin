import { useMemo } from 'preact/hooks'
import { type DiffPart, diffHtml } from '../../core/html/diff-html'

/** So viele unveränderte Zeilen bleiben neben einer Änderung stehen */
const CONTEXT = 2

interface DiffViewProps {
  before: string
  after: string
  beforeLabel: string
  afterLabel: string
}

/** Unterschied zweier Mailtexte als HTML-Quelltext. Vorzeichen und Farbe sagen dasselbe. */
export function DiffView({ before, after, beforeLabel, afterLabel }: DiffViewProps) {
  const blocks = useMemo(() => diffHtml(before, after), [before, after])
  if (blocks.length === 0) {
    return <p>Der Unterschied liegt in den Daten eines eingebetteten Bildes.</p>
  }
  return (
    <>
      <ul class="diff-legend">
        <li class="removed">{beforeLabel}</li>
        <li class="added">{afterLabel}</li>
      </ul>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: Damit man mit der Tastatur scrollen kann */}
      <section class="diff" aria-label="Unterschiede" tabIndex={0}>
        {blocks.map((block, index) => {
          if (block.kind === 'changed') {
            return (
              <div key={index}>
                {block.removed.map((parts) => (
                  <ChangedLine kind="removed" parts={parts} />
                ))}
                {block.added.map((parts) => (
                  <ChangedLine kind="added" parts={parts} />
                ))}
              </div>
            )
          }
          const start = index === 0 ? 0 : CONTEXT
          const end = index === blocks.length - 1 ? 0 : CONTEXT
          return <SameLines key={index} lines={block.lines} start={start} end={end} />
        })}
      </section>
    </>
  )
}

function ChangedLine({ kind, parts }: { kind: 'removed' | 'added'; parts: DiffPart[] }) {
  const Line = kind === 'removed' ? 'del' : 'ins'
  return (
    <Line class={`line ${kind}`}>
      {parts.map(({ text, isChanged }) => (isChanged ? <mark>{text}</mark> : text))}
    </Line>
  )
}

function SameLines({ lines, start, end }: { lines: string[]; start: number; end: number }) {
  const hidden = lines.slice(start, lines.length - end)
  // Eine einzelne Zeile einzuklappen spart nichts
  if (hidden.length < 2) return <Lines lines={lines} />
  return (
    <>
      <Lines lines={lines.slice(0, start)} />
      <details>
        <summary>{hidden.length} unveränderte Zeilen</summary>
        <Lines lines={hidden} />
      </details>
      <Lines lines={end > 0 ? lines.slice(-end) : []} />
    </>
  )
}

const Lines = ({ lines }: { lines: string[] }) => (
  <>
    {lines.map((line) => (
      <div class="line">{line}</div>
    ))}
  </>
)
