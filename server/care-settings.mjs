// 연도별 수가·한도·공휴일 설정: 코드 기본값 위에 서버에 저장한 값을 덮어쓴다.
import { resolveRates, describeHolidays, cleanOverrides } from '../shared/care-rates.mjs';
import { workError } from './work-tasks.mjs';

const yearPattern = /^20\d{2}$/;
const parse = (text) => { try { const v = JSON.parse(text); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };

export function careYear(value) {
  if (typeof value !== 'string' || !yearPattern.test(value)) throw workError(400, '연도를 YYYY로 입력해 주세요.');
  return value;
}

export async function loadCareOverrides(q, year) {
  const row = (await q('SELECT payload,version,updated_at FROM care_year_settings WHERE year=$1', [year])).rows[0];
  return { stored: row ? parse(row.payload) : {}, version: Number(row?.version ?? 0), updatedAt: row?.updated_at ?? null };
}

function view(year, loaded) {
  const rates = resolveRates(year, loaded.stored);
  const holidays = describeHolidays(year, loaded.stored);
  return { year: Number(year), rates, holidays, verified: rates.verified, overridden: rates.overridden || holidays.overridden,
    version: loaded.version, updatedAt: loaded.updatedAt };
}

export function createCareSettingsStore(transaction) {
  return {
    async careSettings(yearValue) {
      const year = careYear(yearValue);
      return transaction(async q => view(year, await loadCareOverrides(q, year)));
    },
    async saveCareSettings(yearValue, body, current) {
      const year = careYear(yearValue);
      if (!Number.isInteger(body?.version) || body.version < 0) throw workError(400, '설정 버전을 확인해 주세요.');
      const clean = cleanOverrides(body);
      if (clean.error) throw workError(400, clean.error);
      const payload = JSON.stringify(clean);
      const at = new Date().toISOString();
      return transaction(async q => {
        const row = (await q(`SELECT version FROM care_year_settings WHERE year=$1${q.forUpdate ?? ''}`, [year])).rows[0];
        const version = Number(row?.version ?? 0);
        if (version !== body.version) throw workError(409, '다른 곳에서 먼저 저장했습니다. 새로 불러온 뒤 다시 저장해 주세요.');
        if (row) await q('UPDATE care_year_settings SET payload=$1,version=$2,updated_by=$3,updated_at=$4 WHERE year=$5 AND version=$6 RETURNING year',
          [payload, version + 1, current.me.id, at, year, version]);
        else await q('INSERT INTO care_year_settings(year,payload,version,updated_by,updated_at) VALUES($1,$2,$3,$4,$5) RETURNING year',
          [year, payload, 1, current.me.id, at]);
        return view(year, await loadCareOverrides(q, year));
      });
    },
  };
}
