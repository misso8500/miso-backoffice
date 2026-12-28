// 구인 복사(§7.7). 복사되는 글에는 이름·인정번호·생년월일·연락처·번지를 넣지 않는다.
// 실제 게시글 견본을 받으면 GOYONG24_FIELDS의 순서와 이름, daangnText의 문구만 고친다.

// 주소에서 시·도, 시·군·구, 읍·면·동(·가)까지만 남긴다. 도로명·번지·건물은 버린다.
export function regionOf(address) {
  const parts = String(address ?? '').trim().split(/\s+/).filter(Boolean);
  const out = [];
  for (const p of parts) {
    if (out.length === 0) { out.push(p); continue; }
    if (/(시|군|구)$/.test(p) && out.length < 3) { out.push(p); continue; }
    if (/(읍|면|동|가)$/.test(p) && !/\d/.test(p)) { out.push(p); }
    break;
  }
  return out.length > 1 ? out.join(' ') : '';
}

const ageBand = (birthDate, today) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate ?? '')) return '';
  let age = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4));
  if (today.slice(5) < birthDate.slice(5)) age--;
  return age > 0 ? `${Math.floor(age / 10) * 10}대` : '';
};

export function recruitFacts(recipient, profile, today) {
  const p = profile ?? {};
  return {
    region: regionOf(recipient?.address),
    ageBand: ageBand(recipient?.birthDate, today),
    grade: recipient?.careGrade ?? '',
    days: p.days ?? '', hours: p.hours ?? '',
    wage: Number.isFinite(p.wage) ? p.wage : null,
    transport: p.transport ?? '', requirements: p.requirements ?? '',
    contact: p.contact ?? '', note: p.note ?? '',
  };
}

const wageText = wage => wage === null ? '협의' : `시급 ${wage.toLocaleString('ko-KR')}원`;
const person = f => [f.ageBand, f.grade].filter(Boolean).join(' · ');

// 고용24 입력 칸 순서. 견본을 받으면 이 배열만 고친다.
export const GOYONG24_FIELDS = [
  ['모집직종', () => '요양보호사'],
  ['근무지역', f => f.region],
  ['근무요일', f => f.days],
  ['근무시간', f => f.hours],
  ['임금', f => wageText(f.wage)],
  ['교통비', f => f.transport],
  ['자격·우대', f => f.requirements],
  ['수급자', person],
  ['문의', f => f.contact],
];

export function goyong24Fields(facts) {
  return GOYONG24_FIELDS.map(([label, get]) => ({ label, value: get(facts) }));
}

export function daangnText(f) {
  const title = `[요양보호사 구인] ${[f.region, f.days, f.hours].filter(Boolean).join(' · ')}`;
  const body = [
    f.region && `근무지역: ${f.region}`,
    f.days && `근무요일: ${f.days}`,
    f.hours && `근무시간: ${f.hours}`,
    `임금: ${wageText(f.wage)}`,
    f.transport && `교통비: ${f.transport}`,
    person(f) && `어르신: ${person(f)}`,
    f.requirements && `자격·우대: ${f.requirements}`,
    f.note,
    f.contact && `문의: ${f.contact}`,
  ].filter(Boolean);
  return [title, '', ...body].join('\n');
}

// 가장 이른 복사일 이후 처음 나타난 요양요원(복사일 전에 오던 사람 제외). transfers: [{start:'YYYY-MM-DD HH:MM:SS', worker}]
export function hiredAfter(copyDays, transfers) {
  if (!copyDays.length || !transfers.length) return null;
  const first = [...copyDays].sort()[0];
  const before = new Set(transfers.filter(t => t.start.slice(0, 10) < first).map(t => t.worker));
  const after = transfers.filter(t => t.start.slice(0, 10) >= first && t.worker && !before.has(t.worker)).sort((a, b) => a.start.localeCompare(b.start));
  return after.length ? { worker: after[0].worker, firstDate: after[0].start.slice(0, 10) } : null;
}
