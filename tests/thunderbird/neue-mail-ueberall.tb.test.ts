// S10.4 im echten Thunderbird: «Neue Mail» steht in der obersten Leiste jeder Lasche, auch nach
// einem Update bei angepasster Leiste; «Originalknöpfe ausblenden» lässt diese Leiste in Ruhe.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import {
  ADDON_DIR,
  ADDON_ID,
  ARTIFACTS_DIR,
  type RunningThunderbird,
  startThunderbird,
} from './thunderbird'

const SIMPLE = 'einfache-mail@example.com'
const NEW_MAIL = `ext-${ADDON_ID}`
const DEFAULT_SENDER = 'standard@example.com'
const POLL = { timeout: 15_000 }

const HELPERS = `
  const win = Services.wm.getMostRecentWindow('mail:3pane');
  const tabmail = win.document.getElementById('tabmail');
  const { getState, storeState } = ChromeUtils.importESModule('resource:///modules/CustomizationState.mjs');
  const shownItems = () => [...win.document.querySelectorAll('#unifiedToolbarContent > li')]
    .filter((li) => li.getClientRects().length).map((li) => li.getAttribute('item-id'));
  await waitFor(() => win.gSpacesToolbar?.isLoaded
    && win.document.querySelector('#unifiedToolbarContent > li'), 'Symbolleiste');
`

/** Ein fremdes Add-in mit einem eigenen Bereich und einer eigenen Lasche ohne Bereich */
function buildOtherAddon(): string {
  const dir = path.join(ARTIFACTS_DIR, 'fremdes-addin')
  fs.mkdirSync(dir, { recursive: true })
  const files = {
    'manifest.json': JSON.stringify({
      manifest_version: 2,
      name: 'Fremdes Add-in',
      version: '1.0',
      browser_specific_settings: { gecko: { id: 'fremd@test' } },
      background: { scripts: ['background.js'] },
    }),
    'background.js': `
      messenger.spaces.create('fremd', { url: 'bereich.html' }, { title: 'Fremder Bereich' });
      messenger.tabs.create({ url: 'lasche.html', active: false });
    `,
    'bereich.html': '<!doctype html><title>Fremder Bereich</title>',
    'lasche.html': '<!doctype html><title>Fremde Lasche</title>',
  }
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text)
  return dir
}

/** Das Add-in, wie es war, als der Knopf nur im Bereich «Mail» stand */
function buildFormerAddon(): string {
  const dir = path.join(ARTIFACTS_DIR, 'neue-mail-vorher')
  fs.cpSync(ADDON_DIR, dir, { recursive: true })
  const file = path.join(dir, 'manifest.json')
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'))
  delete manifest.action.allowed_spaces
  fs.writeFileSync(file, JSON.stringify({ ...manifest, version: '0.0.1' }))
  return dir
}

let tb: RunningThunderbird
let mail: MailClient

const run = <T>(body: string, args: unknown[] = []) => mail.chrome<T>(`${HELPERS}\n${body}`, args)

const shownItems = () => run<string[]>('return shownItems();')
const newMailButtons = async () => (await shownItems()).filter((id) => id === NEW_MAIL).length

const openSpace = (name: string) =>
  run<void>(
    `
    const space = await waitFor(() => win.gSpacesToolbar.spaces.find((s) =>
      s.name === arguments[0] || s.name.endsWith('-spacesButton-' + arguments[0])), 'Bereich');
    win.gSpacesToolbar.openSpace(tabmail, space);
    await waitFor(() => win.gSpacesToolbar.currentSpace === space, 'Wechsel in den Bereich');
    `.replaceAll('arguments[0]', JSON.stringify(name)),
  )

const openOtherTab = () =>
  run<void>(`
    const tab = await waitFor(() => tabmail.tabInfo.find((t) => t.title === 'Fremde Lasche'), 'Lasche');
    tabmail.switchToTab(tab);
    await waitFor(() => !win.gSpacesToolbar.currentSpace, 'Lasche ohne Bereich');
  `)

/** Setzt die Leiste, wie sie nach «Symbolleiste anpassen» gespeichert ist. */
const customize = (state: Record<string, string[]>) =>
  run<void>('storeState(arguments[0]);', [state])
const customized = () => run<Record<string, string[]>>('return getState();')

