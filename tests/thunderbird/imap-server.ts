// Kleiner IMAP-Server für lokale Prüfungen: hält Ordner und Mails im Speicher und versteht, was
// Thunderbird zum Anzeigen, Markieren und Verschieben braucht. Hört nur auf 127.0.0.1 und nimmt
// jede Anmeldung an.
import net from 'node:net'

const NEWLINE = '\r\n'

interface StoredMail {
  uid: number
  flags: Set<string>
  source: string
}

interface Mailbox {
  uidValidity: number
  nextUid: number
  mails: StoredMail[]
}

/**
 * Was der Server mit einem Befehl anstellt, statt ihn auszuführen und zu antworten:
 * - `refuse`: nichts tun und «NO» antworten
 * - `dropBefore`: nichts tun und die Verbindung abbrechen
 * - `dropAfter`: ausführen und die Verbindung vor der Antwort abbrechen
 * - eine Zahl: erst nach so vielen Millisekunden ausführen und antworten
 */
export type Fault = 'refuse' | 'dropBefore' | 'dropAfter' | number

export interface ImapServer {
  port: number
  /** Empfangene Befehle ohne Kennung, z. B. «UID MOVE 1:3 "Ziel"» */
  commands: string[]
  /** Legt einen Ordner mit diesen Mails an, alle ungelesen. */
  createFolder(name: string, sources?: string[]): void
  /** Betreffe im Ordner; ungelesene und gelöscht markierte tragen einen Zusatz */
  contents(name: string): string[]
  /** Gilt für die nächsten `times` Befehle dieser Art, z. B. «UID MOVE». */
  disturb(command: string, fault: Fault, times?: number): void
  /** Beendet alle noch nicht eingetretenen Störungen. */
  behave(): void
  stop(): Promise<void>
}

/** Je Verbindung: der offene Ordner und die Mails darin, wie Thunderbird sie zuletzt gemeldet bekam */
interface Session {
  mailbox: Mailbox | null
  known: number[]
}

interface Command {
  /** Mit «UID» davor, wenn es so kam */
  name: string
  args: string
}

const unquote = (text: string) => text.trim().replace(/^"(.*)"$/, '$1')

/** Muster von LIST: «*» steht für alles, «%» für alles innerhalb einer Ebene. */
function matches(pattern: string, folder: string): boolean {
  const source = pattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replaceAll('*', '.*')
    .replaceAll('%', '[^/]*')
  return new RegExp(`^${source}$`).test(folder)
}

function parseCommand(text: string): Command {
  const [, name = '', args = ''] = /^((?:UID )?\S+) ?(.*)$/is.exec(text) ?? []
  return { name: name.toUpperCase(), args }
}

/** Trennt «1:3,7 Rest» auf. */
function splitSet(args: string): [set: string, rest: string] {
  const end = args.indexOf(' ')
  return end < 0 ? [args, ''] : [args.slice(0, end), args.slice(end + 1)]
}

function isInSet(set: string, value: number, highest: number): boolean {
  return set.split(',').some((part) => {
    const [from = 0, to = from] = part
      .split(':')
      .map((bound) => (bound === '*' ? highest : Number(bound)))
    return value >= Math.min(from, to) && value <= Math.max(from, to)
  })
}

const flagsOf = ({ flags }: StoredMail) => `FLAGS (${[...flags].join(' ')})`

const headerOf = ({ source }: StoredMail) =>
  source.slice(0, source.indexOf(NEWLINE + NEWLINE) + 2 * NEWLINE.length)

const literal = (item: string, text: string) => `${item} {${text.length}}${NEWLINE}${text}`

