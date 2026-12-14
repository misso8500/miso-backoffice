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
    // 표시 이름 안에 주소를 넣어 발신처 검사를 속이지 못하게, 실제 주소(value[0].address)로 검사한다.
    fromAddress: mail.from?.value?.[0]?.address ?? '',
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

const unreadableItem = (sourceKey, now) => ({ kind: 'mail', sourceKey, label: '확인 필요', sender: '(알 수 없음)', subject: '(읽지 못한 메일)',
  bodyText: '이 메일을 읽지 못했습니다. 공용 네이버 메일함을 직접 열어 확인해 주세요.', linkUrl: null, receivedAt: now.toISOString(), attachments: [] });

// client.fetchSince resolves { messages: { uid, raw }[], cursor, remaining, uidValidity? }.
// uidValidity (string) keys the placeholder item saved for a mail that cannot be parsed.
export async function collectMail({ store, client, now = new Date(), limit = 30, parse = parseMail }) {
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
      try { parsed = await parse(message.raw); } catch {
        const validity = batch.uidValidity ?? String(batch.cursor ?? '').split(':')[0];
        items.push(unreadableItem(`mail:uid:${validity}:${message.uid}`, now));
        continue;
      }
      const match = senderMatches(parsed.fromAddress || parsed.from, senders);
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
      imap.on('error', () => {}); // a socket/TLS error rejects the pending command; without a listener Node would crash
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
          const remaining = uids.length > taken.length;
          const lastTaken = taken.length ? taken[taken.length - 1] : lastSeen;
          // when nothing is left, skip past everything already in the mailbox so an empty window never re-scans from uid 1
          const lastUid = remaining ? lastTaken : Math.max(lastTaken, Number(imap.mailbox.uidNext) - 1 || 0);
          return { messages, cursor: `${validity}:${lastUid}`, remaining, uidValidity: validity };
        } finally {
          lock.release();
        }
      } finally {
        await imap.logout().catch(() => {});
      }
    }
  };
}
