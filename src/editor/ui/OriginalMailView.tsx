import { useLayoutEffect, useRef } from 'preact/hooks'

/**
 * Zeigt die Original-Mail gesperrt und unverändert an.
 * Shadow DOM: <style>-Blöcke fremder Mails wirken sonst auf den ganzen Editor.
 */
export function OriginalMailView({ html }: { html: string }) {
  const hostRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const host = hostRef.current
    if (!host) return
    const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
    // CSP der Add-in-Seite verhindert Skripte und externe Bilder
    shadow.innerHTML = html
  }, [html])

  return <div ref={hostRef} class="original-mail" contentEditable={false} />
}
