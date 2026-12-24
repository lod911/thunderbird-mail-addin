// S0.9 im echten Thunderbird: eine veröffentlichte Version fest installieren (ohne
// Signatur, Prüfpunkt 5) und das automatische Update über updates.json prüfen.
// Braucht Netzwerk und veröffentlichte Versionen, darum nur auf Wunsch:
//   TB_RELEASE_CHECK=1 npx vitest run --project thunderbird release-update
// Mit TB_UPDATE_FROM=1.0.0 startet die Prüfung bei dieser Version und lässt keine Zustimmung zu.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { UpdatesJson } from '../../scripts/update-manifest'
import { ADDON_ID, ARTIFACTS_DIR, type RunningThunderbird, startThunderbird } from './thunderbird'

const UPDATES_URL =
  'https://raw.githubusercontent.com/lod911/thunderbird-mail-addin-releases/main/updates.json'

/** Ausgangsversion; das Update von dort muss ohne Zustimmung zu neuen Rechten durchgehen */
const UPDATE_FROM = process.env.TB_UPDATE_FROM

interface InstalledAddon {
  version: string
  active: boolean
  temporary: boolean
}

describe.skipIf(!process.env.TB_RELEASE_CHECK)('Release und Auto-Update', () => {
  let tb: RunningThunderbird
  let updates: UpdatesJson['addons'][string]['updates']

  beforeAll(async () => {
    const response = await fetch(UPDATES_URL, { cache: 'no-store' })
    updates = ((await response.json()) as UpdatesJson).addons[ADDON_ID]?.updates ?? []
    tb = await startThunderbird({ loadDevBuild: false })
    // Nur hier mit Netzwerk: Thunderbird ruft updates.json und die .xpi von GitHub ab
    await tb.marionette.execute('Services.io.offline = false;')
  })
  afterAll(async () => {
    await tb?.stop()
  })

  const installed = () =>
    tb.marionette.execute<InstalledAddon | null>(
      `
      const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
      const addon = await AddonManager.getAddonByID(arguments[0]);
      return addon && { version: addon.version, active: addon.isActive, temporary: addon.temporarilyInstalled };
      `,
      [ADDON_ID],
    )

  it('installiert eine veröffentlichte .xpi fest und ohne Signaturfehler', async () => {
    const first = UPDATE_FROM ? updates.find(({ version }) => version === UPDATE_FROM) : updates[0]
    if (!first) throw new Error('Noch keine Version in updates.json')
    const response = await fetch(first.update_link)
    expect(response.ok).toBe(true)
    const file = path.join(ARTIFACTS_DIR, `release-${first.version}.xpi`)
    fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()))

    await tb.marionette.send('Addon:Install', { path: file, temporary: false })

    expect(await installed()).toEqual({ version: first.version, active: true, temporary: false })
  })

  it.skipIf(process.env.TB_RELEASE_CHECK === 'install')(
    'aktualisiert sich automatisch auf die neueste veröffentlichte Version',
    async () => {
      const newest = updates.at(-1)
      if (!newest || updates.length < 2) throw new Error('Es braucht mindestens zwei Versionen')

      // Wie der tägliche Hintergrund-Abgleich von Thunderbird. Nicht abwarten: Das Promise
      // umfasst auch andere Abgleiche und blieb im Test hängen; es zählt die Version danach.
      await tb.marionette.execute(`
        Services.prefs.setBoolPref('extensions.update.enabled', true);
        const { AddonManagerPrivate } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
        AddonManagerPrivate.backgroundUpdateCheck();
      `)

      // Verlangt die neue Version weitere Rechte, wartet das Update auf die Zustimmung des
      // Benutzers (Punkt am Menü ☰). Hier stimmt der Test zu.
      const acceptPermissions = () =>
        tb.marionette.execute<string[]>(`
          const { ExtensionsUI } = ChromeUtils.importESModule('resource:///modules/ExtensionsUI.sys.mjs');
          const waiting = [...ExtensionsUI.updates];
          for (const info of waiting) {
            ExtensionsUI.updates.delete(info);
            info.resolve();
          }
          return waiting.flatMap((info) => info.strings.msgs);
        `)

      await expect
        .poll(
          async () => {
            const asked = await acceptPermissions()
            if (asked.length > 0) console.info('Zustimmung zu neuen Rechten:', asked)
            if (UPDATE_FROM) expect(asked).toEqual([])
            return (await installed())?.version
          },
          { timeout: 60_000, interval: 1_000 },
        )
        .toBe(newest.version)
      expect((await installed())?.active).toBe(true)
    },
    120_000,
  )
})
