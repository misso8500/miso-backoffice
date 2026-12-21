// Picks one short "특이 업무" per day for the 출근부 비고 from the chat evidence of
// scripts/talk-journal/preprocess.mjs. Routine monthly work (근무시간 계산, 급여대장, 명세서, 본인부담금, 청구)
// is left to the 업무수행일지; only out-of-routine work is named, the first rule that matches wins.
// 수급자 댁 방문 and 병원 동행 are 사회복지사 work, so they are not named while the worker was a 사무원.
//
// With --visits (the output of visits.mjs), 수급자 댁 방문 is named only on days a visit was reported, and a day
// with a visit only planned in the chat reads 수급자 방문 계획.
//
//   node scripts/hwp-forms/special-notes.mjs --in tmp/talk-work/hwang-days.json --social-from 2026-01 \
//     [--visits tmp/forms/visits.json] --out tmp/forms/notes.json
import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args[i + 1]; };
const input = option('--in', 'tmp/talk-work/hwang-days.json'), out = option('--out', 'tmp/forms/notes.json');
const socialFrom = option('--social-from', '2026-01');
const visitsFile = option('--visits');
const visitList = visitsFile ? JSON.parse(readFileSync(visitsFile, 'utf8')) : null;
const visitDays = visitList ? new Set(visitList.visits.map(v => v.date)) : null;
// A visit the chat only planned is written as a plan, never as a visit.
const planDays = visitList ? new Set(visitList.plannedOnly.map(v => v.date)) : new Set();
const callNames = option('--call', '황샘,황쌤,황선생,영상샘,영상쌤,영상씨,@황영상').split(',');

const RULES = [
  { note: '수급자 댁 방문', test: /라운딩|어르신\s*댁|가정\s*방문|댁\s*방문/, social: true },
  { note: '병원 동행', test: /병원.{0,20}동행|동행.{0,20}병원|병원\s*모시/, social: true },
  { note: '신규 수급자 계약', test: /신규\s*(급여)?\s*계약|급여계약\s*등록|욕구사정|수급자.{0,10}계약서/ },
  { note: '서비스 종결 처리', test: /계약\s*해지|해지\s*(처리|종료)|종료\s*처리/ },
  { note: '등급 신청 지원', test: /장기요양\s*(인정)?\s*신청|등급\s*(신청|갱신)|갱신\s*신청|의사\s*소견서/ },
  { note: '직원 입사 처리', test: /근로계약서|입사\s*(서류|보고|처리)|범죄경력/ },
  { note: '4대보험 신고', test: /취득\s*(신고|처리)|상실\s*(신고|처리)|보수월액/ },
  { note: '공단 서류 제출', test: /공단.{0,20}(제출|팩스)/ },
  { note: '종사자 교육 관리', test: /보수교육|의무교육|집합교육|치매.{0,6}교육|교육\s*신청|교육\s*실시/ },
  { note: '기관평가 준비', test: /기관\s*평가|평가\s*(준비|지표)/ },
  { note: '급여 이체', test: /이체/ },
  { note: '회의록 작성', test: /회의록/ },
  { note: '회의 참석', test: /회의\s*(참석|내용)/ },
];

// The director's group messages address several people in turn ("박샘ᆢ… 황샘ᆢ…"); keep the worker's part.
const otherCall = /[가-힣]{1,3}(샘|쌤|선생님)/g;
function ownPart(text) {
  const at = Math.min(...callNames.map(name => text.indexOf(name)).filter(i => i >= 0));
  if (!Number.isFinite(at)) return text;
  const rest = text.slice(at + 2);
  otherCall.lastIndex = 0;
  let match, end = rest.length;
  while ((match = otherCall.exec(rest))) if (!callNames.some(name => match[0].startsWith(name.slice(0, 1)) && match[0].includes(name.slice(1)))) { end = match.index; break; }
  return text.slice(at, at + 2 + end);
}

const { days } = JSON.parse(readFileSync(input, 'utf8'));
const notes = {};
for (const day of days) {
  const social = day.date.slice(0, 7) >= socialFrom;
  const text = [...day.morning, ...day.afternoon, ...(day.after ?? [])].map(m => (m.kind === 'instruction' ? ownPart(m.text) : m.text)).join('\n');
  const rule = RULES.find(r => (social || !r.social) && (visitDays && r.note === '수급자 댁 방문' ? visitDays.has(day.date) : r.test.test(text)));
  if (rule) notes[day.date] = rule.note;
}
for (const date of planDays) if (date.slice(0, 7) >= socialFrom && notes[date] !== '수급자 댁 방문') notes[date] = '수급자 방문 계획';
writeFileSync(out, JSON.stringify(notes, null, 1));
const count = {};
for (const note of Object.values(notes)) count[note] = (count[note] ?? 0) + 1;
console.log(Object.keys(notes).length, '일', count);
