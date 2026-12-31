import {copayTotals} from '../shared/copay-carryover.mjs';
import { randomUUID } from 'node:crypto';
import { workError } from './work-tasks.mjs';
import { defaultPayrollSettings, workerLedger } from '../shared/payroll-rules.mjs';
import { parsePayrollLedgerWorkbook } from './payroll-history-import.mjs';
import { reconcileMonth } from '../shared/payroll-reconcile.mjs';

// 급여 월 저장 구조 2: 근무시간 행·덮어쓰기를 저장하고, 확정 시 서버가 다시 계산해 스냅샷으로 잠근다.
// 옛 payload(entries/workRows/reviews 또는 배열)는 legacy로 그대로 보존한다.

const MAX = 9999999999;
const invalid = message => { throw workError(400, message); };
const conflict = message => { throw workError(409, message); };
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const string = (value, limit = 200) => {
  if (typeof value !== 'string' || value.length > limit) invalid('입력 형식이나 길이를 확인해 주세요.');
  return value.trim();
};
const array = (value, limit) => {
  if (!Array.isArray(value) || value.length > limit) invalid('입력 행 수를 확인해 주세요.');
  return value;
};
const amount = (value, message) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX) invalid(message);
  return value;
};
const integer = (value, message, max = MAX) => {
  if (!Number.isSafeInteger(value) || value < 0 || value > max) invalid(message);
  return value;
};
const halfHours = (value, message) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 744 || !Number.isInteger(value * 2)) invalid(message);
  return value;
};
const checkVersion = body => {
  if (!isObject(body) || !Number.isSafeInteger(body.version) || body.version < 0) invalid('조회 버전을 확인해 주세요.');
  return body.version;
};
const checkMonth = month => {
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month ?? '')) invalid('조회 연월을 확인해 주세요.');
  return month;
};
const checkYear = year => {
  if (!/^[1-9]\d{3}$/.test(String(year ?? ''))) invalid('조회 연도를 확인해 주세요.');
  return Number(year);
};
/** 실제 달력 날짜(YYYY-MM-DD)인지: 2026-13-01·2026-02-30은 false(예외를 내지 않는다). */
const realDate = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
};
const checkWorkerKey = key => {
  const workerKey = string(key, 500);
  if (!workerKey) invalid('근로자를 확인해 주세요.');
  return workerKey;
};

const TERM_KEYS = ['wage', 'taxableExtra', 'meal', 'otherNonTaxable', 'travel', 'vehiclePerVisit', 'vehicleMonthly'];
const ITEM_KEYS = ['base', 'weeklyHoliday', 'weeklyHolidayHours', 'annualLeave', 'holiday', 'laborDay', 'longevity', 'severe', 'education', 'vehicle', 'meal', 'otherNonTaxable'];
const OVERRIDE_PATHS = new Set([...ITEM_KEYS.map(k => `items.${k}`),
  ...['incomeTax', 'localTax', 'pension', 'health', 'care', 'employment'].map(k => `deductions.${k}`), 'copay']);

function normalizeRows(rows) {
  const ids = new Set(), keys = new Set();
  const message = '근무시간 행의 시간·횟수·금액을 확인해 주세요. 시간은 0~744시간, 0.5시간 단위입니다.';
  return array(rows, 5000).map(row => {
    if (!isObject(row)) invalid(message);
    const id = string(row.id, 80), workerKey = checkWorkerKey(row.workerKey);
    if (!id || ids.has(id)) invalid('근무시간 행 번호가 중복되었습니다.');
    ids.add(id);
    const recipientId = string(row.recipientId), care = string(row.care, 50);
    const key = JSON.stringify([workerKey, recipientId, care]);
    if (keys.has(key)) invalid('같은 근로자·수급자·구분 행이 중복되었습니다.');
    keys.add(key);
    if (typeof row.fixed !== 'boolean' || ![null, true, false].includes(row.fullAttendance)) invalid(message);
    const optional = value => value === null ? null : amount(value, message);
    let terms = null;
    if (row.terms !== null) {
      if (!isObject(row.terms)) invalid('계약 금액을 확인해 주세요.');
      // vehicleMonthly는 나중에 더한 값이라 옛 행에는 없다: 없으면 0.
      terms = Object.fromEntries(TERM_KEYS.map(k => [k, amount(k === 'vehicleMonthly' ? row.terms[k] ?? 0 : row.terms[k], '계약 금액을 확인해 주세요.')]));
    }
    return {
      id, workerKey, workerName: string(row.workerName, 100), birth: string(row.birth, 20), contractId: string(row.contractId),
      recipientId, recipientName: string(row.recipientName, 100), care, fixed: row.fixed,
      hours: row.hours === null ? null : halfHours(row.hours, message),
      holidayHours: halfHours(row.holidayHours, message), laborDayHours: halfHours(row.laborDayHours, message),
      visits: optional(row.visits), expectedVisits: optional(row.expectedVisits), fullAttendance: row.fullAttendance,
      vehicleTrips: amount(row.vehicleTrips, message), longevityRatio: amount(row.longevityRatio, message),
      educationPay: amount(row.educationPay, message), terms
    };
  });
}