/** Beantwortet die gewünschten Teile einer Mail; bei ausgewählten Kopfzeilen kommen alle. */
function fetchItems(mail: StoredMail, wanted: string): string {
  const items = [`UID ${mail.uid}`]
  const body = /BODY(?:\.PEEK)?\[([^\]]*)\](?:<(\d+)\.(\d+)>)?/i.exec(wanted)
  if (body && !/BODY\.PEEK/i.test(wanted)) mail.flags.add('\\Seen')
  if (/FLAGS/i.test(wanted)) items.push(flagsOf(mail))
  if (/RFC822\.SIZE/i.test(wanted)) items.push(`RFC822.SIZE ${mail.source.length}`)
  if (body) {
    const [, section = '', from, length] = body
    const text = /^HEADER/i.test(section) ? headerOf(mail) : mail.source
    const start = Number(from ?? 0)
    const part = length === undefined ? text : text.slice(start, start + Number(length))
    items.push(literal(`BODY[${section}]${from === undefined ? '' : `<${from}>`}`, part))
  }
  return `(${items.join(' ')})`
}

/**
 * @param capabilities Fähigkeiten über IMAP4rev1 hinaus. «MOVE» und «UIDPLUS» bestimmen, wie
 *   Thunderbird verschiebt; ohne sie lehnt der Server die Befehle dazu ab.
 */
