import nodemailer from 'nodemailer';
import { fixedWorkAssignees } from '../shared/work-assignees.mjs';
import { daysUntil, deadlineLabel, seoulToday } from '../shared/inbox-deadlines.mjs';

const missingEnvMessage = '네이버 메일 접속 정보가 설정되지 않았습니다.';
const sourceNames = { mail: '메일', notices: '공단 공지', digest: '요약 메일' };
const assigneeNames = new Map(fixedWorkAssignees.map(a => [a.id, a.name]));

const escapeHtml = value => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const missingAppUrlMessage = '앱 주소(MISO_APP_URL)가 설정되지 않았습니다.';
const sectionColors = { failure: '#c62828', overdue: '#c62828', today: '#c62828', d3: '#e65100', d7: '#f9a825', unreviewed: '#616161' };
const koreanDate = iso => (iso ? seoulToday(new Date(iso)) : null);

export function buildDigest(data, today, appUrl = '') {
  const base = String(appUrl ?? '').trim().replace(/\/+$/, '');
  const failures = data.failures ?? [], unreviewed = data.unreviewed ?? [];
  const memoSections = [
    ['overdue', '지난 마감'], ['today', '오늘 마감'], ['d3', 'D-3 이내 마감'], ['d7', 'D-7 이내 마감']
  ].map(([key, title]) => ({ key, title, rows: data[key] ?? [] }));
  if (!failures.length && !unreviewed.length && memoSections.every(s => !s.rows.length)) return null;

  const linkTo = path => (base ? `${base}/?view=${path}` : null);
  const memoLink = memo => linkTo(memo.inboxItemId ? `inbox&item=${encodeURIComponent(memo.inboxItemId)}` : 'work');
  const sections = [];
  if (failures.length) sections.push({ key: 'failure', title: '수집 실패 경고', lines: failures.map(f => ({
    text: `${sourceNames[f.source] ?? f.source}: ${f.error ?? '알 수 없는 오류'}${f.lastSuccessAt ? ` (마지막 성공 ${koreanDate(f.lastSuccessAt)})` : ' (성공한 적 없음)'}`, link: linkTo('inbox') })) });
  for (const { key, title, rows } of memoSections) {
    if (!rows.length) continue;
    sections.push({ key, title, lines: rows.map(m => ({
      text: `${m.title} · ${deadlineLabel(m.dueDate, today, m.dueKind ?? 'deadline')} · ${assigneeNames.get(m.assigneeId) ?? '담당자 미정'}`, link: memoLink(m) })) });
  }
  if (unreviewed.length) sections.push({ key: 'unreviewed', title: '미확인 받은 연락', lines: unreviewed.map(item => {
    const received = koreanDate(item.receivedAt);
    const days = received ? daysUntil(today, received) : 0;
    return { text: `${item.label ? `[${item.label}] ` : ''}${item.subject} · ${days > 0 ? `${days}일째 미확인` : '오늘 받음'}`,
      link: linkTo(`inbox&item=${encodeURIComponent(item.id)}`) };
  }) });

  const subject = `[미소] 미확인 ${unreviewed.length} · 마감 D-3 ${(data.d3 ?? []).length} · 오늘 마감 ${(data.today ?? []).length}`;
  // 자동 정리 건수는 알릴 것이 있어 보내는 메일의 맨 아래 한 줄일 뿐, 그것만으로는 보내지 않는다(위에서 이미 null).
  const autoDismissed = Number(data.autoDismissed) || 0;
  const footer = autoDismissed > 0 ? `어제 자동 정리 ${autoDismissed}건 — 고시 확인 화면의 정리됨 탭에서 볼 수 있습니다.` : '';
  const text = sections.map(s => `■ ${s.title}\n${s.lines.map(l => `- ${l.text}${l.link ? `\n  ${l.link}` : ''}`).join('\n')}`).join('\n\n')
    + (footer ? `\n\n${footer}` : '');
  const html = `<div style="font-family:sans-serif;font-size:14px;line-height:1.6">${sections.map(s =>
    `<h3 style="margin:16px 0 4px;color:${sectionColors[s.key]};border-left:4px solid ${sectionColors[s.key]};padding-left:8px">${escapeHtml(s.title)}</h3><ul style="margin:0;padding-left:18px">${s.lines.map(l =>
      `<li>${l.link ? `<a href="${escapeHtml(l.link)}">${escapeHtml(l.text)}</a>` : escapeHtml(l.text)}</li>`).join('')}</ul>`).join('')}${
    footer ? `<p style="margin:16px 0 0;color:#616161">${escapeHtml(footer)}</p>` : ''}</div>`;
  return { subject, text, html };
}

export async function sendDigest({ store, transport, now = new Date(), appUrl = process.env.MISO_APP_URL ?? '' }) {
  try {
    const today = seoulToday(now);
    const digest = buildDigest(await store.digestData(today, now), today, appUrl);
    if (digest) await transport.send(digest);
    const noAppUrl = Boolean(digest) && !String(appUrl ?? '').trim();
    await store.recordInboxRun('digest', noAppUrl ? { ok: false, error: missingAppUrlMessage } : { ok: true });
    return { sent: Boolean(digest) };
  } catch (error) {
    await store.recordInboxRun('digest', { ok: false, error: error?.message ?? String(error) }).catch(() => {});
    return { sent: false };
  }
}

export function createNaverSmtpTransport(env = process.env) {
  return {
    async send({ subject, text, html }) {
      const user = env.NAVER_MAIL_USER, pass = env.NAVER_MAIL_PASSWORD;
      if (!user || !pass) throw new Error(missingEnvMessage);
      const mailer = nodemailer.createTransport({ host: 'smtp.naver.com', port: 465, secure: true, auth: { user, pass } });
      try { await mailer.sendMail({ from: user, to: user, subject, text, html }); } finally { mailer.close(); }
    }
  };
}
