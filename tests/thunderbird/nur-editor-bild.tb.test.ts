// S7.14 im echten Thunderbird: Ein zugeschnittenes Bild kommt nur als Ausschnitt in die gesendete
// Mail, und das Original bleibt draussen.
import { afterAll, beforeAll, expect, it } from 'vitest'
import { MailClient } from './mail-client'
import { type SmtpServer, startSmtpServer } from './smtp-server'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let tb: RunningThunderbird
let mail: MailClient
let smtp: SmtpServer

beforeAll(async () => {
  smtp = await startSmtpServer()
  tb = await startThunderbird()
  mail = new MailClient(tb.marionette)
  await mail.init()
  await mail.importMail('einfache-mail.eml', 'Testmails')
  await mail.useSmtpServer(smtp.port)
  await mail.setWorkMode('editorOnly')
})
afterAll(async () => {
  await tb?.stop()
  await smtp?.stop()
})

/** Breite und Höhe aus dem Kopf einer PNG-Datei */
function pngSize(base64: string): [number, number] {
  const bytes = Buffer.from(base64.replace(/\s+/g, ''), 'base64')
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
}

it('sendet nur den Ausschnitt eines zugeschnittenen Bilds', async () => {
  await mail.showMail('einfache-mail@example.com')
  await mail.respondFromHeader('Antworten')
  expect(await mail.waitForEditor()).toBe(1)

  // 40×20 Bildpunkte: links rot, rechts blau
  const image = await mail.editorPage<string>(`
    const canvas = content.document.createElement('canvas');
    canvas.width = 40;
    canvas.height = 20;
    const context = canvas.getContext('2d');
    context.fillStyle = '#ff0000';
    context.fillRect(0, 0, 20, 20);
    context.fillStyle = '#0000ff';
    context.fillRect(20, 0, 20, 20);
    return canvas.toDataURL('image/png');
  `)
  await mail.setEditorHtml(`<p>Ausschnitt:</p><p><img src="${image}" style="width: 80px"></p>`)
  await mail.runCommand('HTML-Ansicht ein/aus')

  // Bild anklicken, zuschneiden: linke Kante mit der Tastatur bis zur Mitte, Enter
  await mail.editorPage(`
    const image = content.document.querySelector('.editing-area img');
    const box = image.getBoundingClientRect();
    image.dispatchEvent(new content.MouseEvent('mousedown', {
      bubbles: true, button: 0, clientX: box.left + 5, clientY: box.top + 5,
    }));
    await new Promise((r) => setTimeout(r, 300));
  `)
  await mail.runCommand('Bild: Zuschneiden')
  const size = await mail.editorPage<number[]>(`
    const doc = content.document;
    const press = (target, key, shiftKey = false) =>
      target.dispatchEvent(new content.KeyboardEvent('keydown', { key, shiftKey, bubbles: true }));
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    for (let i = 0; i < 50 && !doc.querySelector('.crop-handle.w'); i++) await wait(100);
    const handle = doc.querySelector('.crop-handle.w');
    for (let i = 0; i < 4; i++) {
      press(handle, 'ArrowRight', true);
      await wait(50);
    }
    const image = doc.querySelector('.editing-area img');
    const before = image.src;
    press(doc.activeElement ?? doc.body, 'Enter');
    for (let i = 0; i < 50 && image.src === before; i++) await wait(100);
    await image.decode();
    return [image.naturalWidth, image.naturalHeight, parseFloat(image.style.width)];
  `)
  expect(size).toEqual([20, 20, 40])

  const before = smtp.received.length
  expect(await mail.clickSend()).toBeNull()
  expect(smtp.received).toHaveLength(before + 1)

  const source = smtp.received.at(-1) ?? ''
  const parts = [
    ...source.matchAll(/Content-Type: image\/png[\s\S]*?\r?\n\r?\n([A-Za-z0-9+/=\r\n]+)/gi),
  ]
  expect(parts).toHaveLength(1)
  expect(pngSize(parts[0]?.[1] ?? '')).toEqual([20, 20])
  expect(source).not.toMatch(/data:image/i)
})
