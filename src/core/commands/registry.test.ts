import { describe, expect, it, vi } from 'vitest'
import { CommandRegistry } from './registry'
import { formatShortcut, normalizeShortcut, shortcutFromKey } from './shortcut'

const key = (
  name: string,
  modifiers: Partial<Record<'ctrlKey' | 'shiftKey' | 'altKey', boolean>> = {},
) => ({
  key: name,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ...modifiers,
})

describe('CommandRegistry', () => {
  it('findet Befehle über Kennung und Kürzel', () => {
    const registry = new CommandRegistry<null>()
    const run = vi.fn()
    registry.register({ id: 'bold', label: 'Fett', shortcuts: ['shift+ctrl+b'], run })

    expect(registry.forShortcut('Ctrl+Shift+B').map(({ id }) => id)).toEqual(['bold'])
    expect(registry.forShortcut('Ctrl+B')).toEqual([])
    expect(registry.run('bold', null, 'x')).toBe(true)
    expect(run).toHaveBeenCalledWith(null, 'x')
    expect(registry.all()).toHaveLength(1)
  })

  it('stellt Kürzel mit Nachrang hinten an, egal wer sich zuerst anmeldet', () => {
    const registry = new CommandRegistry<null>()
    const run = vi.fn()
    registry.register(
      { id: 'send', label: 'Senden', secondaryShortcuts: ['Ctrl+Enter'], run },
      { id: 'row', label: 'Zeile', shortcuts: ['Ctrl+Enter'], run },
    )

    expect(registry.forShortcut('Ctrl+Enter').map(({ id }) => id)).toEqual(['row', 'send'])
  })

  it('erkennt doppelte Kennungen und Kürzel', () => {
    const registry = new CommandRegistry<null>()
    registry.register({ id: 'a', label: 'A', shortcuts: ['Ctrl+A'], run: vi.fn() })

    expect(() => registry.register({ id: 'a', label: 'A', run: vi.fn() })).toThrow('doppelt')
    expect(() =>
      registry.register({ id: 'b', label: 'B', shortcuts: ['ctrl+a'], run: vi.fn() }),
    ).toThrow('a und b')
    expect(() => registry.get('c')).toThrow('c')
  })

  it('führt gesperrte Befehle nicht aus', () => {
    const registry = new CommandRegistry<null>()
    const run = vi.fn()
    registry.register({ id: 'a', label: 'A', isEnabled: () => false, run })

    expect(registry.run('a', null)).toBe(false)
    expect(run).not.toHaveBeenCalled()
  })
})

describe('Tastenkürzel', () => {
  it('liest Tastendrücke', () => {
    expect(shortcutFromKey(key('b', { ctrlKey: true }))).toBe('Ctrl+B')
    expect(shortcutFromKey(key('P', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+P')
    expect(shortcutFromKey(key(' ', { ctrlKey: true }))).toBe('Ctrl+Space')
    expect(shortcutFromKey(key('Control', { ctrlKey: true }))).toBeNull()
  })

  it('vereinheitlicht und zeigt sie deutsch an', () => {
    expect(normalizeShortcut('shift + ctrl + alt + x')).toBe('Ctrl+Alt+Shift+X')
    expect(formatShortcut('Ctrl+Shift+Space')).toBe('Ctrl+Umschalt+Leertaste')
  })
})
