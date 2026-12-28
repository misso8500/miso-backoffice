// Lists the worker's recipient home visits (라운딩) from the chat evidence, for the 방문 업무수행일지.
// A visit is one the worker reported ("6월 라운딩 보고 서행문 님", "김정님 님 4월 라운딩 보고",
// "4월 라운딩 보고 <정성춘, 성순례>", "서행문 님, 라운딩 다녀왔습니다"). Its start time comes from a schedule the
// worker posted for that day ("18일 라운딩 일정입니다. 1. 서행문(7시) …", "오늘 라운딩 … 오전 10시 김옥임 …"),
// when the name is in it. Visits that were only planned are listed apart for review, never as visits.
// Health details of the reports are not kept.
//
//   node scripts/hwp-forms/visits.mjs --in tmp/talk-work/hwang-days.json --from 2026-01 \
//     [--overrides tmp/forms/visit-overrides.json] --out tmp/forms/visits.json
//
// overrides: { "alias": { "권영수": "권양수" }, "add": [{ "date", "name" }], "remove": [{ "date", "name" }] }
// for what the chat says in words the patterns miss ("임 동완 김 홍철 님", "7명 라운딩도 문제 없이 완료").
import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args[i + 1]; };
const input = option('--in', 'tmp/talk-work/hwang-days.json'), out = option('--out', 'tmp/forms/visits.json');
const from = option('--from', '2026-01'), overridesFile = option('--overrides');
const debug = args.includes('--debug');
const overrides = overridesFile ? JSON.parse(readFileSync(overridesFile, 'utf8')) : {};
const alias = overrides.alias ?? {};

const NAME = '([가-힣]{2,4})';
const STOP = /^(오늘|내일|금일|어제|이번|다음|지난|정기|결과|오전|오후|함평|신안|순천|해남|전체|센터|수급자|선생|라운딩|보고|일정|방문)$/;
// "전기민님" is 전기민, but 김정님 is a name: drop a trailing 님 only when three syllables are left.
const clean = name => alias[name.length >= 4 && name.endsWith('님') ? name.slice(0, -1) : name] ?? (name.length >= 4 && name.endsWith('님') ? name.slice(0, -1) : name);
const isReport = text => /[가-힣]{2,4}\s*님\s*\d{1,2}\s*월\s*라운딩\s*(보고|-)|라운딩\s*(결과\s*)?보고|라운딩\s*(을|은)?\s*(다녀왔|완료)|^\s*\d{1,2}\s*월\s*라운딩\s+[가-힣]/.test(text);

function reportedNames(text) {
  const names = new Set();
  const add = name => { if (name && !STOP.test(name)) names.add(clean(name)); };
  for (const m of text.matchAll(new RegExp(`${NAME}\\s*(?:님|어르신)?\\s*,?\\s*(?:\\d{1,2}\\s*월\\s*)?(?:정기\\s*)?라운딩\\s*(?:결과\\s*)?보고`, 'g'))) add(m[1]);
  for (const m of text.matchAll(new RegExp(`${NAME}\\s*님\\s*\\d{1,2}\\s*월\\s*라운딩\\s*-`, 'g'))) add(m[1]);
  for (const m of text.matchAll(new RegExp(`${NAME}\\s*(?:님|어르신)\\s*,?\\s*라운딩\\s*(?:을|은)?\\s*(?:다녀왔|완료)`, 'g'))) add(m[1]);
  const head = /(?:\d{1,2}\s*월\s*)?라운딩\s*(?:결과\s*)?보고\s*:?\s*([\s\S]{0,400})/.exec(text) ?? /^\s*\d{1,2}\s*월\s*라운딩\s+([\s\S]{0,60})/.exec(text);
  if (head) {
    const after = head[1];
    const first = new RegExp(`^\\s*${NAME}\\s*(?:님|어르신|\\s*[:/,(-])`).exec(after);
    if (first) add(first[1]);
    const angle = /^\s*<([^>]+)>/.exec(after);
    if (angle) angle[1].split(/[,\s/]+/).forEach(add);
    const slash = new RegExp(`^\\s*${NAME}\\s*/\\s*${NAME}`).exec(after);
    if (slash) { add(slash[1]); add(slash[2]); }
    // A numbered list reports each name; "(보류)" or "변경요청" after a name means that visit did not happen.
    for (const m of after.matchAll(new RegExp(`(?:^|\\s)\\d\\.\\s*${NAME}\\s*(?:님)?\\s*([:(][^)]{0,12})?`, 'g'))) if (!/보류|변경/.test(m[2] ?? '')) add(m[1]);
    for (const m of after.matchAll(new RegExp(`${NAME}님\\s*([:(][^)]{0,20})`, 'g'))) if (!/보류|변경/.test(m[2] ?? '')) add(m[1]);
  }
  return [...names];
}

