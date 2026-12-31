import { render } from 'preact'
import { vi } from 'vitest'
import type { EditorSession } from '../../src/core/content/editor-session'
import { DEFAULT_SETTINGS } from '../../src/core/settings/settings'
import { App, type AppOptions, type AppServices } from '../../src/editor/app'
import { EditorApp } from '../../src/editor/ui/EditorApp'
import '../../src/editor/editor.css'
import { setContent, showSelection } from './editing'

let host: HTMLElement | null = null

export const session = (patch: Partial<EditorSession> = {}): EditorSession => ({
  ownContent: '<p>Hallo</p>',
  signature: null,
  originalMail: null,
  originalPosition: 'below',
  ...patch,
})

export function fakeServices(): AppServices {
  return {
    saveSettings: vi.fn(),
    apply: vi.fn(async () => 'applied' as const),
    closeWindow: vi.fn(),
    openLink: vi.fn(),
    loadPublishedChangelog: vi.fn(async () => []),
    openAsNewMail: vi.fn(async () => undefined),
    openSignatureEditor: vi.fn(),
    loadSignature: vi.fn(async () => '<p>Ben Muster</p>'),
    requestClipboard: vi.fn(async () => true),
    contentChanged: vi.fn(),
    discardSnapshot: vi.fn(),
  }
}

/** Ganzes Editor-Fenster mit Attrappen; `html` in der Schreibweise von `openEditor`. */
export async function openApp(html?: string, options: Partial<AppOptions> = {}) {
  closeApp()
  const services = fakeServices()
  const app = new App({
    session: session(),
    settings: DEFAULT_SETTINGS,
    services,
    version: '0.0.0',
    ...options,
  })
  host = document.createElement('div')
  host.id = 'app'
  document.body.append(host)
  render(<EditorApp app={app} />, host)
  const container = host
  if (options.session !== null && !options.notice) {
    await vi.waitFor(() => {
      if (!app.editor) throw new Error('Editor noch nicht bereit')
    })
  }
  if (html !== undefined && app.editor) {
    setContent(app.editor, html)
    // selectionchange kommt erst später; hier soll die Oberfläche gleich stimmen
    app.editor.notify()
  }
  await nextFrame()
  return {
    app,
    services,
    container,
    get root() {
      return container.querySelector('.editing-area') as HTMLElement
    },
    show: () => showSelection(container.querySelector('.editing-area') as HTMLElement),
    find: <T extends Element = HTMLElement>(selector: string) => {
      const element = container.querySelector<T>(selector)
      if (!element) throw new Error(`Nicht gefunden: ${selector}`)
      return element
    },
    cell: (index: number) =>
      container.querySelectorAll<HTMLTableCellElement>('.editing-area :is(td, th)')[
        index
      ] as HTMLTableCellElement,
  }
}

/**
 * Öffnet die Einstellungen und wartet, bis der Dialog da ist. Er wird erst beim Öffnen nachgeladen;
 * laufen viele Tests gleichzeitig, dauert das länger als die übliche Sekunde.
 */
export async function openSettings(app: App): Promise<void> {
  app.run('view.settings')
  await vi.waitFor(
    () => {
      if (!document.querySelector('.setd')) throw new Error('Einstellungen noch nicht geladen')
    },
    { timeout: 10_000 },
  )
  await nextFrame()
}

export function closeApp(): void {
  if (!host) return
  render(null, host)
  host.remove()
  host = null
}

/** Wartet, bis die Oberfläche nach einer Änderung neu gezeichnet ist. */
export const nextFrame = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve))),
  )

type Position = { x: number; y: number }

export const centerOf = (element: Element): Position => {
  const { left, top, width, height } = element.getBoundingClientRect()
  return { x: left + width / 2, y: top + height / 2 }
}

export const centerLeftOf = (element: Element, offset: number): Position => ({
  x: element.getBoundingClientRect().left + offset,
  y: centerOf(element).y,
})

function fire(type: string, { x, y }: Position, init: MouseEventInit = {}): void {
  const target = document.elementFromPoint(x, y) ?? document.body
  target.dispatchEvent(
    new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      buttons: type === 'mouseup' ? 0 : 1,
      ...init,
    }),
  )
}

/** Drückt, zieht über alle Punkte und lässt los. */
export async function drag(points: Position[], init: MouseEventInit = {}): Promise<void> {
  const [first, ...rest] = points
  const last = points.at(-1)
  if (!first || !last) return
  fire('mousedown', first, init)
  for (const point of rest) {
    fire('mousemove', point, init)
    await nextFrame()
  }
  fire('mouseup', last, init)
  await nextFrame()
}
