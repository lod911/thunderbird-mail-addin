import { expect, it } from 'vitest'
import { createCommands } from './commands'
import { EDITOR_MENU } from './context-menu'

it('verweist nur auf Befehle, die es gibt', () => {
  const ids = createCommands()
    .all()
    .map(({ id }) => id)
  for (const { id } of EDITOR_MENU) expect(ids).toContain(id)
})
