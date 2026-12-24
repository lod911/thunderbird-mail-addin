import { afterEach, describe, expect, it, vi } from 'vitest'
import { getAddonVersion } from './runtime'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('getAddonVersion', () => {
  it('liefert die Version aus dem Manifest des Add-ins', () => {
    vi.stubGlobal('messenger', { runtime: { getManifest: () => ({ version: '1.2.3' }) } })

    expect(getAddonVersion()).toBe('1.2.3')
  })
})
