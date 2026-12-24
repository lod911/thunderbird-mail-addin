import type { TargetedKeyboardEvent } from 'preact'
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks'
import { describeMailOptions, type MailOptions, PRIORITIES } from '../../core/content/mail-options'
import type { App } from '../app'
import { Icon } from './Icon'
import './mail-options.css'

const POPOVER = 'mailOptions'

/** Menü «Optionen» im Kopfbereich. Was vom Üblichen abweicht, steht auch bei geschlossenem Menü. */
export function MailOptionsMenu({ app, options }: { app: App; options: MailOptions }) {
  const isOpen = app.view.popover === POPOVER
  const hostRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const items = () => [...(menuRef.current?.querySelectorAll<HTMLElement>('button') ?? [])]
  const deviations = describeMailOptions(options)

  useLayoutEffect(() => {
    if (!isOpen) return
    const checked = menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')
    ;(checked ?? items()[0])?.focus()
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const onMouseDown = (event: MouseEvent) => {
      if (!hostRef.current?.contains(event.target as Node)) app.update({ popover: null })
    }
    document.addEventListener('mousedown', onMouseDown, true)
    return () => document.removeEventListener('mousedown', onMouseDown, true)
  }, [app, isOpen])

  const close = () => {
    app.update({ popover: null })
    buttonRef.current?.focus()
  }

  const onKeyDown = (event: TargetedKeyboardEvent<HTMLDivElement>) => {
    const all = items()
    const index = all.indexOf(document.activeElement as HTMLElement)
    const next = {
      ArrowDown: (index + 1) % all.length,
      ArrowUp: (index - 1 + all.length) % all.length,
      Home: 0,
      End: all.length - 1,
    }[event.key]
    if (next !== undefined) all[next]?.focus()
    else if (event.key === 'Escape') close()
    else {
      // Weiter zum nächsten Feld, wie bei jedem Menü
      if (event.key === 'Tab') close()
      return
    }
    event.preventDefault()
    // Escape schlösse sonst auch das Editor-Fenster
    event.stopPropagation()
  }

  const item = (id: string, label: string, role: 'menuitemradio' | 'menuitemcheckbox') => {
    const isChecked = app.commands.get(id).isActive?.(app) === true
    return (
      // biome-ignore lint/a11y/useAriaPropsSupportedByRole: Beide Rollen kennen aria-checked
      <button
        key={id}
        type="button"
        class="menu-item"
        role={role}
        aria-checked={isChecked}
        tabIndex={-1}
        data-command={id}
        onClick={() => {
          close()
          app.run(id)
        }}
      >
        <span class="mail-option-mark">{isChecked && <Icon name="done" />}</span>
        <span class="menu-label">{label}</span>
      </button>
    )
  }

  return (
    <div class="popover-host mail-options" ref={hostRef}>
      <button
        ref={buttonRef}
        type="button"
        class={isOpen ? 'tool active' : 'tool'}
        title="Priorität, Lesebestätigung und Thunderbird-Fenster"
        aria-label={['Optionen', ...deviations].join(', ')}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={() => app.update({ popover: isOpen ? null : POPOVER })}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown') return
          event.preventDefault()
          app.update({ popover: POPOVER })
        }}
      >
        {deviations.map((text) => (
          <span key={text} class="mail-option">
            {text}
          </span>
        ))}
        <span>Optionen</span>
        <Icon name="down" />
      </button>
      {isOpen && (
        <div ref={menuRef} class="popover" role="menu" aria-label="Optionen" onKeyDown={onKeyDown}>
          {/* biome-ignore lint/a11y/useSemanticElements: Gruppe in einem Menü, kein Formular */}
          <div role="group" aria-label="Priorität">
            <div class="menu-title" aria-hidden="true">
              Priorität
            </div>
            {PRIORITIES.map(({ id, label }) => item(`mail.priority.${id}`, label, 'menuitemradio'))}
          </div>
          <hr />
          {item('mail.returnReceipt', 'Lesebestätigung anfordern', 'menuitemcheckbox')}
          <hr />
          <button
            type="button"
            class="menu-item"
            role="menuitem"
            tabIndex={-1}
            data-command="mail.thunderbirdWindow"
            onClick={() => {
              close()
              app.run('mail.thunderbirdWindow')
            }}
          >
            <span class="mail-option-mark" />
            <span class="menu-label">Im Thunderbird-Fenster weiterschreiben</span>
          </button>
        </div>
      )}
    </div>
  )
}
