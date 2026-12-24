import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useReducer, useRef } from 'preact/hooks'
import { shortcutsOf } from '../../core/commands/registry'
import { formatShortcut } from '../../core/commands/shortcut'
import type { App } from '../app'
import { Icon } from './Icon'

/** Zeichnet neu, wenn sich der Editor oder die Ansicht ändert (höchstens einmal pro Bild). */
export function useApp(app: App): App {
  const [, redraw] = useReducer((count: number) => count + 1, 0)
  useEffect(() => {
    let frame = 0
    const unsubscribe = app.subscribe(() => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        redraw(undefined)
      })
    })
    redraw(undefined)
    return () => {
      unsubscribe()
      cancelAnimationFrame(frame)
    }
  }, [app])
  return app
}

/** Knöpfe nehmen dem Text nicht den Fokus: Die Markierung bleibt sichtbar. */
export const keepFocus = (event: MouseEvent) => {
  const target = event.target as Element
  if (!target.closest('input, select, textarea')) event.preventDefault()
}

export function tooltipOf(app: App, id: string): string {
  const command = app.commands.get(id)
  const [shortcut] = shortcutsOf(command)
  return shortcut ? `${command.label} (${formatShortcut(shortcut)})` : command.label
}

interface CommandButtonProps {
  app: App
  id: string
  argument?: string
  /** Beschriftung neben oder statt dem Symbol */
  text?: string
  onDblClick?: () => void
}

export function CommandButton({ app, id, argument, text, onDblClick }: CommandButtonProps) {
  const command = app.commands.get(id)
  const isEnabled = app.editor !== null && (command.isEnabled?.(app) ?? true)
  const isActive = isEnabled && command.isActive?.(app) === true
  const canPreview = isEnabled && command.preview !== undefined
  return (
    <button
      type="button"
      class={isActive ? 'tool active' : 'tool'}
      data-command={id}
      title={tooltipOf(app, id)}
      aria-label={command.label}
      aria-pressed={command.isActive ? isActive : undefined}
      disabled={!isEnabled}
      onMouseDown={keepFocus}
      onMouseEnter={canPreview ? () => app.preview(id, argument) : undefined}
      onMouseLeave={canPreview ? () => app.endPreview() : undefined}
      onClick={() => app.run(id, argument)}
      onDblClick={onDblClick}
    >
      {command.icon && <Icon name={command.icon} />}
      {text && <span>{text}</span>}
    </button>
  )
}

interface PopoverProps {
  app: App
  id: string
  title: string
  icon?: string
  text?: ComponentChildren
  disabled?: boolean
  /** Nur der Pfeil (rechte Hälfte eines geteilten Knopfs) */
  isArrow?: boolean
  class?: string
  children: () => ComponentChildren
}

/** Aufklapp-Menü; höchstens eines ist offen. Escape und Klick daneben schliessen es. */
export function Popover({
  app,
  id,
  title,
  icon,
  text,
  disabled,
  isArrow,
  class: className = '',
  children,
}: PopoverProps) {
  const isOpen = app.view.popover === id
  const hostRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!isOpen || !panel) return
    // Nicht über den rechten Fensterrand hinaus
    panel.style.left = '0px'
    const overflow = panel.getBoundingClientRect().right - (innerWidth - 8)
    if (overflow > 0) panel.style.left = `${-overflow}px`
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const close = () => {
      app.endPreview()
      app.update({ popover: null })
    }
    const onMouseDown = (event: MouseEvent) => {
      if (!hostRef.current?.contains(event.target as Node)) close()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      close()
      app.editor?.focus()
    }
    document.addEventListener('mousedown', onMouseDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('mousedown', onMouseDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [app, isOpen])

  return (
    <div class={`popover-host ${className}`} ref={hostRef}>
      <button
        type="button"
        class={`tool${isArrow ? ' arrow' : ''}${isOpen ? ' active' : ''}`}
        title={title}
        aria-label={title}
        aria-haspopup="true"
        aria-expanded={isOpen}
        disabled={disabled}
        onMouseDown={keepFocus}
        onClick={() => app.update({ popover: isOpen ? null : id })}
      >
        {icon && <Icon name={icon} />}
        {text && <span class="tool-text">{text}</span>}
        <Icon name="down" />
      </button>
      {isOpen && (
        // biome-ignore lint/a11y/noStaticElementInteractions: Nur damit der Text die Markierung behält
        <div class="popover" ref={panelRef} onMouseDown={keepFocus}>
          {children()}
        </div>
      )}
    </div>
  )
}

/** Eintrag in einem Aufklapp-Menü. */
export function MenuItem({
  app,
  id,
  argument,
  label,
  children,
}: {
  app: App
  id: string
  argument?: string
  label?: string
  children?: ComponentChildren
}) {
  const command = app.commands.get(id)
  const isEnabled = command.isEnabled?.(app) ?? true
  const [shortcut] = shortcutsOf(command)
  const canPreview = isEnabled && command.preview !== undefined
  return (
    <button
      type="button"
      class={command.isActive?.(app) ? 'menu-item active' : 'menu-item'}
      data-command={id}
      disabled={!isEnabled}
      onMouseEnter={canPreview ? () => app.preview(id, argument) : undefined}
      onMouseLeave={canPreview ? () => app.endPreview() : undefined}
      onClick={() => {
        app.update({ popover: null })
        app.run(id, argument)
      }}
    >
      {children ?? (
        <>
          <Icon name={command.icon ?? ''} />
          <span class="menu-label">{label ?? command.label}</span>
        </>
      )}
      {shortcut && <kbd>{formatShortcut(shortcut)}</kbd>}
    </button>
  )
}
