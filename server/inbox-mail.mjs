import { createHash } from 'node:crypto';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';

const maxAttachmentBytes = 15 * 1024 * 1024;
const firstRunDays = 14;
const missingEnvMessage = '네이버 메일 접속 정보가 설정되지 않았습니다.';

export function extractAddress(from) {
  const text = String(from ?? '');
  const angle = text.match(/<([^<>\s]+@[^<>\s]+)>/);
  return (angle?.[1] ?? text.match(/[^\s<>"',;]+@[^\s<>"',;]+/)?.[0] ?? '').toLowerCase();
}

export function senderMatches(address, senders) {
  const addr = extractAddress(address);
  const domain = addr.slice(addr.lastIndexOf('@'));
  if (!addr.includes('@')) return null;
  for (const sender of senders) {
    const pattern = sender.pattern.toLowerCase();
    const hit = pattern.startsWith('@') ? domain === pattern || domain.endsWith(`.${pattern.slice(1)}`) : addr === pattern;
    if (hit) return { label: sender.label };
  }
  return null;
}

const htmlToText = html => String(html ?? '')
  .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
  .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();

export async function parseMail(raw) {
  const mail = await simpleParser(raw);
  return {
    messageId: mail.messageId ?? null,
    from: mail.from?.text ?? '',
    subject: mail.subject ?? '',
    text: (mail.text ?? '').trim() || htmlToText(mail.html || ''),
    date: mail.date ?? null,
    attachments: mail.attachments ?? []
  };
}

const toItem = (parsed, label, now) => {
  const receivedAt = (parsed.date instanceof Date && !Number.isNaN(parsed.date.getTime()) ? parsed.date : now).toISOString();
  const sourceKey = parsed.messageId
    ? `mail:${parsed.messageId}`
    : `mail:${createHash('sha256').update(`${parsed.from}|${parsed.subject}|${parsed.date?.toISOString?.() ?? ''}`).digest('hex')}`;
  const attachments = parsed.attachments.map(file => {
    const content = Buffer.isBuffer(file.content) ? file.content : Buffer.alloc(0);
    const size = Number.isFinite(file.size) ? file.size : content.length;
    const tooLarge = size > maxAttachmentBytes;
    return { filename: file.filename || '첨부파일', mimeType: file.contentType || 'application/octet-stream', size,
      content: tooLarge ? null : content, skippedReason: tooLarge ? 'too_large' : null };
  });
  return { kind: 'mail', sourceKey, label, sender: parsed.from, subject: parsed.subject, bodyText: parsed.text, linkUrl: null, receivedAt, attachments };
};

export async function collectMail({ store, client, now = new Date(), limit = 30 }) {
  try {
    const senders = await store.inboxSenders();
    if (!senders.length) {
      await store.recordInboxRun('mail', { ok: true });
      return { saved: 0, remaining: false };
    }
    const { cursor } = await store.inboxRun('mail');
    const sinceDate = new Date(now.getTime() - firstRunDays * 24 * 60 * 60 * 1000);
    const batch = await client.fetchSince(cursor, sinceDate, limit);
    const items = [];
    for (const message of batch.messages) {
      let parsed;
      try { parsed = await parseMail(message.raw); } catch { continue; }
      const match = senderMatches(parsed.from, senders);
      if (match) items.push(toItem(parsed, match.label, now));
    }
    const { saved } = await store.saveCollected(items);
    await store.recordInboxRun('mail', { ok: true, cursor: batch.cursor });
    return { saved, remaining: Boolean(batch.remaining) };
  } catch (error) {
    await store.recordInboxRun('mail', { ok: false, error: error?.message ?? String(error) });
    return { saved: 0, remaining: false };
  }
}

export function createNaverImapClient(env = process.env) {
  return {
    async fetchSince(cursor, sinceDate, limit) {
      const user = env.NAVER_MAIL_USER, pass = env.NAVER_MAIL_PASSWORD;
      if (!user || !pass) throw new Error(missingEnvMessage);
      const imap = new ImapFlow({ host: 'imap.naver.com', port: 993, secure: true, auth: { user, pass }, logger: false });
      await imap.connect();
      try {
        const lock = await imap.getMailboxLock('INBOX', { readOnly: true });
        try {
          const validity = String(imap.mailbox.uidValidity);
          const [savedValidity, savedUid] = String(cursor ?? '').split(':');
          const sameMailbox = savedValidity === validity && Number(savedUid) >= 0;
          const lastSeen = sameMailbox ? Number(savedUid) : 0;
          const found = (sameMailbox ? await imap.search({ uid: `${lastSeen + 1}:*` }, { uid: true }) : await imap.search({ since: sinceDate }, { uid: true })) || [];
          const uids = found.filter(uid => uid > lastSeen).sort((a, b) => a - b);
          const taken = uids.slice(0, limit);
          const messages = [];
          for (const uid of taken) {
            const message = await imap.fetchOne(uid, { source: true }, { uid: true });
            if (message?.source) messages.push({ uid, raw: message.source });
          }
          return { messages, cursor: `${validity}:${taken.length ? taken[taken.length - 1] : lastSeen}`, remaining: uids.length > taken.length };
        } finally {
          lock.release();
        }
      } finally {
        await imap.logout().catch(() => {});
      }
    }
  };
}
