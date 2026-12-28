// 직원 × 분기 정기 상담 격자. 상담일지 화면과 오늘 탭이 같이 쓴다.
import { counselingContractForDate } from './staff-counseling.mjs';

export const counselingContract = row => ({ id: row.id, name: row.worker_name, birthDate: row.worker_birth_date || '', jobTitle: row.job_title || '',
  contractStartDate: row.contract_start_date || '', contractEndDate: row.contract_end_date || '', enabled: Boolean(row.enabled), isDraft: Boolean(row.is_draft) });

// 주민번호 13자리가 같은 계약만 한 사람으로 묶는다. 없으면 계약별로 둔다.
export function groupedWorkers(rows) {
  const groups = new Map();
  for (const row of rows) {
    const digits = (row.resident_registration_number || '').replace(/\D/g, ''), key = digits.length === 13 ? 'person:' + digits : 'contract:' + row.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(counselingContract(row));
  }
  return [...groups.values()].map(contracts => {
    contracts.sort((a, b) => b.contractStartDate.localeCompare(a.contractStartDate) || a.id.localeCompare(b.id));
    return { id: contracts.map(r => r.id).sort()[0], name: contracts[0].name, birthDate: contracts[0].birthDate, contracts };
  }).sort((a, b) => a.name.localeCompare(b.name, 'ko') || a.id.localeCompare(b.id));
}

export function quarterRange(year, q) {
  const startMonth = (q - 1) * 3 + 1;
  return { start: `${year}-${String(startMonth).padStart(2, '0')}-01`, end: new Date(Date.UTC(year, startMonth + 2, 0)).toISOString().slice(0, 10) };
}

const quarters = ['1', '2', '3', '4'];

export function counselingGrid({ workers, records, year, today }) {
  const ranges = Object.fromEntries(quarters.map(q => [q, quarterRange(year, Number(q))]));
  const owner = new Map();
  for (const w of workers) for (const c of w.contracts) owner.set(c.id, w.id);
  const latest = new Map();
  for (const r of records) {
    if (r.archived || !r.date?.startsWith(year + '-')) continue;
    const wid = owner.get(r.employeeContractId);
    if (!wid) continue;
    const q = String(Math.ceil(Number(r.date.slice(5, 7)) / 3)), key = wid + ':' + q, prev = latest.get(key);
    if (!prev || r.date > prev.date || (r.date === prev.date && r.id > prev.id)) latest.set(key, r);
  }
  const rows = [], cells = {};
  for (const w of workers) {
    const usable = w.contracts.filter(c => !c.isDraft && c.enabled !== false && c.contractStartDate);
    const row = {};
    let any = false;
    for (const q of quarters) {
      const { start, end } = ranges[q];
      const overlap = usable.filter(c => c.contractStartDate <= end && (!c.contractEndDate || c.contractEndDate >= start));
      if (!overlap.length || start > today) { row[q] = null; continue; }
      any = true;
      const defaultDate = today <= end ? today : end;
      const contractId = counselingContractForDate({ ...w, contracts: overlap }, defaultDate).id;
      const r = latest.get(w.id + ':' + q);
      row[q] = r ? { tone: 'done', recordId: r.id, date: r.date, counselorName: r.counselorName || '', hasContent: Boolean(r.hasContent), contractId, defaultDate }
        : { tone: today <= end ? 'warn' : 'late', contractId, defaultDate };
    }
    if (!any) continue;
    const latestContract = usable[0];
    rows.push({ workerId: w.id, name: w.name, birthDate: w.birthDate, jobTitle: latestContract.jobTitle });
    cells[w.id] = row;
  }
  const remaining = q => rows.filter(r => cells[r.workerId][String(q)] && cells[r.workerId][String(q)].tone !== 'done').map(r => ({ workerId: r.workerId, name: r.name }));
  return { rows, cells, remaining };
}