export async function startImapServer(capabilities: string[]): Promise<ImapServer> {
  const mailboxes = new Map<string, Mailbox>()
  const commands: string[] = []
  const faults: { command: string; fault: Fault }[] = []
  const sockets = new Set<net.Socket>()
  const capabilityLine = ['CAPABILITY IMAP4rev1', ...capabilities].join(' ')

  const createFolder = (name: string, sources: string[] = []) => {
    mailboxes.set(name, {
      uidValidity: mailboxes.size + 1,
      nextUid: sources.length + 1,
      mails: sources.map((source, i) => ({ uid: i + 1, flags: new Set(), source })),
    })
  }
  createFolder('INBOX')

  const find = (name: string): Mailbox => {
    const mailbox = mailboxes.get(name)
    if (!mailbox) throw new Error(`[TRYCREATE] Kein Ordner ${name}`)
    return mailbox
  }

  function takeFault(command: string): Fault | undefined {
    const index = faults.findIndex((entry) => entry.command === command)
    return index < 0 ? undefined : faults.splice(index, 1)[0]?.fault
  }

  /** Kopiert mit neuen Kennungen und ergibt den Hinweis, welche Kennung zu welcher wurde. */
  function copy(mails: StoredMail[], target: Mailbox): string {
    const copies = mails.map(({ flags, source }) => ({
      uid: target.nextUid++,
      flags: new Set(flags),
      source,
    }))
    target.mails.push(...copies)
    if (!capabilities.includes('UIDPLUS') || !mails.length) return ''
    const uids = (list: StoredMail[]) => list.map(({ uid }) => uid).join(',')
    return `[COPYUID ${target.uidValidity} ${uids(mails)} ${uids(copies)}] `
  }

  function remove(mailbox: Mailbox, mails: StoredMail[]): void {
    mailbox.mails = mailbox.mails.filter((mail) => !mails.includes(mail))
  }

  /** Führt den Befehl aus und ergibt den Text nach «OK»; ein Fehler wird zu «NO». */
  function execute({ name, args }: Command, session: Session, send: (line: string) => void) {
    const opened = () => {
      if (!session.mailbox) throw new Error('Kein Ordner offen')
      return session.mailbox
    }
    const inUidSet = (set: string) => {
      const { mails, nextUid } = opened()
      return mails.filter(({ uid }) => isInSet(set, uid, nextUid - 1))
    }
    const need = (capability: string) => {
      if (!capabilities.includes(capability)) throw new Error(`${capability} fehlt`)
    }
    switch (name) {
      case 'CAPABILITY':
        send(`* ${capabilityLine}`)
        return ''
      case 'LIST':
      case 'LSUB': {
        const pattern = unquote(args.replace(/^\S+ /, ''))
        if (!pattern) send(`* ${name} (\\Noselect) "/" ""`)
        const folders = [...mailboxes.keys()]
        for (const folder of folders) {
          const hasChildren = folders.some((other) => other.startsWith(`${folder}/`))
          const flag = hasChildren ? '\\HasChildren' : '\\HasNoChildren'
          if (matches(pattern, folder)) send(`* ${name} (${flag}) "/" "${folder}"`)
        }
        return ''
      }
      case 'RENAME': {
        const [from = '', to = ''] = [...args.matchAll(/"([^"]*)"|(\S+)/g)].map(
          ([, quoted, bare]) => quoted ?? bare,
        )
        find(from)
        if (mailboxes.has(to)) throw new Error(`[ALREADYEXISTS] ${to}`)
        for (const [folder, mailbox] of [...mailboxes]) {
          if (folder !== from && !folder.startsWith(`${from}/`)) continue
          mailboxes.delete(folder)
          mailboxes.set(to + folder.slice(from.length), mailbox)
        }
        return ''
      }
      case 'STATUS': {
        const folder = unquote(args.replace(/ \(.*$/, ''))
        const { mails, nextUid, uidValidity } = find(folder)
        const unseen = mails.filter(({ flags }) => !flags.has('\\Seen')).length
        send(
          `* STATUS "${folder}" (MESSAGES ${mails.length} RECENT 0 UIDNEXT ${nextUid} UIDVALIDITY ${uidValidity} UNSEEN ${unseen})`,
        )
        return ''
      }
      case 'SELECT':
      case 'EXAMINE': {
        const mailbox = find(unquote(args.replace(/ \(.*$/, '')))
        session.mailbox = mailbox
        session.known = mailbox.mails.map(({ uid }) => uid)
        const flags = '\\Seen \\Answered \\Flagged \\Deleted \\Draft'
        send(`* FLAGS (${flags})`)
        send(`* ${mailbox.mails.length} EXISTS`)
        send('* 0 RECENT')
        send(`* OK [PERMANENTFLAGS (${flags} \\*)] `)
        send(`* OK [UIDVALIDITY ${mailbox.uidValidity}] `)
        send(`* OK [UIDNEXT ${mailbox.nextUid}] `)
        return '[READ-WRITE] '
      }
      case 'CLOSE':
        remove(
          opened(),
          opened().mails.filter(({ flags }) => flags.has('\\Deleted')),
        )
        session.mailbox = null
        return ''
      case 'UID FETCH': {
        const [set, wanted] = splitSet(args)
        for (const mail of inUidSet(set)) {
          send(`* ${session.known.indexOf(mail.uid) + 1} FETCH ${fetchItems(mail, wanted)}`)
        }
        return ''
      }
      case 'UID STORE': {
        const [set, change] = splitSet(args)
        const flags = /\((.*)\)/.exec(change)?.[1]?.split(' ').filter(Boolean) ?? []
        for (const mail of inUidSet(set)) {
          if (/^FLAGS/i.test(change)) mail.flags.clear()
          for (const flag of flags) {
            if (change.startsWith('-')) mail.flags.delete(flag)
            else mail.flags.add(flag)
          }
          send(`* ${session.known.indexOf(mail.uid) + 1} FETCH (UID ${mail.uid} ${flagsOf(mail)})`)
        }
        return ''
      }
      case 'UID COPY': {
        const [set, target] = splitSet(args)
        return copy(inUidSet(set), find(unquote(target)))
      }
      case 'UID MOVE': {
        need('MOVE')
        const [set, target] = splitSet(args)
        const mails = inUidSet(set)
        const hint = copy(mails, find(unquote(target)))
        remove(opened(), mails)
        if (hint) send(`* OK ${hint}`)
        return ''
      }
      case 'EXPUNGE':
      case 'UID EXPUNGE': {
        if (name === 'UID EXPUNGE') need('UIDPLUS')
        const affected = name === 'UID EXPUNGE' ? inUidSet(args) : opened().mails
        remove(
          opened(),
          affected.filter(({ flags }) => flags.has('\\Deleted')),
        )
        return ''
      }
      case 'LOGIN':
      case 'NOOP':
      case 'CHECK':
      case 'SUBSCRIBE':
      case 'UNSUBSCRIBE':
        return ''
      default:
        throw new Error(`Unbekannter Befehl ${name}`)
    }
  }

  /** Meldet, welche Mails im offenen Ordner seit der letzten Antwort weg oder neu sind. */
  function announceChanges(session: Session, send: (line: string) => void): void {
    if (!session.mailbox) return
    const uids = session.mailbox.mails.map(({ uid }) => uid)
    for (let i = session.known.length - 1; i >= 0; i--) {
      if (!uids.includes(session.known[i] as number)) send(`* ${i + 1} EXPUNGE`)
    }
    const kept = session.known.filter((uid) => uids.includes(uid))
    if (uids.length > kept.length) send(`* ${uids.length} EXISTS`)
    session.known = uids
  }

  async function handle(line: string, socket: net.Socket, session: Session): Promise<void> {
    const send = (text: string) => socket.write(text + NEWLINE, 'latin1')
    const [tag, text] = splitSet(line)
    const command = parseCommand(text)
    // Zugangsdaten haben im Protokoll nichts verloren, auch erfundene nicht
    commands.push(command.name === 'LOGIN' ? 'LOGIN' : text)
    if (command.name === 'LOGOUT') {
      send('* BYE')
      send(`${tag} OK`)
      socket.end()
      return
    }
    const fault = takeFault(command.name)
    if (fault === 'dropBefore') {
      socket.destroy()
      return
    }
    if (fault === 'refuse') {
      send(`${tag} NO Abgelehnt`)
      return
    }
    if (typeof fault === 'number') await new Promise((resolve) => setTimeout(resolve, fault))
    const answers: string[] = []
    try {
      const hint = execute(command, session, (answer) => answers.push(answer))
      if (fault === 'dropAfter') {
        socket.destroy()
        return
      }
      announceChanges(session, (answer) => answers.push(answer))
      answers.push(`${tag} OK ${hint}Erledigt`)
    } catch (error) {
      answers.push(`${tag} NO ${error instanceof Error ? error.message : error}`)
    }
    if (!socket.destroyed) send(answers.join(NEWLINE))
  }

  const server = net.createServer((socket) => {
    const session: Session = { mailbox: null, known: [] }
    let buffer = ''
    // Ein Befehl nach dem andern, auch wenn einer davon langsam ist
    let previous = Promise.resolve()
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => socket.destroy())
    socket.on('data', (chunk) => {
      buffer += chunk.toString('latin1')
      const lines = buffer.split(NEWLINE)
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        previous = previous.then(() =>
          socket.destroyed ? undefined : handle(line, socket, session),
        )
      }
    })
    socket.write(`* OK [${capabilityLine}] Testserver${NEWLINE}`)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (typeof address !== 'object' || !address) throw new Error('IMAP-Testserver ohne Port')
  return {
    port: address.port,
    commands,
    createFolder,
    contents: (name) =>
      find(name)
        .mails.map(({ flags, source }) => {
          const subject = /^Subject: (.*)\r$/m.exec(source)?.[1] ?? ''
          const isUnread = !flags.has('\\Seen')
          const isDeleted = flags.has('\\Deleted')
          return subject + (isUnread ? ' (ungelesen)' : '') + (isDeleted ? ' (gelöscht)' : '')
        })
        .sort(),
    disturb: (command, fault, times = 1) => {
      for (let i = 0; i < times; i++) faults.push({ command, fault })
    },
    behave: () => {
      faults.length = 0
    },
    stop: () =>
      new Promise((resolve) => {
        server.close(() => resolve())
        for (const socket of sockets) socket.destroy()
      }),
  }
}
