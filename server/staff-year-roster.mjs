// Staff who worked in a given year, for the institution evaluation: anyone whose employment period
// (입사일~퇴사일) overlaps the year by at least one day. Read only; nothing is stored.
// Dates come from the staff directory; when a profile has no 입사일, from its employment contracts.
// People whose dates cannot decide membership are listed apart (needsReview), never dropped silently.
import { workError } from './work-tasks.mjs';
import { institutionInfo } from './institution-info.mjs';
import { jobLabel, rosterStatus } from '../shared/roster-documents.mjs';

const validYear = year => Number.isInteger(year) && year >= 2000 && year <= 2999;
const workerKey = row => {
  const number = (row.resident_registration_number ?? '').replace(/\D/g, '');
  return number.length === 13 ? number : row.id;
};
const day = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ? value : '';

// Fixed roster order (센터 규칙): 시설장 always first, then 사회복지사, 사무원, 요양보호사, then any
// other job. 직종 is free text, so 센터장·기관장 count as 시설장 too.
export function jobRank(job) {
  const text = (job ?? '').replace(/\s+/g, '');
  if (/시설장|센터장|기관장/.test(text)) return 0;
  if (text.includes('사회복지사')) return 1;
  if (text.includes('사무원')) return 2;
  if (text.includes('요양보호사')) return 3;
  return text ? 4 : 5;
}

// Within a rank: other jobs grouped by name, then 입사일 (longest-serving first), then 이름.
export function compareRosterRows(a, b) {
  return jobRank(a.job) - jobRank(b.job) || (jobRank(a.job) === 4 ? a.job.localeCompare(b.job, 'ko') : 0) ||
    a.start.localeCompare(b.start) || a.name.localeCompare(b.name, 'ko') || a.key.localeCompare(b.key);
}

// Months (1~12) touched by [from, to] inside the year.
export function monthsTouched(from, to) {
  return Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;
}

// Earliest start; end is open ('') when any contract is open, else the latest end.
function contractDates(contracts) {
  const starts = contracts.map(row => day(row.contract_start_date)).filter(Boolean).sort();
  const ends = contracts.map(row => day(row.contract_end_date));
  return { start: starts[0] ?? '', end: !ends.length || ends.some(value => !value) ? '' : ends.sort().at(-1) };
}

const nameKey = value => (value ?? '').normalize('NFC').replace(/\s+/g, '');

// The job a person held in the year: the last 상근 근로자 발령 (roles: [{from, title}]) on or before
// the end of their period that year, and the changes made inside the period ("MM.DD 사무원→사회복지사").
export function yearJob(roles, periodStart, periodEnd, fallback) {
  const sorted = [...roles].filter(role => day(role?.from) && role.title).sort((a, b) => a.from.localeCompare(b.from));
  const held = sorted.filter(role => role.from <= periodEnd);
  if (!held.length) return { job: fallback, changes: [] };
  const changes = [];
  held.forEach((role, index) => {
    const before = held[index - 1];
    if (before && role.from > periodStart && before.title !== role.title) changes.push(`${role.from.slice(5).replace('-', '.')} ${before.title}→${role.title}`);
  });
  return { job: held.at(-1).title, changes };
}

