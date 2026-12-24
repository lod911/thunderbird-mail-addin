import { useEffect, useState } from 'preact/hooks'
import type { PreviewProps } from './viewers'

/** Bild eingepasst oder in voller Grösse. Als `<img>` führt auch ein SVG nichts aus. */
export default function ImagePreview({ file, name }: PreviewProps) {
  const [url, setUrl] = useState<string | null>(null)
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  const [isFull, setFull] = useState(false)
  const [hasFailed, setFailed] = useState(false)

  useEffect(() => {
    const next = URL.createObjectURL(file)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file])

  if (hasFailed) return <p class="preview-note">Dieses Bild lässt sich hier nicht anzeigen.</p>
  const zoom = (value: boolean, id: string, label: string) => (
    <button
      type="button"
      class={isFull === value ? 'tool active' : 'tool'}
      aria-pressed={isFull === value}
      data-zoom={id}
      onClick={() => setFull(value)}
    >
      {label}
    </button>
  )
  return (
    <>
      <div class="preview-tools">
        {zoom(false, 'fit', 'Einpassen')}
        {zoom(true, 'full', '100 %')}
        {size && size.width > 0 && (
          <span class="preview-info">
            {size.width} × {size.height} Pixel
          </span>
        )}
      </div>
      <div class={isFull ? 'preview-image full' : 'preview-image'}>
        {url && (
          <img
            src={url}
            alt={name}
            onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) =>
              setSize({ width, height })
            }
            onError={() => setFailed(true)}
          />
        )}
      </div>
    </>
  )
}
