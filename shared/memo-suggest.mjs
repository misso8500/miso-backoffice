// 포스트잇 한 줄이 어디로 옮겨질지 추천하는 순수 규칙. 화면 쪽 이관 패널이 쓴다.

/** @typedef {'task'|'journal'|'rfid'|'payroll'|'visitPrep'|'none'} MemoDestination */
/** @typedef {{ destination: MemoDestination, date: string|null, names: string[] }} MemoSuggestion */

const RFID_RE = /미전송|전송|태그|외박|응급실|입원|시작 변경|종료 변경|\d{1,2}시 ?시작|\d{4}시작/;
const PAYROLL_RE = /급여|수당|퇴직금|공제|차량동행|포상금|시급/;
const VISIT_PREP_RE = /달력|제공기록지|본부금|본인부담금 \d|서명|영수증/;
const PAST_RE = /했|함$|완료|다녀옴|어제|전달함|입금/;
const TASK_WORD_RE = /작성|확인|받기|제출|준비|요청/;

const DATE_COMPACT_RE = /(?<!\d)(\d{4})(\d{2})(\d{2})(?!\d)/;
const DATE_SHORT_RE = /(?<!\d)(\d{2})-(\d{1,2})-(\d{1,2})(?!\d)/;
const DATE_MONTH_DAY_RE = /(?<!\d)(\d{1,2})월 ?(\d{1,2})일/;
const DATE_DAY_RE = /(?<![\d월])(\d{1,2})일(?!간)/;
const NAME_SPLIT_RE = /[,\s]+/;
const LOOKAHEAD_DAYS = 15;

const pad = (n) => String(n).padStart(2, '0');

/** @returns {string|null} 실제로 있는 날짜만 YYYY-MM-DD로 돌려준다. */
function validDate(year, month, day) {
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

function parseDay(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d, ms: Date.UTC(y, m - 1, d) };
}

/** D일만 있을 때: today의 달로 보되, today보다 15일 이상 뒤이면 전달로 본다. */
function dayOnlyDate(day, today) {
  const t = parseDay(today);
  const here = validDate(t.y, t.m, day);
  if (here && (parseDay(here).ms - t.ms) / 86400000 < LOOKAHEAD_DAYS) return here;
  const prevYear = t.m === 1 ? t.y - 1 : t.y;
  const prevMonth = t.m === 1 ? 12 : t.m - 1;
  const prev = validDate(prevYear, prevMonth, day);
  if (here && prev) return prev;
  return here ? prev : null;
}

/** @param {string} title @param {string} today */
function readDate(title, today) {
  let m = DATE_COMPACT_RE.exec(title);
  if (m) return validDate(+m[1], +m[2], +m[3]);
  m = DATE_SHORT_RE.exec(title);
  if (m) return validDate(2000 + +m[1], +m[2], +m[3]);
  m = DATE_MONTH_DAY_RE.exec(title);
  if (m) return validDate(parseDay(today).y, +m[1], +m[2]);
  m = DATE_DAY_RE.exec(title);
  if (m) return dayOnlyDate(+m[1], today);
  return null;
}

/**
 * @param {string} title 포스트잇 제목 한 줄
 * @param {string} relatedName 관련 이름(쉼표나 공백으로 구분)
 * @param {string} today YYYY-MM-DD
 * @returns {MemoSuggestion}
 */
export function suggestMemo(title, relatedName, today) {
  const text = String(title ?? '').trim();
  const date = readDate(text, today);
  const names = String(relatedName ?? '').split(NAME_SPLIT_RE).filter(Boolean);
  /** @type {MemoDestination} */
  let destination = 'none';
  if (RFID_RE.test(text)) destination = 'rfid';
  else if (PAYROLL_RE.test(text)) destination = 'payroll';
  else if (VISIT_PREP_RE.test(text)) destination = 'visitPrep';
  else if (PAST_RE.test(text)) destination = 'journal';
  else if (date || TASK_WORD_RE.test(text)) destination = 'task';
  return { destination, date, names };
}