function normalizeOverrides(overrides) {
  const message = '덮어쓴 값을 확인해 주세요.';
  if (overrides === undefined) return {};
  if (!isObject(overrides) || Object.keys(overrides).length > 5000) invalid(message);
  return Object.fromEntries(Object.entries(overrides).map(([workerKey, values]) => {
    if (!isObject(values)) invalid(message);
    return [checkWorkerKey(workerKey), Object.fromEntries(Object.entries(values).map(([path, value]) => {
      if (!OVERRIDE_PATHS.has(path) || typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > MAX) invalid(message);
      return [path, value];
    }))];
  }));
}

// 날짜별 조정: rowId → 날짜 → { hours, reason, by, at }. by·at은 서버가 정한다(바뀌지 않은 칸은 옛 값을 유지).
function normalizeDayAdjust(value, rows, month, old, by) {
  const message = '날짜별 근로시간을 확인해 주세요. 시간은 0~24시간, 0.5시간 단위이고 사유는 1~200자입니다.';
  const ids = new Set(rows.map(row => row.id));
  if (value === undefined) return Object.fromEntries(Object.entries(old).filter(([id]) => ids.has(id)));
  if (!isObject(value) || Object.keys(value).length > 5000) invalid(message);
  const now = new Date().toISOString();
  const result = {};
  for (const [rowId, days] of Object.entries(value)) {
    if (!ids.has(rowId) || !isObject(days) || Object.keys(days).length > 31) invalid(message);
    const kept = {};
    for (const [date, entry] of Object.entries(days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !date.startsWith(month + '-') || Number.isNaN(Date.parse(date)) ||
        !realDate(date) || !isObject(entry)) invalid(message);
      const hours = entry.hours;
      if (typeof hours !== 'number' || !Number.isFinite(hours) || hours < 0 || hours > 24 || !Number.isInteger(hours * 2)) invalid(message);
      const reason = typeof entry.reason === 'string' ? entry.reason.trim() : '';
      if (!reason || reason.length > 200) invalid(message);
      const before = old[rowId]?.[date];
      kept[date] = before && before.hours === hours && before.reason === reason ? before : { hours, reason, by, at: now };
    }
    if (Object.keys(kept).length) result[rowId] = kept;
  }
  return result;
}

// 조정 전 월 시간: 첫 조정 전의 값을 보관해 마지막 조정을 지우면 되돌린다. 조정이 있는 행만 둔다.
function normalizeDayBase(value, dayAdjust, old) {
  const message = '날짜별 조정 전 시간을 확인해 주세요.';
  const source = value === undefined ? old : value;
  if (!isObject(source)) invalid(message);
  const result = {};
  for (const [rowId, hours] of Object.entries(source)) {
    if (!dayAdjust[rowId]) continue;
    if (hours !== null) halfHours(hours, message);
    result[rowId] = hours;
  }
  return result;
}

