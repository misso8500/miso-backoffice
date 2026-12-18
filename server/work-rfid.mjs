import { workError } from './work-tasks.mjs';
import { recipientNotDeleted } from './recipient-deletions.mjs';
import { emptyRfidSettings, rfidMonthDates } from '../shared/work-rfid.mjs';
const monthValid = value => typeof value === 'string' && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value);
function document(row) {
  const value = row ? JSON.parse(row.payload) : { settings: emptyRfidSettings(), records: {} };
  return { version: Number(row?.version ?? 0), settings: value.settings, records: value.records };
}
export function createRfidStore(transaction, read) {
  return {
    rfidMonth(month) {
      if (!monthValid(month)) throw workError(400, '조회 월을 확인해 주세요.');
      return read([
        `SELECT id,name,operational_name,service_start_date,service_end_date,enabled FROM recipients WHERE ${recipientNotDeleted()} ORDER BY name,id`,
        'SELECT recipient_id,version,payload FROM work_rfid_months WHERE month=$1',
        'SELECT recipient_ids FROM recipient_service_months WHERE month=$1'
      ], [month]).then(([people, docs, [selection]]) => {
        const selected = new Set(selection ? JSON.parse(selection.recipient_ids) : []);
        const byId = new Map(docs.map(row => [row.recipient_id, row]));
        const rows = people.filter(p => p.enabled || byId.has(p.id)).map(p => ({
          id: p.id, name: p.name, operationalName: p.operational_name || '',
          serviceStartDate: p.service_start_date || '', serviceEndDate: p.service_end_date || '',
          enabled: Boolean(p.enabled), selected: selected.has(p.id), document: document(byId.get(p.id))
        }));
        return { month, rows };
      });
    },
    saveRfid(month, body, current) {
      if (!monthValid(month) || !body || typeof body.recipientId !== 'string' || !Number.isInteger(body.version) || body.version < 0 || !['settings', 'day', 'days'].includes(body.kind)) throw workError(400, 'RFID 저장 내용을 확인해 주세요.');
      const dates = rfidMonthDates(month);
      if (body.kind === 'settings') {
        const s = body.settings;
        if (!s || !['weekdays', 'monSat', 'custom'].includes(s.pattern) || !Array.isArray(s.dates) || s.dates.length > 31 || s.dates.some(d => !dates.includes(d)) || typeof s.notes !== 'string' || s.notes.length > 5000 || !(s.totalDays === null || Number.isInteger(s.totalDays) && s.totalDays >= 0 && s.totalDays <= dates.length) || !(s.totalHours === null || typeof s.totalHours === 'number' && Number.isFinite(s.totalHours) && s.totalHours >= 0 && s.totalHours <= dates.length * 24)) throw workError(400, '총 근무일·시간과 근무 유형을 확인해 주세요.');
      } else if (body.kind === 'days') {
        // Several dates entered on screen are saved together: one request, one transaction, one version check.
        if (!Array.isArray(body.days) || !body.days.length || body.days.length > dates.length || new Set(body.days.map(day => day?.date)).size !== body.days.length || body.days.some(day => !day || !dates.includes(day.date) || typeof day.checked !== 'boolean' || typeof day.note !== 'string' || day.note.length > 5000)) throw workError(400, '체크 날짜와 비고를 확인해 주세요.');
      } else if (!dates.includes(body.date) || typeof body.checked !== 'boolean' || typeof body.note !== 'string' || body.note.length > 5000) throw workError(400, '체크 날짜와 비고를 확인해 주세요.');
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
      if (body.kind === 'day' && body.checked && body.date > today || body.kind === 'days' && body.days.some(day => day.checked && day.date > today)) throw workError(400, '미래 날짜는 확인 완료로 저장할 수 없습니다.');
      return transaction(async q => {
        if (!(await q(`SELECT id FROM recipients WHERE id=$1 AND ${recipientNotDeleted()}`, [body.recipientId])).rows.length) throw workError(404, '수급자를 찾을 수 없습니다.');
        const now = new Date().toISOString();
        await q('INSERT INTO work_rfid_months(month,recipient_id,payload,version,updated_by,updated_at) VALUES($1,$2,$3,0,$4,$5) ON CONFLICT(month,recipient_id) DO NOTHING RETURNING month', [month, body.recipientId, JSON.stringify({ settings: emptyRfidSettings(), records: {} }), current.me.id, now]);
        const old = (await q(`SELECT * FROM work_rfid_months WHERE month=$1 AND recipient_id=$2${q.forUpdate ?? ''}`, [month, body.recipientId])).rows[0];
        if (Number(old.version) !== body.version) throw workError(409, '다른 화면에서 RFID 내역이 변경되었습니다. 입력은 유지됩니다. 최신 내역을 불러온 뒤 다시 확인해 주세요.');
        const payload = document(old);
        if (body.kind === 'settings') payload.settings = { totalDays: body.settings.totalDays, totalHours: body.settings.totalHours, pattern: body.settings.pattern, dates: [...new Set(body.settings.dates)].sort(), notes: body.settings.notes.trim() };
        else for (const day of body.kind === 'days' ? body.days : [body]) payload.records[day.date] = { checked: day.checked, note: day.note.trim(), updatedBy: current.me.id, updatedAt: now };
        const saved = (await q('UPDATE work_rfid_months SET payload=$1,version=version+1,updated_by=$2,updated_at=$3 WHERE month=$4 AND recipient_id=$5 AND version=$6 RETURNING *', [JSON.stringify({ settings: payload.settings, records: payload.records }), current.me.id, now, month, body.recipientId, body.version])).rows[0];
        if (!saved) throw workError(409, 'RFID 내역이 변경되었습니다. 최신 내역을 불러와 주세요.');
        return { month, recipientId: body.recipientId, document: document(saved) };
      });
    }
  };
}
