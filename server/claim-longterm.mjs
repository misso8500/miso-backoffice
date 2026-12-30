// 롱텀 청구 전 입력 네 칸을 DB에서 읽어 계산한다. 계산 규칙은 shared/claim-longterm.mjs.
import { attendanceBoard, insuranceChanges, over60, laborCost, previousMonth } from '../shared/claim-longterm.mjs';
import { employmentEvents } from '../shared/employment-events.mjs';

const parse = text => { try { return JSON.parse(text); } catch { return null; } };
const lastDay = month => { const [y, m] = month.split('-').map(Number); return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };

async function staffAttendance(q, month) {
  const { rows } = await q(`SELECT p.staff_id,p.payload,d.payload AS doc,d.status,d.confirmed_at FROM staff_record_profiles p
    LEFT JOIN staff_record_documents d ON d.owner_id=p.owner_id AND d.kind='attendance' AND d.period=$1`, [month]);
  const end = lastDay(month);
  return rows.map(r => {
    const profile = parse(r.payload) ?? {};
    const hired = profile.employment?.hiredOn;
    if (!r.doc && hired && hired > end) return null; // 아직 입사 전
    const title = profile.employment?.roles?.filter(role => role.from <= end).at(-1)?.title ?? profile.jobTitle ?? '';
    return { staffId: r.staff_id, name: profile.name ?? '', title,
      doc: r.doc ? { status: r.status, confirmedAt: r.confirmed_at, payload: parse(r.doc) ?? { rows: [] } } : null };
  }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

async function matchedWorkers(q, month) {
  const [roster] = (await q('SELECT recipient_ids FROM recipient_service_months WHERE month=$1', [month])).rows;
  const selected = new Set(parse(roster?.recipient_ids) ?? []);
  const { rows } = await q(`SELECT w.recipient_id,w.payload,r.name FROM recipient_service_workers w LEFT JOIN recipients r ON r.id=w.recipient_id WHERE w.month=$1`, [month]);
  return rows.filter(r => selected.has(r.recipient_id)).flatMap(r => (parse(r.payload) ?? [])
    .map(w => ({ name: w.workerName ?? '', birth: w.birthDate ?? '', serviceType: w.serviceType, recipient: r.name ?? '' })));
}

async function contractEnds(q) {
  const { rows } = await q('SELECT worker_name,worker_birth_date,contract_start_date,contract_end_date,is_draft,enabled FROM employment_contracts', []);
  return employmentEvents(rows.filter(r => !r.is_draft && r.enabled !== false && r.enabled !== 0).map(r => ({ name: r.worker_name, birth: r.worker_birth_date ?? '', start: r.contract_start_date, end: r.contract_end_date })))
    .filter(e => e.kind === 'leave');
}

async function payrollMonth(q, month) {
  const [row] = (await q('SELECT payload FROM payroll_months WHERE month=$1', [month])).rows;
  const payload = row && parse(row.payload);
  if (!payload || payload.schema !== 2) return null;
  return { status: payload.status ?? 'draft', rows: payload.rows ?? [], snapshot: payload.snapshot ?? null };
}

async function readChecks(q, month) {
  const { rows } = await q('SELECT item_key,done_on,note,updated_by,updated_at FROM work_claim_prep_checks WHERE month=$1', [month]);
  return Object.fromEntries(rows.map(r => [r.item_key, { doneOn: r.done_on, note: r.note, updatedBy: r.updated_by, updatedAt: r.updated_at }]));
}

export async function claimLongtermIn(q, month) {
  const prev = previousMonth(month);
  // 한 트랜잭션 연결에서 차례로 읽는다(pg는 한 연결의 동시 query를 막을 예정).
  const staff = await staffAttendance(q, month);
  const before = await matchedWorkers(q, prev), after = await matchedWorkers(q, month);
  const ends = await contractEnds(q);
  const current = await payrollMonth(q, month), paid = await payrollMonth(q, prev);
  const profileRows = (await q('SELECT worker_key,payload FROM payroll_worker_profiles', [])).rows;
  const checks = await readChecks(q, month);
  const hourRows = current?.rows?.length ? current.rows
    : (current?.snapshot?.lines ?? []).map(l => ({ workerKey: l.workerKey, workerName: l.workerName, care: l.care, hours: l.hours, fixed: String(l.care ?? '').includes('상근') }));
  const profiles = new Map(profileRows.map(r => [r.worker_key, parse(r.payload) ?? {}]));
  return {
    attendance: attendanceBoard(month, staff),
    insurance: insuranceChanges(month, before, after, ends),
    over60: over60(hourRows, current?.status ?? 'draft'),
    laborCost: laborCost(prev, paid, profiles),
    checks,
  };
}