function normalizeSettings(year, settings) {
  if (!isObject(settings)) invalid('연도 설정을 확인해 주세요.');
  const rate = key => {
    const value = settings[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) invalid('요율은 0과 1 사이 값으로 입력해 주세요.');
    return value;
  };
  const whole = key => integer(settings[key], '금액과 시간은 0 이상 정수로 입력해 주세요.');
  let previousTo = -Infinity;
  const taxTable = array(settings.taxTable, 2000).map(row => {
    if (!isObject(row)) invalid('간이세액표를 확인해 주세요.');
    const from = integer(row.from, '간이세액표 구간을 확인해 주세요.'), to = integer(row.to, '간이세액표 구간을 확인해 주세요.');
    if (from >= to || from < previousTo) invalid('간이세액표 구간은 시작<끝, 오름차순으로 입력해 주세요.');
    previousTo = to;
    const amounts = array(row.amounts, 20).map(value => integer(value, '간이세액표 세액을 확인해 주세요.'));
    return { from, to, amounts };
  });
  return {
    year,
    minimumWage: whole('minimumWage'), baseHours: whole('baseHours'), annualLeaveRate: whole('annualLeaveRate'), longevityUnit: whole('longevityUnit'),
    pension: rate('pension'), health: rate('health'), careRatio: rate('careRatio'), employment: rate('employment'),
    employerEmployment: rate('employerEmployment'), accident: rate('accident'),
    taxTable, slipNotes: string(settings.slipNotes, 2000)
  };
}

function normalizeProfile(profile) {
  const message = '근로자 급여 정보를 확인해 주세요.';
  if (!isObject(profile) || !isObject(profile.insured) || !isObject(profile.severe) || !isObject(profile.fixedDeductions)) invalid(message);
  const bool = value => { if (typeof value !== 'boolean') invalid(message); return value; };
  if (!Number.isSafeInteger(profile.dependents) || profile.dependents < 1 || profile.dependents > 20) invalid('공제대상가족 수는 1~20명으로 입력해 주세요.');
  if (![null, true, false].includes(profile.severance)) invalid(message);
  const severe = Object.entries(profile.severe);
  if (severe.length > 500) invalid(message);
  const fixed = Object.entries(profile.fixedDeductions);
  if (fixed.some(([key]) => !['pension', 'health', 'care', 'employment'].includes(key))) invalid(message);
  return {
    dependents: profile.dependents, longevity: bool(profile.longevity),
    severe: Object.fromEntries(severe.map(([id, value]) => [string(id), integer(value, message)])),
    insured: { pension: bool(profile.insured.pension), health: bool(profile.insured.health), employment: bool(profile.insured.employment) },
    severance: profile.severance,
    fixedDeductions: Object.fromEntries(fixed.filter(([, value]) => value !== null && value !== undefined).map(([key, value]) => [key, integer(value, message)])),
    position: string(profile.position ?? '', 100)
  };
}

const emptyMonth = () => ({ status: 'draft', rows: [], overrides: {}, dayAdjust: {}, dayAdjustBase: {}, snapshot: null, corrections: [], history: [], legacy: null });
function unpackMonth(row) {
  if (!row) return { version: 0, ...emptyMonth(), updatedAt: null };
  const payload = JSON.parse(row.payload);
  const data = isObject(payload) && payload.schema === 2
    ? { ...emptyMonth(), ...Object.fromEntries(Object.keys(emptyMonth()).filter(k => payload[k] !== undefined).map(k => [k, payload[k]])) }
    : { ...emptyMonth(), legacy: payload };
  return { version: Number(row.version), ...data, updatedAt: row.updated_at };
}
const packMonth = data => JSON.stringify({ schema: 2, ...Object.fromEntries(Object.keys(emptyMonth()).map(k => [k, data[k]])) });

