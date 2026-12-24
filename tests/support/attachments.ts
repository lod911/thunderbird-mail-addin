import { vi } from 'vitest'
import { DEFAULT_MAIL_OPTIONS } from '../../src/core/content/mail-options'
import type { AppOptions } from '../../src/editor/app'
import { AttachmentState } from '../../src/editor/attachment-state'
import { createInOrder } from '../../src/editor/in-order'
import { MailHeaderState } from '../../src/editor/mail-header-state'
import type { Attachment } from '../../src/platform/attachments'
import { openApp } from './app'

/** Knopf eines Anhangs in der Anhangliste */
export const attachmentEntry = (name: string): HTMLButtonElement => {
  const entry = document.querySelector<HTMLButtonElement>(`.attachment-open[aria-label^="${name}"]`)
  if (!entry) throw new Error(`Kein Anhang ${name}`)
  return entry
}

/** Editor in der Arbeitsweise «Nur Editor», mit diesen Dateien im Verfassen-Fenster. */
export async function openWithFiles(files: File[], options: Partial<AppOptions> = {}) {
  let nextId = 1
  const inCompose = files.map((file) => ({ id: nextId++, file }))
  const describeEntry = ({ id, file }: { id: number; file: File }): Attachment => ({
    id,
    name: file.name,
    size: file.size,
  })
  const port = {
    list: vi.fn(async () => inCompose.map(describeEntry)),
    add: vi.fn(async (file: File) => {
      const added = { id: nextId++, file }
      inCompose.push(added)
      return describeEntry(added)
    }),
    remove: vi.fn(async (id: number) => {
      const index = inCompose.findIndex((entry) => entry.id === id)
      if (index >= 0) inCompose.splice(index, 1)
    }),
    load: vi.fn(async (id: number) => {
      const found = inCompose.find((entry) => entry.id === id)
      if (!found) throw new Error('Anhang fehlt')
      return found.file
    }),
  }
  const attachments = new AttachmentState(inCompose.map(describeEntry), port)
  const mailHeader = new MailHeaderState({
    fields: {
      identityId: 'id1',
      to: [{ kind: 'address', name: '', email: 'anna@example.com' }],
      cc: [],
      bcc: [],
      subject: 'Offerte',
      ...DEFAULT_MAIL_OPTIONS,
    },
    identities: [{ id: 'id1', label: 'Ben <ben@example.com>' }],
    port: {
      write: async () => undefined,
      switchSender: vi.fn(),
      hasNewsgroups: async () => false,
    },
    inOrder: createInOrder(),
  })
  const opened = await openApp('<p>Hallo|</p>', {
    purpose: 'send',
    mailHeader,
    attachments,
    ...options,
  })
  return { ...opened, port, attachments }
}