export function rosterOf(year, { contracts, profiles, matches, roleHistories = [], register = false }) {
  const first = `${year}-01-01`, last = `${year}-12-31`;
  const groups = new Map();
  for (const row of contracts) {
    const key = workerKey(row);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const contractById = new Map(contracts.map(row => [row.id, row]));
  const periods=own=>own.map(c=>({start:day(c.contract_start_date),end:day(c.contract_end_date)}));
  const people = [], personByWorkerId = new Map(), claimed = new Set();
  for (const row of profiles) {
    const profile = JSON.parse(row.payload);
    const anchor = row.anchor_contract_id && contractById.get(row.anchor_contract_id);
    const own = anchor ? groups.get(workerKey(anchor)) ?? [anchor] : [];
    if (anchor) claimed.add(workerKey(anchor));
    const fromProfile = Boolean(day(profile.start));
    const dates = fromProfile ? { start: day(profile.start), end: day(profile.end) } : contractDates(own);
    const person = {
      ...(register?{contractPeriods:periods(own)}:{}),
      ...(register?{documentLinks:(profile.documents??[]).filter(d=>d.url&&(d.type!=='contract'||d.year===String(year)))}:{}),
      key: `profile:${row.id}`, profileId: row.id, name: profile.name || anchor?.worker_name || '',
      birthDate: day(profile.birth) || day(anchor?.worker_birth_date), job: profile.job || anchor?.job_title || '',
      status: profile.status || '', ...dates, dateSource: fromProfile ? 'directory' : own.length && dates.start ? 'contract' : '',
    };
    people.push(person);
    personByWorkerId.set(`staff:${row.id}`, person);
    for (const contract of own) personByWorkerId.set(contract.id, person);
  }
  for (const [key, own] of groups) {
    if (claimed.has(key)) continue;
    const latest = [...own].sort((a, b) => (b.contract_start_date ?? '').localeCompare(a.contract_start_date ?? ''))[0];
    const dates = contractDates(own);
    const person = {
      ...(register?{contractPeriods:periods(own)}:{}),
      key: `contract:${latest.id}`, profileId: null, name: latest.worker_name || '', birthDate: day(latest.worker_birth_date),
      job: latest.job_title || '', status: '', ...dates, dateSource: dates.start ? 'contract' : '',
    };
    people.push(person);
    for (const contract of own) personByWorkerId.set(contract.id, person);
  }

  const matched = new Set();
  for (const row of matches) {
    for (const item of JSON.parse(row.payload)) {
      const person = item?.workerId && personByWorkerId.get(item.workerId);
      if (person) matched.add(person);
    }
  }

  // 상근 근로자 직함 이력 is stored per 센터업무 담당자, linked here only by name. A name that two
  // directory people or two 상근 records share cannot be linked safely.
  const historiesByName = new Map();
  for (const item of roleHistories) {
    if (!Array.isArray(item?.roles) || !item.roles.length) continue;
    const key = nameKey(item.name);
    if (key) historiesByName.set(key, [...(historiesByName.get(key) ?? []), item.roles]);
  }
  const peopleByName = new Map();
  for (const person of people) peopleByName.set(nameKey(person.name), (peopleByName.get(nameKey(person.name)) ?? 0) + 1);

  const rows = [], needsReview = [];
  const review = (person, reason, inRoster = false) => needsReview.push({ key: person.key, profileId: person.profileId, name: person.name || '이름 없음', birthDate: person.birthDate, job: person.job, reason, inRoster });
  for (const person of people) {
    if (!person.start) {
      // A blank 입사일 matters only for someone who may have worked this year.
      if (matched.has(person) || (person.profileId && ['재직', '휴직'].includes(person.status))) review(person, '입사일이 비어 있습니다.');
      continue;
    }
    if (person.start > last) continue;
    if (person.status === '퇴사' && !person.end) { review(person, '재직 상태가 퇴사인데 퇴사일이 비어 있습니다.'); continue; }
    if (person.end && person.end < first) {
      if (matched.has(person)) review(person, `${year}년 서비스 매칭 기록이 있는데 퇴사일(${person.end})이 그 전입니다.`);
      continue;
    }
    const periodStart = person.start > first ? person.start : first;
    const periodEnd = person.end && person.end < last ? person.end : last;
    const notes = [];
    if (person.start >= first) notes.push(`${year}년 입사`);
    if (person.end && person.end <= last) notes.push(`${year}년 퇴사`);
    if (person.status === '휴직') notes.push('휴직');
    if (person.dateSource === 'contract') notes.push('계약 기준');
    let job = person.job;
    const histories = historiesByName.get(nameKey(person.name)) ?? [];
    if (histories.length === 1 && peopleByName.get(nameKey(person.name)) === 1) {
      const held = yearJob(histories[0], periodStart, periodEnd, person.job);
      job = held.job;
      notes.push(...held.changes);
    } else if (histories.length) {
      review(person, `같은 이름이 여러 명이라 상근 근로자 직함 이력을 연결하지 못했습니다. 명단에는 직원 기초정보 직종(${person.job || '없음'})으로 들어갔습니다.`, true);
    }
    rows.push({
      ...(register?{contractPeriods:person.contractPeriods,documentLinks:person.documentLinks??[]}:{}),
      key: person.key, profileId: person.profileId, name: person.name, birthDate: person.birthDate, job,
      start: person.start, end: person.end, periodStart, periodEnd, months: monthsTouched(periodStart, periodEnd), notes, dateSource: person.dateSource,
      status: rosterStatus(person, year), jobLabel: jobLabel(job),
    });
  }
  // Someone matched to recipients this year whose 입사일 is after the year: the dates are wrong.
  for (const person of matched) {
    if (person.start && person.start > last) review(person, `${year}년 서비스 매칭 기록이 있는데 입사일(${person.start})이 그 뒤입니다.`);
  }
  rows.sort(compareRosterRows);
  needsReview.sort((a, b) => a.name.localeCompare(b.name, 'ko') || a.key.localeCompare(b.key));
  return { rows, needsReview };
}

// The year's roster read inside an open transaction (also used for 법정의무교육 대상).
export async function yearRoster(q, year, register=false) {
  const contracts = (await q(`SELECT id,worker_name,worker_birth_date,job_title,contract_start_date,contract_end_date,resident_registration_number
    FROM employment_contracts`, [])).rows;
  const profiles = (await q('SELECT id,anchor_contract_id,payload FROM staff_directory_profiles ORDER BY id', [])).rows;
  const matches = (await q('SELECT payload FROM recipient_service_workers WHERE month BETWEEN $1 AND $2', [`${year}-01`, `${year}-12`])).rows;
  const roleHistories = (await q('SELECT payload FROM staff_record_profiles', [])).rows
    .map(row => JSON.parse(row.payload)).map(value => ({ name: value.name, roles: value.employment?.roles ?? [] }));
  return rosterOf(year, { contracts, profiles, matches, roleHistories, register });
}

export function createStaffYearRosterStore(transaction) {
  return {
    async staffYearRoster(value,register=false) {
      const year = Number(value);
      if (!validYear(year)) throw workError(400, '연도를 확인해 주세요.');
      return transaction(async q => {
        const institution = await institutionInfo(q);
        return { year, institution, ...await yearRoster(q, year, register) };
      });
    },
  };
}
