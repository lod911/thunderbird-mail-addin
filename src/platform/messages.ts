import type { MailHeader } from '../core/content/reply-header'

/** Kopfdaten einer Mail aus dem Postfach; für den Antwortkopf. */
export async function loadMailHeader(messageId: number): Promise<MailHeader> {
  const { author, date, recipients, ccList, subject } = await messenger.messages.get(messageId)
  return {
    author,
    date: date ? new Date(date as Date | string | number) : null,
    to: recipients ?? [],
    cc: ccList ?? [],
    subject: subject ?? '',
  }
}
