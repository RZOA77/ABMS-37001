// Outgoing email, behind one small interface so the provider (still TBC, ARCHITECTURE §1)
// can be added without touching callers. Emails never carry case content, declaration
// detail or whistleblower identity: a short message and a link.
import '@tanstack/react-start/server-only'

export type Mail = { to: string; subject: string; text: string }
export type Mailer = (mail: Mail) => Promise<void>

/** Local development only (env.ts refuses it in production): prints the mail, link included. */
export const consoleMailer: Mailer = async (mail) => {
  console.info(`[mail] to=${mail.to} subject=${JSON.stringify(mail.subject)}\n${mail.text}`)
}

/** No provider configured: send nothing, and say so in the log without the address or link. */
export const noMailer: Mailer = async () => {
  console.error('[mail] not sent: no mail provider is configured (MAIL_TRANSPORT=none)')
}

/** Kept in memory, for tests. */
export function memoryMailer() {
  const sent: Mail[] = []
  const mailer: Mailer = async (mail) => {
    sent.push(mail)
  }
  return { sent, mailer }
}

export function mailerFor(transport: 'console' | 'none'): Mailer {
  return transport === 'console' ? consoleMailer : noMailer
}
