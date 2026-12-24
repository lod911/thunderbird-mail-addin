import { useState } from 'preact/hooks'
import { BINARY, CutNote, Loaded } from './Loaded'
import { type FileText, readText } from './read-text'
import type { PreviewProps } from './viewers'

export default function TextPreview({ file }: PreviewProps) {
  return (
    <Loaded file={file} load={readText} empty={BINARY}>
      {(text) => <PlainText file={file} text={text} />}
    </Loaded>
  )
}

function PlainText({ file, text: { text, encoding, isCut } }: { file: File; text: FileText }) {
  const [isWrapped, setWrapped] = useState(true)
  return (
    <>
      <div class="preview-tools">
        <button
          type="button"
          class={isWrapped ? 'tool active' : 'tool'}
          aria-pressed={isWrapped}
          onClick={() => setWrapped(!isWrapped)}
        >
          Zeilen umbrechen
        </button>
        <span class="preview-info">{encoding}</span>
      </div>
      {isCut && <CutNote file={file} />}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: mit den Tasten blättern */}
      <pre class={isWrapped ? 'preview-text wrapped' : 'preview-text'} tabIndex={0}>
        {text}
      </pre>
    </>
  )
}
