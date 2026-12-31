// Die echte Maus für die Tests im Browser.
import { userEvent } from 'vitest/browser'

/**
 * Fährt mit der echten Maus über das Element, sodass `:hover` gilt. Die Bewegung wird dem Element
 * auch dann gemeldet, wenn die Maus schon dort stand.
 */
export async function hoverOver(element: Element): Promise<void> {
  await userEvent.hover(element)
  element.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }))
}

/** Die echte Maus zurück in die Ecke, wo sie beim Start steht */
export async function mouseAway(): Promise<void> {
  await userEvent.hover(document.documentElement, { position: { x: 0, y: 0 } })
}
