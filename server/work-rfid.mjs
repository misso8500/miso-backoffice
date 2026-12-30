import {recipientLabels} from '../shared/recipient-labels.mjs';
import {currentCalendars} from './service-calendars.mjs';
import {checkRfid,sameTransfer,blockingRfid} from '../shared/rfid-review.mjs'
import {visibleCareNumber} from './recipient-drafts.mjs'

function saveReview(reviews,body,month,actor,now){
  const {entry,note,index}=body
  const invalid=()=>{throw workError(400,'RFID 원본과 수정 근거 또는 수정 내역을 확인해 주세요.')}
  if(!entry||typeof note!=='string'||!note.trim()||note.length>2000) invalid()
  const {from,to,start,end,worker,kind,line,file}=entry
  const valid=n=>Number.isSafeInteger(n)&&Math.abs(n)<253402300800
  const date=n=>new Date(n*1000).toISOString().slice(0,10)
  if(!valid(from)||!valid(to)||from>=to||!date(from).startsWith(month+'-')||
     [start,end].some(n=>n!==null&&!valid(n))||!Number.isSafeInteger(line)||line<3||
     [worker,kind,file].some(v=>typeof v!=='string'||v.length>300)||!file.trim()) invalid()
  const snapshot={from,to,start,end,worker,kind,line,file,edited:entry.edited===true}
  if(body.kind==='review'){
    if(checkRfid(snapshot)==='정상')invalid()
    if(reviews.some(r=>!r.completion&&r.before.from===from&&r.before.to===to))throw workError(409,'이미 수정 대기 중인 일정입니다.')
    reviews.push({before:snapshot,reason:note.trim(),createdAt:now,createdBy:actor})
    return
  }
  const review=Number.isInteger(index)&&reviews[index]
  if(!review||review.completion||date(review.before.from)!==date(from)||sameTransfer(review.before,snapshot)||checkRfid(snapshot)!=='정상')
    throw workError(400,'같은 날짜의 변경된 정상 전송 건을 확인해 주세요.')
  review.completion={after:snapshot,note:note.trim(),updatedAt:now,updatedBy:actor}
}
import { workError } from './work-tasks.mjs';
import { resolveHolidays } from '../shared/care-rates.mjs';
import { loadCareOverrides } from './care-settings.mjs';
import { recipientNotDeleted } from './recipient-deletions.mjs';
import { emptyRfidSettings, rfidMonthDates } from '../shared/work-rfid.mjs';
const monthValid = value => typeof value === 'string' && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value);
function document(row) {
  const value = row ? JSON.parse(row.payload) : { settings: emptyRfidSettings(), records: {} };
  return { version: Number(row?.version ?? 0), settings: value.settings, records: value.records, reviews: value.reviews ?? [] };
}
function cleanTags(list, date) {
  const invalid = () => { throw workError(400, 'RFID 전송 내역을 확인해 주세요.'); };
  if (!Array.isArray(list) || !list.length || list.length > 100) invalid();
  const valid = n => Number.isSafeInteger(n) && Math.abs(n) < 253402300800;
  return list.map(tag => {
    if (!tag || !valid(tag.from) || !valid(tag.to) || tag.from >= tag.to || new Date(tag.from * 1000).toISOString().slice(0, 10) !== date ||
      [tag.start, tag.end].some(n => n !== null && !valid(n)) || [tag.worker, tag.kind].some(v => typeof v !== 'string' || v.length > 300) ||
      !Number.isSafeInteger(tag.line) || tag.line < 3) invalid();
    const { from, to, start, end, worker, kind, line } = tag;
    return { from, to, start, end, worker, kind, line, edited: tag.edited === true, ...(tag.planned === true ? { planned: true } : {}) };
  });
}
const seoulDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
// 이상 건: 정상이 아닌 전송 중 완료된 수정 기록이 없는 것, 또는 그 날짜에 수정 대기 중인 근거.
function openIssue(doc, date, tags) {
  const day = n => new Date(n * 1000).toISOString().slice(0, 10);
  if (doc.reviews.some(r => !r.completion && day(r.before.from) === date)) return true;
  return (tags ?? []).some(tag => blockingRfid(tag) &&
    !doc.reviews.some(r => r.completion && r.before.from === tag.from && r.before.to === tag.to));
}
// 날짜 묶음 점검: R3 "RFID 점검 안 한 날"과 같은 기준(평일, 그날 기록이 있는 수급자 전원 체크).
async function bulkCheck(transaction, month, body, current) {
  const dates = rfidMonthDates(month), today = seoulDate();
  const weekday = d => ![0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay());
  const picked = body.dates, versions = body.versions, incoming = body.tags ?? {};
  if (!Array.isArray(picked) || !picked.length || picked.length > dates.length || new Set(picked).size !== picked.length ||
    picked.some(d => !dates.includes(d) || !weekday(d)) || !versions || typeof versions !== 'object' || Array.isArray(versions) ||
    Object.values(versions).some(v => !Number.isInteger(v) || v < 0) || typeof incoming !== 'object' || Array.isArray(incoming))
    throw workError(400, '점검할 평일 날짜를 확인해 주세요.');
  if (picked.some(d => d > today)) throw workError(400, '미래 날짜는 확인 완료로 저장할 수 없습니다.');
  const tags = {};
  for (const [id, byDate] of Object.entries(incoming)) {
    if (!byDate || typeof byDate !== 'object') throw workError(400, 'RFID 전송 내역을 확인해 주세요.');
    for (const [d, list] of Object.entries(byDate)) if (picked.includes(d)) (tags[id] ??= {})[d] = cleanTags(list, d);
  }
  return transaction(async q => {
    const holidays = new Set(resolveHolidays(month.slice(0, 4), (await loadCareOverrides(q, month.slice(0, 4))).stored));
    const now = new Date().toISOString();
    const people = (await q(`SELECT id FROM recipients WHERE ${recipientNotDeleted()} ORDER BY id`, [])).rows.map(r => r.id);
    const alive = new Set(people);
    if (Object.keys(tags).some(id => !alive.has(id))) throw workError(404, '수급자를 찾을 수 없습니다.');
    const existing = new Set((await q('SELECT recipient_id FROM work_rfid_months WHERE month=$1', [month])).rows.map(r => r.recipient_id));
    // 행 잠금 순서를 id 순으로 고정한다.
    const docs = new Map();
    for (const id of people) {
      if (!existing.has(id) && !tags[id]) continue;
      if (!existing.has(id)) await q('INSERT INTO work_rfid_months(month,recipient_id,payload,version,updated_by,updated_at) VALUES($1,$2,$3,0,$4,$5) ON CONFLICT(month,recipient_id) DO NOTHING RETURNING month', [month, id, JSON.stringify({ settings: emptyRfidSettings(), records: {} }), current.me.id, now]);
      const row = (await q(`SELECT * FROM work_rfid_months WHERE month=$1 AND recipient_id=$2${q.forUpdate ?? ''}`, [month, id])).rows[0];
      docs.set(id, document(row));
    }
    const checked = [], checkedEmpty = [], skipped = { issue: [], holiday: [] }, touched = new Set();
    for (const d of [...picked].sort()) {
      if (holidays.has(d)) { skipped.holiday.push(d); continue; }
      const targets = [...docs].filter(([id, doc]) => doc.records[d] || tags[id]?.[d]);
      if (!targets.length) {
        // 서비스가 없던 평일: 월 단위 표시로 점검 완료를 남긴다(Ruling K).
        await q('INSERT INTO work_rfid_checked_days(month,date,checked_by,checked_at) VALUES($1,$2,$3,$4) ON CONFLICT(month,date) DO NOTHING RETURNING month', [month, d, current.me.id, now]);
        checkedEmpty.push(d); continue;
      }
      if (targets.some(([id, doc]) => openIssue(doc, d, tags[id]?.[d] ?? doc.records[d]?.tags))) { skipped.issue.push(d); continue; }
      checked.push(d);
      for (const [id, doc] of targets) {
        const old = doc.records[d];
        doc.records[d] = { checked: true, note: old?.note ?? '', updatedBy: current.me.id, updatedAt: now, tags: tags[id]?.[d] ?? old?.tags };
        touched.add(id);
      }
    }
    const documents = {};
    for (const id of touched) {
      const doc = docs.get(id);
      if ((versions[id] ?? 0) !== doc.version) throw workError(409, '다른 화면에서 RFID 내역이 변경되었습니다. 최신 내역을 불러온 뒤 다시 점검해 주세요.');
      const saved = (await q('UPDATE work_rfid_months SET payload=$1,version=version+1,updated_by=$2,updated_at=$3 WHERE month=$4 AND recipient_id=$5 AND version=$6 RETURNING *', [JSON.stringify({ settings: doc.settings, records: doc.records, reviews: doc.reviews }), current.me.id, now, month, id, doc.version])).rows[0];
      if (!saved) throw workError(409, 'RFID 내역이 변경되었습니다. 최신 내역을 불러와 주세요.');
      documents[id] = document(saved);
    }
    return { month, checked, checkedEmpty, skipped, documents };
  });
}
export function createRfidStore(transaction, read) {
  return {
    rfidMonth(month) {
      if (!monthValid(month)) throw workError(400, '조회 월을 확인해 주세요.');
      return read([
        `SELECT id,name,long_term_care_number,birth_date,care_grade,reduction_type,service_start_date,service_end_date,enabled FROM recipients WHERE ${recipientNotDeleted()} ORDER BY name,id`,
        'SELECT recipient_id,version,payload FROM work_rfid_months WHERE month=$1',
        'SELECT recipient_ids FROM recipient_service_months WHERE month=$1', currentCalendars
      ], [month]).then(([people, docs, [selection], calendars]) => {
        const labels=recipientLabels(people);
        const schedules=new Map(calendars.map(row=>[row.recipient_id,JSON.parse(row.payload)]));
        const selected = new Set(selection ? JSON.parse(selection.recipient_ids) : []);
        const byId = new Map(docs.map(row => [row.recipient_id, row]));
        const rows = people.filter(p => p.enabled || byId.has(p.id) || schedules.has(p.id)).map(p => ({
          id: p.id, schedule:schedules.get(p.id)??[], careNumber: visibleCareNumber(p.long_term_care_number), name: p.name, identityLabel: labels.get(p.id) || '', careGrade: p.care_grade || '', reductionType: p.reduction_type || '',
          serviceStartDate: p.service_start_date || '', serviceEndDate: p.service_end_date || '',
          enabled: Boolean(p.enabled), selected: selected.has(p.id), document: document(byId.get(p.id))
        }));
        return { month, rows };
      });
    },
    saveRfid(month, body, current) {
      if (monthValid(month) && body?.kind === 'bulkCheck') return bulkCheck(transaction, month, body, current);
      if (!monthValid(month) || !body || typeof body.recipientId !== 'string' || !Number.isInteger(body.version) || body.version < 0 || !['settings', 'day', 'days','review','resolve'].includes(body.kind)) throw workError(400, 'RFID 저장 내용을 확인해 주세요.');
      const dates = rfidMonthDates(month);
      if (body.kind === 'settings') {
        const s = body.settings;
        if (!s || !['weekdays', 'monSat', 'custom'].includes(s.pattern) || !Array.isArray(s.dates) || s.dates.length > 31 || s.dates.some(d => !dates.includes(d)) || typeof s.notes !== 'string' || s.notes.length > 5000 || !(s.totalDays === null || Number.isInteger(s.totalDays) && s.totalDays >= 0 && s.totalDays <= dates.length) || !(s.totalHours === null || typeof s.totalHours === 'number' && Number.isFinite(s.totalHours) && s.totalHours >= 0 && s.totalHours <= dates.length * 24)) throw workError(400, '총 근무일·시간과 근무 유형을 확인해 주세요.');
      } else if (body.kind === 'days') {
        // Several dates entered on screen are saved together: one request, one transaction, one version check.
        if (!Array.isArray(body.days) || !body.days.length || body.days.length > dates.length || new Set(body.days.map(day => day?.date)).size !== body.days.length || body.days.some(day => !day || !dates.includes(day.date) || typeof day.checked !== 'boolean' || typeof day.note !== 'string' || day.note.length > 5000)) throw workError(400, '체크 날짜와 비고를 확인해 주세요.');
      } else if (body.kind==='day' && (!dates.includes(body.date) || typeof body.checked !== 'boolean' || typeof body.note !== 'string' || body.note.length > 5000)) throw workError(400, '체크 날짜와 비고를 확인해 주세요.');
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
      if (body.kind === 'day' && body.checked && body.date > today || body.kind === 'days' && body.days.some(day => day.checked && day.date > today)) throw workError(400, '미래 날짜는 확인 완료로 저장할 수 없습니다.');
      return transaction(async q => {
        if (!(await q(`SELECT id FROM recipients WHERE id=$1 AND ${recipientNotDeleted()}`, [body.recipientId])).rows.length) throw workError(404, '수급자를 찾을 수 없습니다.');
        const now = new Date().toISOString();
        await q('INSERT INTO work_rfid_months(month,recipient_id,payload,version,updated_by,updated_at) VALUES($1,$2,$3,0,$4,$5) ON CONFLICT(month,recipient_id) DO NOTHING RETURNING month', [month, body.recipientId, JSON.stringify({ settings: emptyRfidSettings(), records: {} }), current.me.id, now]);
        const old = (await q(`SELECT * FROM work_rfid_months WHERE month=$1 AND recipient_id=$2${q.forUpdate ?? ''}`, [month, body.recipientId])).rows[0];
        if (Number(old.version) !== body.version) throw workError(409, '다른 화면에서 RFID 내역이 변경되었습니다. 입력은 유지됩니다. 최신 내역을 불러온 뒤 다시 확인해 주세요.');
        const payload = document(old);
        if (body.kind==='review'||body.kind==='resolve') {
          const person=(await q('SELECT long_term_care_number FROM recipients WHERE id=$1',[body.recipientId])).rows[0]
          if(!body.entry?.number||visibleCareNumber(person.long_term_care_number)?.replace(/\s/g,'').toUpperCase()!==body.entry.number)throw workError(400,'수급자 인정번호를 확인해 주세요.')
          saveReview(payload.reviews,body,month,current.me.id,now)
        }
        else if (body.kind === 'settings') payload.settings = { totalDays: body.settings.totalDays, totalHours: body.settings.totalHours, pattern: body.settings.pattern, dates: [...new Set(body.settings.dates)].sort(), notes: body.settings.notes.trim() };
        else for (const day of body.kind === 'days' ? body.days : [body]) {
          let tags=payload.records[day.date]?.tags
          if(day.tags!==undefined){
            const invalid=()=>{throw workError(400,'RFID 전송 내역을 확인해 주세요.')}
            if(!Array.isArray(day.tags)||!day.tags.length||day.tags.length>100)invalid()
            tags=day.tags.map(tag=>{
              const valid=n=>Number.isSafeInteger(n)&&Math.abs(n)<253402300800
              if(!tag||!valid(tag.from)||!valid(tag.to)||tag.from>=tag.to||new Date(tag.from*1000).toISOString().slice(0,10)!==day.date||
                [tag.start,tag.end].some(n=>n!==null&&!valid(n))||[tag.worker,tag.kind].some(v=>typeof v!=='string'||v.length>300)||
                !Number.isSafeInteger(tag.line)||tag.line<3)invalid()
              const {from,to,start,end,worker,kind,line}=tag
              return {from,to,start,end,worker,kind,line,edited:tag.edited===true}
            })
          }
          payload.records[day.date] = { checked: day.checked, note: day.note.trim(), updatedBy: current.me.id, updatedAt: now, tags };
        }
        const saved = (await q('UPDATE work_rfid_months SET payload=$1,version=version+1,updated_by=$2,updated_at=$3 WHERE month=$4 AND recipient_id=$5 AND version=$6 RETURNING *', [JSON.stringify({ settings: payload.settings, records: payload.records, reviews:payload.reviews }), current.me.id, now, month, body.recipientId, body.version])).rows[0];
        if (!saved) throw workError(409, 'RFID 내역이 변경되었습니다. 최신 내역을 불러와 주세요.');
        return { month, recipientId: body.recipientId, document: document(saved) };
      });
    }
  };
}
