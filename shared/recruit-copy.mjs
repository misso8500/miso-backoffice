// 구인 복사(§7.7). 복사되는 글에는 이름·인정번호·생년월일·연락처·번지를 넣지 않는다.
// 실제 게시글 견본을 받으면 GOYONG24_FIELDS의 순서와 이름, daangnText의 문구만 고친다.

// 주소에서 시·도, 시·군·구, 읍·면·동(·가)까지만 남긴다. 도로명·번지·건물은 버린다.
const PROVINCES = ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주'];
const isProvince = p => PROVINCES.includes(p) || /^[가-힣]+(특별시|광역시|특별자치시|특별자치도|도|시)$/.test(p);
export function regionOf(address) {
  const parts = String(address ?? '').trim().split(/\s+/).filter(Boolean);
  if (/^\d{5}$/.test(parts[0] ?? '')) parts.shift(); // 우편번호는 버린다
  if (!isProvince(parts[0] ?? '')) return '';
  const out = [parts[0]];
  for (const p of parts.slice(1)) {
    if (/(시|군|구)$/.test(p) && out.length < 3 && !/\d/.test(p)) { out.push(p); continue; }
    if (/(읍|면|동|가)$/.test(p) && !/\d/.test(p)) out.push(p);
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

// 최근 구인 묶음의 시작일: 마지막 복사일에서 거꾸로, 30일 넘게 비지 않은 복사들의 첫날.
const dayNum = d => Date.parse(d + 'T00:00:00Z') / 86400000;
export function recruitRunStart(copyDays) {
  const days = [...new Set(copyDays)].sort();
  if (!days.length) return null;
  let i = days.length - 1;
  while (i > 0 && dayNum(days[i]) - dayNum(days[i - 1]) <= 30) i--;
  return days[i];
}

// 최근 구인 묶음 시작일 다음 날부터 처음 나타난 요양보호사(그날까지 오던 사람 제외). transfers: [{start:'YYYY-MM-DD HH:MM:SS', worker}]
export function hiredAfter(copyDays, transfers) {
  const first = recruitRunStart(copyDays);
  const valid = transfers.filter(t => typeof t?.start === 'string' && t.start.length >= 10 && t.worker);
  if (!first || !valid.length) return null;
  const before = new Set(valid.filter(t => t.start.slice(0, 10) <= first).map(t => t.worker));
  const after = valid.filter(t => t.start.slice(0, 10) > first && !before.has(t.worker)).sort((a, b) => a.start.localeCompare(b.start));
  return after.length ? { worker: after[0].worker, firstDate: after[0].start.slice(0, 10) } : null;
}