const nextDay = date => { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
const clock = (half, hour, minute) => {
  let h = Number(hour);
  if (half === '오후' && h < 12) h += 12;
  if (!half && h < 7) h += 12; // "1시", "3시" in a work-day schedule are afternoon
  return `${String(h).padStart(2, '0')}:${String(minute ?? 0).padStart(2, '0')}`;
};
// Times and known names in their order of appearance; a schedule either puts each time before its name
// ("오전 9시 박동휴 오전 11시 유춘영") or after it ("1. 김숙자 9시 2. 홍재희 10시30분", "서행문 10:30").
function scheduleTimes(text, roster) {
  const tokens = [];
  const timeRe = /(오전|오후)?\s*(\d{1,2})\s*시\s*(?:(\d{1,2})\s*분|(반))?|(\d{1,2}):(\d{2})/g;
  for (const m of text.matchAll(timeRe)) {
    if (/\d/.test(text.slice(Math.max(0, m.index - 1), m.index))) continue; // part of a longer number
    tokens.push({ at: m.index, time: m[5] ? clock('', m[5], m[6]) : clock(m[1], m[2], m[3] ?? (m[4] ? 30 : 0)) });
  }
  for (const name of roster) for (const m of text.matchAll(new RegExp(name, 'g'))) tokens.push({ at: m.index, name });
  tokens.sort((a, b) => a.at - b.at);
  const times = {};
  if (!tokens.length) return times;
  const timeFirst = tokens[0].time !== undefined;
  tokens.forEach((t, i) => {
    if (!t.name) return;
    const near = timeFirst ? tokens[i - 1] : tokens[i + 1];
    if (near?.time) times[t.name] ??= near.time;
  });
  return times;
}

const { days } = JSON.parse(readFileSync(input, 'utf8'));
const own = days.filter(d => d.date.slice(0, 7) >= from).flatMap(day => [...day.morning, ...day.afternoon, ...(day.after ?? [])]
  .filter(m => m.kind === 'own').map(m => ({ date: day.date, time: m.time, text: m.text.replace(/\s+/g, ' ') })));

const visits = new Map();
for (const m of own) {
  if (!isReport(m.text)) continue;
  const names = reportedNames(m.text);
  if (debug) console.error(m.date, JSON.stringify(names), '|', m.text.slice(0, 70));
  for (const name of names) visits.set(`${m.date}|${name}`, { date: m.date, name });
}
for (const v of overrides.add ?? []) visits.set(`${v.date}|${v.name}`, { date: v.date, name: v.name });
for (const v of overrides.remove ?? []) visits.delete(`${v.date}|${v.name}`);

const roster = [...new Set([...visits.values()].map(v => v.name))].sort((a, b) => b.length - a.length);
const schedule = {}, planned = {};
for (const m of own) {
  const plan = /(오늘|내일|금일|\d{1,2}\s*일)\s*(?:의\s*)?(?:오전\s*|오후\s*|점심에\s*)?(?:라운딩)|라운딩\s*(?:일정|다녀오겠습니다|예정|입니다)/.exec(m.text);
  if (!plan || isReport(m.text)) continue;
  // "내일 라운딩은 …", "내일 일정입니다. … 고소연 라운딩": tomorrow when 내일 leads the message or the word 라운딩.
  const lead = m.text.slice(0, m.text.indexOf('라운딩') + 1);
  const date = /^\s*내일|내일[^.!?]{0,8}$/.test(lead) || /^\s*내일/.test(m.text) ? nextDay(m.date) : m.date;
  Object.assign((schedule[date] ??= {}), scheduleTimes(m.text, roster));
  for (const name of roster) if (m.text.includes(name)) (planned[date] ??= new Set()).add(name);
}
// Reports are sometimes posted a day or three after the visit ("0803 라운딩 일정 … 조영원" then "8월 라운딩 보고
// 조영원 님" on 08-04): a report with no plan that day takes the latest plan for the name in the three days before.
const daysBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;
for (const [key, v] of [...visits]) {
  if (planned[v.date]?.has(v.name)) continue;
  const earlier = Object.keys(planned).filter(d => d < v.date && daysBetween(d, v.date) <= 3 && planned[d].has(v.name) && !visits.has(`${d}|${v.name}`)).sort().at(-1);
  if (earlier) { visits.delete(key); visits.set(`${earlier}|${v.name}`, { ...v, date: earlier, reported: v.date }); }
}
const list = [...visits.values()].map(v => ({ ...v, start: schedule[v.date]?.[v.name] ?? '' }))
  .sort((a, b) => (a.date + (a.start || '99')).localeCompare(b.date + (b.start || '99')));
const unconfirmed = Object.entries(planned).flatMap(([date, names]) => [...names].filter(name => !visits.has(`${date}|${name}`)).map(name => ({ date, name }))).sort((a, b) => a.date.localeCompare(b.date));
writeFileSync(out, JSON.stringify({ visits: list, plannedOnly: unconfirmed }, null, 1));
const byMonth = {};
for (const v of list) byMonth[v.date.slice(0, 7)] = (byMonth[v.date.slice(0, 7)] ?? 0) + 1;
console.log(`방문 ${list.length}건 (시각 확인 ${list.filter(v => v.start).length}건)`, byMonth, `계획만 있는 방문 ${unconfirmed.length}건`);