export function createPayrollStore(transaction, read, postgres) {
  const provider = `${postgres ? 'payload::jsonb' : 'payload'} -> 'meta' ->> 'provider'`;
  const monthSql = 'SELECT version,payload,updated_at FROM payroll_months WHERE month=$1';
  async function writeMonth(q, month, version, current, mutate) {
    const old = (await q(`SELECT * FROM payroll_months WHERE month=$1${q.forUpdate || ''}`, [month])).rows[0];
    if (Number(old?.version ?? 0) !== version) conflict('다른 사용자가 이 달의 급여대장을 변경했습니다. 최신 자료를 확인해 주세요.');
    const next = await mutate(unpackMonth(old));
    const now = new Date().toISOString();
    const saved = old
      ? await q('UPDATE payroll_months SET payload=$2,updated_by=$3,updated_at=$4,version=version+1 WHERE month=$1 AND version=$5 RETURNING *', [month, packMonth(next), current.me.id, now, version])
      : await q('INSERT INTO payroll_months(month,version,payload,updated_by,updated_at) VALUES($1,1,$2,$3,$4) ON CONFLICT(month) DO NOTHING RETURNING *', [month, packMonth(next), current.me.id, now]);
    if (!saved.rowCount) conflict('다른 사용자가 이 달의 급여대장을 변경했습니다. 최신 자료를 확인해 주세요.');
    return unpackMonth(saved.rows[0]);
  }
  async function readSettings(q, year) {
    const row = (await q(settingsSql, [year])).rows[0];
    return settingsEntry(row,year);
  }
  const settingsSql = 'SELECT version,payload FROM payroll_settings WHERE year=$1';
  function settingsEntry(row,year) {
    return row ? { version: Number(row.version), settings: JSON.parse(row.payload) } : { version: 0, settings: defaultPayrollSettings(year) };
  }
  async function writeVersioned(q, table, column, key, version, payload, current) {
    const now = new Date().toISOString(), text = JSON.stringify(payload);
    const saved = version === 0
      ? await q(`INSERT INTO ${table}(${column},version,payload,updated_by,updated_at) VALUES($1,1,$2,$3,$4) ON CONFLICT(${column}) DO NOTHING RETURNING *`, [key, text, current.me.id, now])
      : await q(`UPDATE ${table} SET payload=$2,updated_by=$3,updated_at=$4,version=version+1 WHERE ${column}=$1 AND version=$5 RETURNING *`, [key, text, current.me.id, now, version]);
    if (!saved.rowCount) conflict('다른 사용자가 먼저 변경했습니다. 최신 자료를 확인해 주세요.');
    return Number(saved.rows[0].version);
  }

  return {
    async payrollMonth(month) {
      checkMonth(month);
      const [[row], [institution]] = await read([
        monthSql,
        `SELECT ${provider} AS name FROM copay_months WHERE (${provider}) <> '' ORDER BY month DESC LIMIT 1`
      ], [month]);
      return { ...unpackMonth(row), institution: { name: institution?.name ?? '' } };
    },
    async payrollPreviousHours(month) {
      checkMonth(month);
      const [[row]] = await read([monthSql], [month]);
      return { rows: unpackMonth(row).rows.map(({workerKey, recipientId, care, hours}) =>
        ({workerKey, recipientId, care, hours})) };
    },
    async savePayrollMonth(month, body, current) {
      checkMonth(month);
      const version = checkVersion(body);
      const rows = normalizeRows(body.rows);
      const overrides = normalizeOverrides(body.overrides);
      return transaction(async q => {
        const ids = [...new Set(rows.map(r => r.contractId).filter(Boolean))];
        if (ids.length) {
          const params = ids.map((_, index) => '$' + (index + 1)).join(',');
          const contracts = (await q(`SELECT is_draft, contract_start_date, contract_end_date
            FROM employment_contracts WHERE id IN (${params})`, ids)).rows;
          if (contracts.length !== ids.length || contracts.some(c => c.is_draft || !c.contract_start_date ||
              c.contract_start_date > month + '-31' || (c.contract_end_date && c.contract_end_date < month + '-01'))) {
            invalid('해당 월의 근로계약서를 확인해 주세요.');
          }
        }
        return writeMonth(q, month, version, current, old => {
          if (old.status !== 'draft') conflict('확정한 달은 수정할 수 없습니다. 확정을 해제한 뒤 수정해 주세요.');
          const dayAdjust = normalizeDayAdjust(body.dayAdjust, rows, month, old.dayAdjust ?? {}, current.me.id);
          for (const row of rows) {
            const days = dayAdjust[row.id];
            if (!days) continue;
            const total = Object.values(days).reduce((sum, entry) => sum + entry.hours, 0);
            if (row.fixed || row.hours == null || row.hours < total - 0.01) invalid('날짜별 조정과 월 시간이 맞지 않습니다.');
          }
          return { ...old, rows, overrides, dayAdjust, dayAdjustBase: normalizeDayBase(body.dayAdjustBase, dayAdjust, old.dayAdjustBase ?? {}) };
        });
      });
    },
    async confirmPayrollMonth(month, body, current) {
      checkMonth(month);
      const version = checkVersion(body);
      return transaction(async q => {
        const { settings } = await readSettings(q, Number(month.slice(0, 4)));
        const profiles = new Map((await q('SELECT worker_key,payload FROM payroll_worker_profiles', [])).rows.map(r => [r.worker_key, JSON.parse(r.payload)]));
        const copayRow = (await q('SELECT payload FROM copay_months WHERE month=$1', [month])).rows[0];
        const copays = {};
        for (const r of copayTotals(copayRow ? JSON.parse(copayRow.payload).rows ?? [] : [])) if (r?.recipientId) copays[r.recipientId] = Number(r.copay) || 0;
        return writeMonth(q, month, version, current, old => {
          if (old.status !== 'draft') conflict('이미 확정한 달입니다.');
          if (!old.rows.length) invalid('확정할 근무시간 행이 없습니다.');
          const groups = new Map();
          for (const row of old.rows) groups.set(row.workerKey, [...(groups.get(row.workerKey) ?? []), row]);
          // 프로필이 없으면 미가입으로 계산되므로 확정하지 않는다.
          const missing = [...groups.keys()].filter(key => !profiles.has(key)).length;
          if (missing) invalid(`근로자 급여 정보 미입력 ${missing}명`);
          // 가족요양 본인부담금은 수급자별 한 번만 공제한다: 한 수급자가 여러 근로자에 걸리면 중복 공제된다.
          const familyWorkers = new Map();
          for (const row of old.rows) if (String(row.care).startsWith('가족') && row.recipientId) {
            familyWorkers.set(row.recipientId, new Set([...(familyWorkers.get(row.recipientId) ?? []), row.workerKey]));
          }
          const shared = [...familyWorkers.values()].filter(workers => workers.size > 1).length;
          if (shared) invalid(`확인 필요: 가족요양 수급자 ${shared}명이 여러 근로자에 연결되어 본인부담금이 중복 공제됩니다.`);
          const lines = [...groups].map(([key, rows]) => workerLedger(rows, profiles.get(key), settings, copays, old.overrides[key] ?? {}));
          const pending = lines.filter(line => line.issues.length).length;
          if (pending) invalid(`확인 필요 ${pending}명`);
          const at = new Date().toISOString();
          const usedProfiles = Object.fromEntries([...groups.keys()].map(key => [key, profiles.get(key)]));
          const usedCopays = Object.fromEntries([...familyWorkers.keys()].map(id => [id, copays[id] ?? 0]));
          return { ...old, status: 'confirmed', snapshot: { settings, profiles: usedProfiles, copays: usedCopays, lines, confirmedAt: at, confirmedBy: current.me.id },
            history: [...old.history, { at, by: current.me.id, action: 'confirm' }] };
        });
      });
    },
    async reopenPayrollMonth(month, body, current) {
      checkMonth(month);
      const version = checkVersion(body);
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
      if (!reason || reason.length > 500) invalid('확정 해제 사유를 1~500자로 입력해 주세요.');
      return transaction(q => writeMonth(q, month, version, current, old => {
        if (old.status === 'draft') conflict('확정하지 않은 달입니다.');
        // 가져온 지난 급여는 스냅샷이 지급 내역의 유일한 기록이다.
        if (old.status === 'imported') conflict('가져온 지난 급여는 확정 해제할 수 없습니다.');
        if (old.corrections.some(item => item?.kind === 'adjust' && item.status !== 'checked')) conflict('정정 처리 중인 건이 있습니다.');
        return { ...old, status: 'draft', snapshot: null,
          history: [...old.history, { at: new Date().toISOString(), by: current.me.id, action: 'reopen', reason, previousSnapshot: old.snapshot }] };
      }));
    },
    // 확정 후 정정: 확정 행·스냅샷은 그대로 두고 corrections에 덧붙인다. 가져온 착오분(kind 없음)은 건드리지 않는다.
    async addPayrollCorrection(month, body, current) {
      checkMonth(month);
      const version = checkVersion(body);
      const workerKey = checkWorkerKey(body.workerKey);
      const corrected = Math.round(amount(body.corrected, '정정 금액을 확인해 주세요.'));
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
      if (!reason || reason.length > 500) invalid('정정 사유를 1~500자로 입력해 주세요.');
      const evidence = body.evidence === undefined ? '' : string(body.evidence, 1000);
      return transaction(q => writeMonth(q, month, version, current, old => {
        if (old.status !== 'confirmed' && old.status !== 'imported') conflict('확정한 달에만 정정을 남길 수 있습니다.');
        const line = old.snapshot?.lines?.find(item => item.workerKey === workerKey);
        if (!line) invalid('확정 급여대장에 없는 근로자입니다.');
        // 원래 금액은 그 근로자의 마지막 정정 금액, 없으면 확정 실지급액이다.
        const last = old.corrections.filter(item => item?.kind === 'adjust' && item.workerKey === workerKey).at(-1);
        const original = last ? last.corrected : Math.round(Number(line.net) || 0);
        if (body.original !== undefined && body.original !== original) invalid('원래 금액이 최신 지급액과 다릅니다.');
        const diff = corrected - original;
        if (!diff) invalid('원래 금액과 정정 금액이 같습니다.');
        const entry = { id: randomUUID(), kind: 'adjust', workerKey, workerName: line.workerName ?? '', original, corrected, diff: Math.abs(diff),
          direction: diff > 0 ? 'pay' : 'recover', reason, evidence, transferDate: null, status: 'requested', by: current.me.id, at: new Date().toISOString() };
        return { ...old, corrections: [...old.corrections, entry] };
      }));
    },
    async updatePayrollCorrection(month, id, body, current) {
      checkMonth(month);
      const version = checkVersion(body);
      const next = body.status;
      if (next !== 'done' && next !== 'checked') invalid('바꿀 상태를 확인해 주세요.');
      const transferDate = body.transferDate == null || body.transferDate === '' ? null : body.transferDate;
      if (transferDate !== null && !realDate(transferDate)) invalid('이체일을 확인해 주세요.');
      return transaction(q => writeMonth(q, month, version, current, old => {
        if (old.status !== 'confirmed' && old.status !== 'imported') conflict('확정한 달에만 정정을 바꿀 수 있습니다.');
        const index = old.corrections.findIndex(item => item?.kind === 'adjust' && item.id === id);
        if (index < 0) throw workError(404, '정정 기록을 찾지 못했습니다.');
        const item = old.corrections[index];
        if ((next === 'done' && item.status !== 'requested') || (next === 'checked' && item.status !== 'done')) conflict('정정 상태는 앞으로만 바꿀 수 있습니다.');
        const at = new Date().toISOString();
        const changed = next === 'done'
          ? { ...item, status: 'done', transferDate: transferDate ?? at.slice(0, 10), doneBy: current.me.id, doneAt: at }
          : { ...item, status: 'checked', checkedBy: current.me.id, checkedAt: at };
        return { ...old, corrections: old.corrections.map((c, i) => i === index ? changed : c) };
      }));
    },
    async importPayrollHistory(body, current) {
      if (!isObject(body) || typeof body.file !== 'string' || body.file.length > 2800000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(body.file)) invalid('2MB 이하의 엑셀 파일을 선택해 주세요.');
      const filename = typeof body.filename === 'string' ? body.filename.trim().slice(0, 200) : '';
      const apply = body.apply === true;
      if (apply && body.acknowledged !== true) invalid('미리보기에서 월별 합계를 확인한 뒤 가져와 주세요.');
      const upTo = apply || body.upTo !== undefined ? checkMonth(body.upTo) : null;
      const parsed = await parsePayrollLedgerWorkbook(Buffer.from(body.file, 'base64'));
      return transaction(async q => {
        const existing = new Map();
        for (const { month } of parsed.months) {
          const row = (await q(`SELECT * FROM payroll_months WHERE month=$1${apply ? q.forUpdate || '' : ''}`, [month])).rows[0];
          existing.set(month, unpackMonth(row));
        }
        const skipReason = month => {
          const old = existing.get(month);
          if (upTo && month > upTo) return `${upTo} 이후 달은 가져오지 않습니다(제품에서 계산).`;
          if (old.status === 'confirmed') return '이미 확정한 달입니다.';
          if (old.status === 'imported') return '이미 가져온 달입니다.';
          if (old.rows.length) return '작성 중인 근무시간 행이 있습니다. 행을 비운 뒤 가져와 주세요.';
          return '';
        };
        const months = parsed.months.map(m => ({ month: m.month, sheet: m.sheet, lines: m.lines, totals: m.totals, sourceTotals: m.sourceTotals, difference: m.difference,
          status: existing.get(m.month).status, skip: skipReason(m.month) }));
        const result = { months, corrections: parsed.corrections, taxTable: parsed.taxTable, ignoredSheets: parsed.skipped, warnings: parsed.warnings };
        if (!apply) return result;
        const targets = months.filter(m => !m.skip);
        const skipped = months.filter(m => m.skip).map(m => ({ month: m.month, reason: m.skip }));
        // 간이세액표는 그 해 설정이 비어 있을 때만 채운다. 검증은 연도 설정 저장과 같은 함수로 한다.
        const settingsByYear = new Map(), taxTableFilled = [];
        for (const year of new Set(targets.map(m => Number(m.month.slice(0, 4))))) {
          let { version, settings } = await readSettings(q, year);
          if (parsed.taxTable && !settings.taxTable?.length) {
            settings = normalizeSettings(year, { ...settings, taxTable: parsed.taxTable });
            await writeVersioned(q, 'payroll_settings', 'year', year, version, settings, current);
            taxTableFilled.push(year);
          }
          settingsByYear.set(year, settings);
        }
        const at = new Date().toISOString(), imported = [];
        for (const m of targets) {
          const corrections = parsed.corrections.filter(c => c.month === m.month);
          await writeMonth(q, m.month, existing.get(m.month).version, current, old => ({ ...old, status: 'imported', rows: [], overrides: {},
            snapshot: { settings: settingsByYear.get(Number(m.month.slice(0, 4))), lines: m.lines, profiles: {}, copays: {}, confirmedAt: at, confirmedBy: current.me.id },
            corrections: [...old.corrections, ...corrections],
            history: [...old.history, { at, by: current.me.id, action: 'import', filename, sheet: m.sheet, totals: m.totals, sourceTotals: m.sourceTotals, corrections: corrections.length }] }));
          imported.push(m.month);
        }
        const correctionsSkipped = parsed.corrections.filter(c => !imported.includes(c.month))
          .map(c => ({ month: c.month, workerName: c.workerName, reason: '이 달을 이번에 가져오지 않아 정정 기록을 붙이지 않았습니다.' }));
        return { ...result, imported, skipped, correctionsSkipped, taxTableFilled };
      });
    },
    // 급여 계산 대조(개발자 화면): 그 해 가져온 달을 현재 연도 설정·근로자 급여 정보로 다시 계산해 맞춰 본다. 쓰지 않는다.
    // 응답에 생년월일·근로자 키를 넣지 않는다.
    async payrollReconcile(year) {
      const y = checkYear(year);
      const [monthRows, [settingsRow], profileRows] = await read([
        'SELECT month,version,payload,updated_at FROM payroll_months WHERE month LIKE $1 ORDER BY month',
        'SELECT version,payload FROM payroll_settings WHERE year=$2',
        'SELECT worker_key,payload FROM payroll_worker_profiles'
      ], [`${y}-%`, y]);
      const { settings } = settingsEntry(settingsRow, y);
      const profiles = Object.fromEntries(profileRows.map(r => [r.worker_key, JSON.parse(r.payload)]));
      const months = monthRows.map(row => ({ month: row.month, ...unpackMonth(row) })).filter(m => m.status === 'imported' && m.snapshot?.lines)
        .map(m => ({ month: m.month, ...reconcileMonth(m.snapshot.lines, settings, profiles) }));
      return { year: y, taxTable: settings.taxTable.length > 0, months };
    },
    async payrollSettings(year) {
      const y = checkYear(year);
      const [[row]] = await read([settingsSql], [y]);
      return settingsEntry(row, y);
    },
    async savePayrollSettings(year, body, current) {
      const y = checkYear(year);
      const version = checkVersion(body);
      const settings = normalizeSettings(y, body.settings);
      return transaction(async q => ({ version: await writeVersioned(q, 'payroll_settings', 'year', y, version, settings, current), settings }));
    },
    async payrollProfiles() {
      const [rows] = await read(['SELECT worker_key,version,payload FROM payroll_worker_profiles ORDER BY worker_key']);
      return { profiles: Object.fromEntries(rows.map(r => [r.worker_key, {
        version: Number(r.version), profile: JSON.parse(r.payload)
      }])) };
    },
    async savePayrollProfile(workerKey, body, current) {
      const key = checkWorkerKey(workerKey);
      const version = checkVersion(body);
      const profile = normalizeProfile(body.profile);
      return transaction(async q => ({ version: await writeVersioned(q, 'payroll_worker_profiles', 'worker_key', key, version, profile, current), profile }));
    }
  };
}
