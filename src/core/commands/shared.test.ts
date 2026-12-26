import { describe, expect, it } from 'vitest'
import { parseSiblingCommands } from '../../linus-common/commands'
import { isSharedCommand, SHARED_COMMANDS } from './shared'

describe('Befehle, die Linus-Mail den anderen Linus-Add-ins anbietet', () => {
  it('bietet «Neue Mail im Linus-Editor» an', () => {
    expect(SHARED_COMMANDS.map(({ id, title }) => [id, title])).toEqual([
      ['new-mail', 'Neue Mail im Linus-Editor'],
    ])
  })

  it('besteht die Prüfung, mit der die anderen Add-ins die Antwort lesen', () => {
    const parsed = parseSiblingCommands('mail-addin@lod911', {
      name: 'Linus-Editor',
      commands: SHARED_COMMANDS,
    })

    expect(parsed?.commands).toEqual(SHARED_COMMANDS)
  })

  it('erkennt nur angemeldete Kennungen', () => {
    expect(isSharedCommand('new-mail')).toBe(true)
    expect(isSharedCommand('delete-all')).toBe(false)
    expect(isSharedCommand(undefined)).toBe(false)
  })
})
