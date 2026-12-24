// Kleinster SMTP-Server für lokale Prüfungen: nimmt jede Mail an und behält sie im Speicher.
// Hört nur auf 127.0.0.1, leitet nichts weiter.
import net from 'node:net'

export interface SmtpServer {
  port: number
  received: string[]
  /** Empfänger je angenommener Mail laut Umschlag; nur dort steht Bcc */
  envelopes: string[][]
  /** Lehnt Mails nach der Übertragung ab, wie ein Server mit Inhaltsprüfung */
  rejectMails(reject: boolean): void
  stop(): Promise<void>
}

export async function startSmtpServer(): Promise<SmtpServer> {
  const received: string[] = []
  const envelopes: string[][] = []
  let isRejecting = false
  const server = net.createServer((socket) => {
    let recipients: string[] = []
    let buffer = ''
    let isData = false
    const reply = (line: string) => socket.write(`${line}\r\n`)
    socket.on('error', () => socket.destroy())
    socket.on('data', (chunk) => {
      buffer += chunk.toString('latin1')
      for (;;) {
        const end = buffer.indexOf(isData ? '\r\n.\r\n' : '\r\n')
        if (end < 0) return
        const text = buffer.slice(0, end)
        buffer = buffer.slice(end + (isData ? 5 : 2))
        if (isData) {
          isData = false
          if (isRejecting) reply('554 Abgelehnt')
          else {
            received.push(text)
            envelopes.push(recipients)
            reply('250 OK')
          }
        } else if (/^MAIL FROM/i.test(text)) {
          recipients = []
          reply('250 OK')
        } else if (/^RCPT TO/i.test(text)) {
          recipients.push(/<(.*)>/.exec(text)?.[1] ?? text)
          reply('250 OK')
        } else if (/^DATA/i.test(text)) {
          isData = true
          reply('354 Weiter')
        } else if (/^QUIT/i.test(text)) {
          reply('221 Ende')
          socket.end()
        } else reply('250 OK')
      }
    })
    reply('220 localhost Testserver')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (typeof address !== 'object' || !address) throw new Error('SMTP-Testserver ohne Port')
  return {
    port: address.port,
    received,
    envelopes,
    rejectMails: (reject) => {
      isRejecting = reject
    },
    stop: () => new Promise((resolve) => server.close(() => resolve())),
  }
}
