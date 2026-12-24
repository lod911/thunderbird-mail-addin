import type { TargetedMouseEvent } from 'preact'
import type { App } from '../app'

/** Link, der im Browser aufgeht statt im Fenster des Editors; auch mit der mittleren Maustaste. */
export function WebLink(props: { app: App; url: string; label?: string; children: string }) {
  const { app, url, label, children } = props
  const open = (event: TargetedMouseEvent<HTMLAnchorElement>) => {
    if (event.button === 2) return
    event.preventDefault()
    app.services.openLink(url)
  }
  return (
    <a href={url} title={url} aria-label={label} onClick={open} onAuxClick={open}>
      {children}
    </a>
  )
}
