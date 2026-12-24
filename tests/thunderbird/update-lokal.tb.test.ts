// Vor dem Veröffentlichen: Update von der letzten veröffentlichten Version (`FROM`) auf die eben
// gepackte .xpi, ohne Release. Lädt jene einmal von GitHub, darum nur auf Wunsch:
//   npm run pack-xpi && TB_UPDATE_LOCAL=1 npx vitest run --project thunderbird update-lokal
// Ob Thunderbird beim automatischen Update nach Rechten fragt, entscheidet allein das Manifest;
// darum vergleicht der Test die Rechte beider Versionen.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { UpdatesJson } from '../../scripts/update-manifest'
import { MailClient } from './mail-client'
import { ADDON_ID, ARTIFACTS_DIR, type RunningThunderbird, startThunderbird } from './thunderbird'

const UPDATES_URL =
  'https://raw.githubusercontent.com/lod911/thunderbird-mail-addin-releases/main/updates.json'
const FROM = '2.2.1'
const VERSION = JSON.parse(fs.readFileSync('package.json', 'utf8')).version as string

describe.skipIf(!process.env.TB_UPDATE_LOCAL)(`Update von ${FROM} auf ${VERSION}`, () => {
  let tb: RunningThunderbird
  let mail: MailClient

  beforeAll(async () => {
    const response = await fetch(UPDATES_URL, { cache: 'no-store' })
    const updates = ((await response.json()) as UpdatesJson).addons[ADDON_ID]?.updates ?? []
    const from = updates.find(({ version }) => version === FROM)
    if (!from) throw new Error(`${FROM} ist nicht veröffentlicht`)
    const file = path.join(ARTIFACTS_DIR, `release-${FROM}.xpi`)
    if (!fs.existsSync(file)) {
      const xpi = await fetch(from.update_link)
      fs.writeFileSync(file, Buffer.from(await xpi.arrayBuffer()))
    }
    tb = await startThunderbird({ loadDevBuild: false })
    mail = new MailClient(tb.marionette)
    await tb.marionette.send('Addon:Install', { path: file, temporary: false })
    await mail.init()
    await mail.addDefaultAccount()
    await mail.importMail('einfache-mail.eml', 'Testmails')
  })
  afterAll(async () => {
    await tb?.stop()
  })

  const installed = () =>
    mail.chrome<{ version: string; active: boolean } | null>(
      `
      const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
      const addon = await AddonManager.getAddonByID(arguments[0]);
      return addon && { version: addon.version, active: addon.isActive };
      `,
      [ADDON_ID],
    )
  /** Pflicht-Rechte im Manifest der eingebauten Version */
  const permissions = () =>
    mail.chrome<{ required: string[]; hosts: string[]; experiments: boolean }>(`
      const { extension } = WebExtensionPolicy.getByID('${ADDON_ID}');
      const { permissions = [], host_permissions = [], experiment_apis } = extension.manifest;
      return {
        required: [...permissions].sort(),
        hosts: [...host_permissions],
        experiments: Boolean(experiment_apis),
      };
    `)
  const storedSettings = () =>
    mail.chrome<Record<string, unknown>>(`
      const { extension } = WebExtensionPolicy.getByID('${ADDON_ID}');
      const { ExtensionStorageIDB } = ChromeUtils.importESModule('resource://gre/modules/ExtensionStorageIDB.sys.mjs');
      const db = await ExtensionStorageIDB.open(ExtensionStorageIDB.getStoragePrincipal(extension));
      return (await db.get('settings')).settings ?? {};
    `)

  it('behält die Einstellungen und schreibt danach im Editor, ohne Neustart', async () => {
    expect(await installed()).toEqual({ version: FROM, active: true })
    const before = await permissions()
    await mail.chrome(`
      const { extension } = WebExtensionPolicy.getByID('${ADDON_ID}');
      const { ExtensionStorageIDB } = ChromeUtils.importESModule('resource://gre/modules/ExtensionStorageIDB.sys.mjs');
      const db = await ExtensionStorageIDB.open(ExtensionStorageIDB.getStoragePrincipal(extension));
      await db.set({ settings: { font: 'Verdana', fontSize: '11pt' } });
    `)

    // npm run pack-xpi legt sie eine Ebene höher ab
    const file = path.join(ARTIFACTS_DIR, '..', `thunderbird-mail-addin-${VERSION}.xpi`)
    expect(fs.existsSync(file)).toBe(true)
    await tb.marionette.send('Addon:Install', { path: file, temporary: false })

    await expect.poll(installed, { timeout: 20_000 }).toEqual({ version: VERSION, active: true })
    // Keine neuen Rechte: Das Update installiert sich ohne Rückfrage
    expect(await permissions()).toEqual(before)
    expect(await storedSettings()).toMatchObject({ font: 'Verdana', fontSize: '11pt' })
    await expect
      .poll(() =>
        mail.chrome<boolean | null>(
          `return Services.prefs.getBoolPref('extensions.mail-addin.editorOnly', null)`,
        ),
      )
      .toBe(true)

    await mail.watchCompose()
    await mail.showMail('einfache-mail@example.com')
    await mail.pressCtrlInMain('r')
    expect(await mail.waitForEditor()).toBe(1)
    expect(await mail.composeWasVisible()).toBe(false)
    expect(await mail.originalButtons()).toContain('#folderPaneWriteMessage')
    expect((await mail.responseButtons())[0]?.labels).toEqual([
      'Antworten',
      'Allen antworten',
      'Weiterleiten',
    ])
  })
})
