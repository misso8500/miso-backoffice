import { workError } from './work-tasks.mjs';
import { seoulToday } from '../shared/inbox-deadlines.mjs';

// 직원 카드(§7.6): 흩어진 직원 자료를 한 번에 읽어 모은다. 읽기 전용이고, 생년월일·주민번호·계좌는 내보내지 않는다.
// 같은 직원 판단: 직원 기초정보 id(staff:<id>, profile:<id>) + 그 직원의 근로계약 id들 + 이름·생년월일(YYMMDD).
const digits = v => String(v ?? '').replace(/\D/g, '');
const yymmdd = v => { const d = digits(v); return d.length >= 8 ? d.slice(2, 8) : d.length === 6 ? d : ''; };
export const sameBirth = (a, b) => Boolean(yymmdd(a)) && yymmdd(a) === yymmdd(b);
const compact = v => String(v ?? '').normalize('NFC').replace(/\s/g, '');

export function buildStaffCard({ profile, identity, contractIds, today, training, counseling, services, recipientNames, payroll, duties }) {
  const who = { name: identity?.name || profile.name, birth: identity?.birth || profile.birth };
  const year = today.slice(0, 4), ids = new Set(contractIds);
  const workerIds = new Set([...contractIds, `staff:${profile.id}`]);
  const trainingKeys = new Set([`profile:${profile.id}`, ...contractIds.map(id => `contract:${id}`)]);
  const me = (training?.workers ?? []).find(w => trainingKeys.has(w.key));
  const itemName = new Map((training?.items ?? []).map(i => [i.id, i.name]));
  const missing = me ? Object.entries(me.required ?? {}).filter(([id, req]) => req && !me.record?.items?.[id]).map(([id]) => itemName.get(id) ?? id) : [];
  const done = me ? Object.entries(me.record?.items ?? {}).filter(([, v]) => v?.date).map(([id, v]) => ({ item: itemName.get(id) ?? id, date: v.date })) : [];
  const mine = counseling.filter(c => ids.has(c.employeeContractId) && !c.archived);
  const thisYear = mine.filter(c => c.date?.startsWith(year)).sort((a, b) => b.date.localeCompare(a.date)).map(c => ({ date: c.date, quarter: c.quarter, counselorName: c.counselorName }));
  const latest = mine.map(c => c.date).sort().at(-1) ?? null;
  const recipients = [...new Set(services.filter(s => (s.payload ?? []).some(i => workerIds.has(i?.workerId))).map(s => recipientNames[s.recipientId]).filter(Boolean))];
  const isMe = line => compact(line.workerName) === compact(who.name) && sameBirth(line.birth, who.birth);
  const pay = payroll.filter(m => ['confirmed', 'imported'].includes(m.status) && m.snapshot?.lines)
    .map(m => { const line = m.snapshot.lines.find(isMe); return line ? { month: m.month, net: Number.isFinite(line.net) ? line.net : null,
      corrections: (m.corrections ?? []).filter(c => line.workerKey ? c.workerKey === line.workerKey : compact(c.workerName) === compact(who.name)).length } : null; })
    .filter(Boolean).sort((a, b) => b.month.localeCompare(a.month)).slice(0, 6);
  const duty = kind => duties.filter(d => d.duty === kind && compact(d.ref) === compact(profile.name)).map(d => (d.done_at instanceof Date ? d.done_at.toISOString() : String(d.done_at ?? '')).slice(0, 10)).sort().at(-1) ?? null;
  const insurance = { acq: duty('insuranceAcq'), loss: duty('insuranceLoss') };
  const health = (profile.documents ?? []).filter(d => d.type === 'health').map(d => String(d.year ?? '')).sort().at(-1) ?? null;
  return {
    summary: { phone: profile.phone ?? '', status: profile.status ?? '', trainingMissing: missing.length, trainingDue: me ? `${year}-12-31` : null,
      healthCheck: health === null ? 'unknown' : health === year ? 'done' : 'missing',
      insurance: insurance.acq || insurance.loss ? 'done' : 'none' },
    qualifications: { healthCheckYear: health, reporting: profile.reporting ?? '', reportingDate: profile.reportingDate ?? '', longevity: null },
    training: { year, missing, done },
    counseling: { latest, thisYear },
    recipients, payroll: pay, insurance,
  };
}

export function createStaffCardStore(transaction) {
  return {
    // `this` is the composed work store: training and counseling come from their own stores.
    async staffCard(profileId, today = seoulToday()) {
      if (typeof profileId !== 'string' || !profileId || profileId.length > 100) throw workError(400, '직원을 확인해 주세요.');
      const year = today.slice(0, 4), month = today.slice(0, 7);
      const base = await transaction(async q => {
        const row = (await q('SELECT payload,anchor_contract_id FROM staff_directory_profiles WHERE id=$1', [profileId])).rows[0];
        if (!row) throw workError(404, '직원을 찾을 수 없습니다.');
        const profile = { ...JSON.parse(row.payload), id: profileId };
        const contracts = (await q('SELECT id,worker_name,worker_birth_date FROM employment_contracts', [])).rows;
        const anchor = contracts.find(c => c.id === row.anchor_contract_id);
        const name = compact(anchor?.worker_name ?? profile.name), birth = anchor?.worker_birth_date ?? profile.birth;
        const contractIds = contracts.filter(c => c.id === row.anchor_contract_id || (compact(c.worker_name) === name && sameBirth(c.worker_birth_date, birth))).map(c => c.id);
        const services = (await q('SELECT recipient_id,payload FROM recipient_service_workers WHERE month=$1', [month])).rows.map(r => ({ recipientId: r.recipient_id, payload: JSON.parse(r.payload) }));
        const recipientNames = Object.fromEntries((await q('SELECT id,name FROM recipients', [])).rows.map(r => [r.id, r.name]));
        const payroll = (await q('SELECT month,payload FROM payroll_months WHERE month<=$1 ORDER BY month DESC LIMIT 12', [month])).rows.map(r => ({ month: r.month, ...JSON.parse(r.payload) }));
        const duties = (await q("SELECT duty,ref,done_at FROM work_duty_checks WHERE duty IN ('insuranceAcq','insuranceLoss')", [])).rows;
        return { profile, identity: { name: anchor?.worker_name ?? profile.name, birth }, contractIds, services, recipientNames, payroll, duties };
      });
      const training = await this.staffTrainingYear(year).catch(() => ({ year, items: [], workers: [] }));
      const counseling = (await this.staffCounselingList().catch(() => ({ records: [] }))).records ?? [];
      return buildStaffCard({ ...base, today, training, counseling });
    },
  };
}
