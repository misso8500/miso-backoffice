import { seoulToday } from '../shared/inbox-deadlines.mjs';

const firstRunDays = 14;
const sender = '국민건강보험공단';
const parseFailure = '공단 목록을 읽지 못했습니다(구조 변경 가능)';
const requestHeaders = { 'User-Agent': 'Mozilla/5.0 (compatible; notice-reader)', Accept: 'text/html' };

const decode = text => String(text ?? '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const clean = text => decode(String(text ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const rowsOf = html => [...String(html ?? '').matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(match => match[1]);
const unique = rows => [...new Map(rows.map(row => [row.url, row])).values()];

// 노인장기요양보험 홈페이지 공지사항(게시판 B0163). 목록은 로그인·스크립트 없이 읽히는 iframe 안쪽 주소다.
const parseLongTermCare = (html, baseUrl) => unique(rowsOf(html).flatMap(row => {
  const id = row.match(/boardId=(\d+)/)?.[1];
  const title = clean(row.match(/board_title"\s+title="([^"]*)"/)?.[1]);
  const postedAt = row.match(/board_create"[^>]*>\s*(\d{4}-\d{2}-\d{2})/)?.[1];
  if (!id || !title || !postedAt) return [];
  return [{ title, postedAt, url: new URL(`/npbs/d/m/000/moveBoardView?menuId=npe0000002786&bKey=B0163&search_boardId=${id}`, baseUrl).href }];
}));

// 공단 법령(노인장기요양보험) 목록을 제/개정일자 내림차순으로 읽는다. 날짜는 showDate('YYYYMMDD') 안에 있다.
// 같은 고시가 다시 개정돼도 새 글로 잡히도록 주소 끝에 개정일 조각(#rev-…)을 붙인다. 서버는 조각을 무시한다.
const parseNhisLaw = (html, baseUrl) => unique(rowsOf(html).flatMap(row => {
  const link = row.match(/<a[^>]*href="([^"]*lawDetail[^"]*)"[^>]*class="link-title"[^>]*>([\s\S]*?)<\/a>/i);
  const date = row.match(/showDate\('(\d{4})(\d{2})(\d{2})'/);
  const title = clean(link?.[2]);
  if (!link || !date || !title) return [];
  const url = new URL(decode(link[1]), baseUrl);
  url.hash = `rev-${date[1]}${date[2]}${date[3]}`;
  return [{ title, postedAt: `${date[1]}-${date[2]}-${date[3]}`, url: url.href }];
}));

export const noticeSources = [
  { key: 'ltc-notice', name: '노인장기요양보험 공지사항', label: '고시',
    listUrl: 'https://www.longtermcare.or.kr/npbs/cms/board/board/Board.jsp?communityKey=B0163&menuId=npe0000002786&bKey=B0163', parse: parseLongTermCare },
  { key: 'nhis-law', name: '공단 법령 고시 개정', label: '고시', allRowsAfterFirstRun: true,
    listUrl: 'https://www.nhis.or.kr/lm/lmxsrv/law/lawListManager.do?LAWGROUP=2&SEARCH_SORT=7', parse: parseNhisLaw }
];

const defaultFetchText = async url => {
  const response = await fetch(url, { headers: requestHeaders, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
};

const startOf = postedAt => new Date(`${postedAt}T00:00:00+09:00`).toISOString();

// 'notices' 한 줄의 커서에 출처별 마지막 게시일을 JSON으로 담는다. 옛 형식(날짜 한 줄)이나 빈 값은 "커서 없음"으로 본다.
const readCursors = raw => {
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
};

export async function collectNotices({ store, fetchText = defaultFetchText, now = new Date() }) {
  try {
    const cursors = readCursors((await store.inboxRun('notices')).cursor);
    const firstRunSince = seoulToday(new Date(now.getTime() - firstRunDays * 24 * 60 * 60 * 1000));
    const nextCursors = { ...cursors };
    const items = [];
    const failed = [];
    for (const source of noticeSources) {
      try {
        const rows = source.parse(await fetchText(source.listUrl), source.listUrl);
        if (!rows.length) throw new Error(parseFailure);
        const seen = cursors[source.key];
        // 첫 실행은 14일. 이후 날짜 기준 출처는 커서 날짜부터, 개정일 순서가 게시일과 무관한 출처(allRowsAfterFirstRun)는 목록 전체를 읽고 중복 저장은 막는다.
        const since = seen ? (source.allRowsAfterFirstRun ? '' : seen) : firstRunSince;
        let newest = seen || '';
        for (const row of rows) {
          if (row.postedAt > newest) newest = row.postedAt;
          if (row.postedAt < since) continue;
          items.push({ kind: 'notice', sourceKey: `notice:${row.url}`, label: source.label, sender, subject: row.title, bodyText: '',
            linkUrl: row.url, receivedAt: startOf(row.postedAt), attachments: [] });
        }
        nextCursors[source.key] = newest;
      } catch (error) {
        failed.push(`${source.name}: ${error?.message ?? String(error)}`);
      }
    }
    const { saved } = await store.saveCollected(items);
    // recordInboxRun은 실패(ok:false)일 때 커서를 저장하지 않는다. 일부 출처만 실패해도 성공한 출처의 커서는 올려야 하므로
    // 먼저 성공으로 커서를 저장하고, 실패가 있으면 이어서 실패를 기록한다. 실패한 출처의 커서는 이전 값 그대로다.
    await store.recordInboxRun('notices', { ok: true, cursor: JSON.stringify(nextCursors) });
    if (failed.length) await store.recordInboxRun('notices', { ok: false, error: failed.join(' / ') });
    return { saved };
  } catch (error) {
    await store.recordInboxRun('notices', { ok: false, error: error?.message ?? String(error) }).catch(() => {});
    return { saved: 0 };
  }
}