describe('«Neue Mail» in jeder Lasche', () => {
  beforeAll(async () => {
    tb = await startThunderbird({ extraAddons: [buildOtherAddon()] })
    mail = new MailClient(tb.marionette)
    await mail.init()
    await mail.addDefaultAccount()
    // Das Standardkonto hat einen anderen Absender als das erste Konto
    await mail.chrome(
      `
      const server = MailServices.accounts.createIncomingServer('std', 'pop2.example.com', 'pop3');
      server.loginAtStartUp = false;
      server.doBiff = false;
      const identity = MailServices.accounts.createIdentity();
      identity.fullName = 'Standard';
      identity.email = arguments[0];
      const account = MailServices.accounts.createAccount();
      account.incomingServer = server;
      account.addIdentity(identity);
      MailServices.accounts.defaultAccount = account;
      `,
      [DEFAULT_SENDER],
    )
    await mail.importMail('einfache-mail.eml', 'Testmails')
  })
  afterEach(() => mail.closeAll())
  afterAll(() => tb?.stop())

  const expectEmptyMail = async () => {
    expect(await newMailButtons()).toBe(1)
    await mail.clickNewButton()
    expect(await mail.waitForEditor()).toBe(1)
    const header = await mail.editorHeader()
    expect(header).toMatchObject({ to: [], subject: '' })
    return header
  }

  it('öffnet im Bereich «Mail» eine leere Mail', async () => {
    await openSpace('mail')
    await expectEmptyMail()
  })

  it.each(['addressbook', 'calendar', 'tasks', 'chat', 'settings', 'fremd'])(
    'öffnet im Bereich «%s» eine leere Mail mit dem Standard-Absender',
    async (space) => {
      await openSpace(space)
      expect((await expectEmptyMail())?.sender).toContain(DEFAULT_SENDER)
    },
  )

  it('öffnet in der Lasche eines anderen Add-ins eine leere Mail mit dem Standard-Absender', async () => {
    await openOtherTab()
    expect((await expectEmptyMail())?.sender).toContain(DEFAULT_SENDER)
  })

  it('lässt die oberste Leiste stehen, wenn die Originalknöpfe ausgeblendet werden', async () => {
    const originals = ['write-message', 'reply', 'reply-all', 'forward-inline']
    await openSpace('mail')
    await mail.showMail(SIMPLE)
    await customize({ mail: [...originals, NEW_MAIL] })
    const before = await mail.originalButtons()
    expect(before).toHaveLength(4)
    expect(await shownItems()).toEqual([...originals, NEW_MAIL])

    await mail.setWorkMode('editorOnly', { hideOriginalButtons: true })
    // Lesefenster und Ordnerspalte bleiben betroffen
    await expect
      .poll(() => mail.originalButtons(), POLL)
      .toEqual(['#unifiedToolbarContent [item-id="write-message"]'])
    expect(await shownItems()).toEqual([...originals, NEW_MAIL])

    await mail.setWorkMode('editorOnly', { hideOriginalButtons: false })
    await expect.poll(() => mail.originalButtons(), POLL).toEqual(before)
    expect(await shownItems()).toEqual([...originals, NEW_MAIL])
  })
})

describe('Update bei angepasster Leiste', () => {
  const install = (dir: string) =>
    tb.marionette.send('Addon:Install', { path: dir, temporary: true })
  let former: string

  beforeAll(async () => {
    former = buildFormerAddon()
    tb = await startThunderbird({ loadDevBuild: false })
    mail = new MailClient(tb.marionette)
    await mail.init()
    await install(former)
  })
  afterAll(() => tb?.stop())

  it('lässt gesetzte Knöpfe am Platz und ergänzt «Neue Mail» in anderen Bereichen einmal', async () => {
    const mailBar = ['write-message', NEW_MAIL, 'spacer', 'search-bar']
    await customize({ mail: mailBar, calendar: ['new-event', 'spacer'] })
    await openSpace('addressbook')
    expect(await newMailButtons()).toBe(0)

    await install(ADDON_DIR)

    await expect.poll(newMailButtons, POLL).toBe(1)
    const expected = { mail: mailBar, calendar: ['new-event', 'spacer', NEW_MAIL] }
    expect(await customized()).toMatchObject(expected)
    await openSpace('calendar')
    expect(await newMailButtons()).toBe(1)
    await openSpace('mail')
    expect(await newMailButtons()).toBe(1)

    await mail.restartAddon()
    expect(await customized()).toMatchObject(expected)
  })

  it('bringt einen entfernten Knopf im Bereich «Mail» nicht zurück', async () => {
    await install(former)
    await customize({ mail: ['write-message', 'search-bar'] })

    await install(ADDON_DIR)

    await openSpace('addressbook')
    await expect.poll(newMailButtons, POLL).toBe(1)
    await openSpace('mail')
    expect(await newMailButtons()).toBe(0)
    expect((await customized()).mail).toEqual(['write-message', 'search-bar'])
  })
})
