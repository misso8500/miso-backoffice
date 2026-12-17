import { workError } from './work-tasks.mjs';

// 장기요양정보시스템(기관 로그인 화면)의 공지는 서버가 읽을 수 없다. 로그인한 사람이 그 화면에서
// "고시 확인으로 보내기" 버튼(북마크)을 누르면 목록의 구분·제목·날짜·글 번호가 넘어와 여기서 고시 확인 연락이 된다.
// 이어서 그 화면이 글마다 본문과 첨부를 대신 받아 보내면(아직 본문이 없는 글만) 본문을 채우고 첨부를 붙인다.
// 인증서·세션은 넘어오지 않는다. 글 주소도 없다(정보시스템 화면은 글마다 주소가 없다).

export const portalSender = '장기요양정보시스템';
export const portalPending = '장기요양정보시스템에 로그인해 공지사항에서 원문을 확인합니다.';
/** Vercel takes about 4.5MB per request, so one file is sent per request and bigger ones are listed but not stored. */
export const portalFileLimit = 4 * 1024 * 1024;
const maxRows = 200;
const keepDays = 60;
// 스마트장기요양 앱·전송 장애로 공단이 '오류 지정'해 주는 날, 포털 중단 안내 — 태그 누락 소명에 쓰이니 따로 이름표를 붙인다.
const errorDay = /오류\s*지정|지정\s*일|오류\s*일|장애|일시\s*중단|전송\s*오류/;
const mimeTypes = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp',
  hwp: 'application/x-hwp', hwpx: 'application/hwp+zip', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', zip: 'application/zip', txt: 'text/plain' };

const clean = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const boardId = value => { const text = clean(value, 20); return /^[A-Za-z0-9_-]+$/.test(text) ? text : ''; };
const validDate = date => /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`))
  && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
const categoryLine = category => category ? `구분: ${category}\n` : '';

export const portalLabel = title => errorDay.test(title) ? '오류지정일' : '기관 안내';
export const portalMimeType = filename => mimeTypes[String(filename).split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
/** A file name that is safe to store and to send back in a header: no folders, no control characters. */
export const portalFileName = name => clean(String(name ?? '').split(/[\\/]/).pop(), 200).replace(/[\u0000-\u001f\u007f]/g, '') || '첨부파일';

/** Rows the bookmark read on the portal screen, as inbox items with their board numbers. Rows older than 60 days, or without a title or a real date, are left out. */
export function portalRows(rows, now = new Date()) {
  if (!Array.isArray(rows)) throw workError(400, '보낼 공지 목록이 없습니다.');
  if (rows.length > maxRows) throw workError(413, `한 번에 ${maxRows}건까지만 받을 수 있습니다.`);
  const floor = new Date(now.getTime() - keepDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const byKey = new Map();
  for (const row of rows) {
    const title = clean(row?.title, 300), category = clean(row?.category, 30), postedAt = clean(row?.postedAt, 10);
    if (!title || !validDate(postedAt) || postedAt < floor) continue;
    const sourceKey = `portal:${postedAt}:${title}`;
    if (byKey.has(sourceKey)) continue;
    byKey.set(sourceKey, { blbdId: boardId(row?.blbdId), artiNo: boardId(row?.artiNo), item: { kind: 'notice', sourceKey, label: portalLabel(title),
      sender: portalSender, subject: title, bodyText: `${categoryLine(category)}${portalPending}`, linkUrl: null,
      receivedAt: new Date(`${postedAt}T00:00:00+09:00`).toISOString(), attachments: [] } });
  }
  return [...byKey.values()];
}
export const portalNoticeItems = (rows, now) => portalRows(rows, now).map(row => row.item);

/** Saves the list, then names the posts still waiting for their body so the portal screen can fetch only those. */
export async function importPortalNotices(store, body, now = new Date()) {
  const rows = portalRows(body?.items, now);
  const { saved } = await store.saveCollected(rows.map(row => row.item));
  const withNumber = rows.filter(row => row.artiNo && row.blbdId);
  const bodies = new Map((await store.inboxBodies(withNumber.map(row => row.item.sourceKey))).map(row => [row.sourceKey, row.bodyText]));
  const needDetail = withNumber.filter(row => bodies.get(row.item.sourceKey)?.includes(portalPending))
    .map(row => ({ sourceKey: row.item.sourceKey, blbdId: row.blbdId, artiNo: row.artiNo }));
  return { received: Array.isArray(body?.items) ? body.items.length : 0, kept: rows.length, saved, needDetail, unnumbered: rows.length - withNumber.length };
}

/** The body of one post, plus the files too big to store (listed so nobody thinks they are missing). */
export async function fillPortalDetail(store, body) {
  const sourceKey = clean(body?.sourceKey, 400);
  if (!sourceKey.startsWith('portal:')) throw workError(400, '장기요양정보시스템 글이 아닙니다.');
  const text = String(body?.body ?? '').replace(/\r\n?/g, '\n').trim().slice(0, 100000);
  const current = (await store.inboxBodies([sourceKey]))[0];
  if (!current) throw workError(404, '받은 연락을 찾을 수 없습니다.');
  const kept = /^구분: [^\n]*\n/.exec(current.bodyText)?.[0] ?? '';
  const skipped = (Array.isArray(body?.skipped) ? body.skipped : []).slice(0, 50).map(file => ({ filename: portalFileName(file?.filename),
    mimeType: portalMimeType(file?.filename), size: Math.max(0, Math.round(Number(file?.size) || 0)), skippedReason: '4MB가 넘어 정보시스템에서 원문으로 엽니다.' }));
  return store.fillInboxBody(sourceKey, `${kept}${text || '(본문 없음 · 첨부를 확인합니다.)'}`, skipped);
}

async function readRaw(request, max) {
  let size = 0; const chunks = [];
  for await (const chunk of request) {
    size += Buffer.byteLength(chunk);
    if (size > max) throw workError(413, '첨부 파일이 너무 큽니다.');
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/** One attachment as raw bytes; which post and the file name ride in the query. */
export async function addPortalAttachment(store, request, query) {
  const sourceKey = clean(query.get('item'), 400);
  if (!sourceKey.startsWith('portal:')) throw workError(400, '장기요양정보시스템 글이 아닙니다.');
  const filename = portalFileName(query.get('name'));
  const content = await readRaw(request, portalFileLimit);
  if (!content.length) throw workError(400, '첨부 파일 내용이 비어 있습니다.');
  return store.addInboxAttachment(sourceKey, { filename, mimeType: portalMimeType(filename), size: content.length, content });
}
