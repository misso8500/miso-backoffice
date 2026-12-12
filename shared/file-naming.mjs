// File naming rules for the Drive inbox: 대상이름_주제1_주제2_[주제3_]날짜[_쪽].확장자
// The browser (rule preview) and the server (inbox check) share this code.

export const supportedExtensions = ['jpg', 'jpeg', 'png', 'webp', 'pdf'];
export const targetTypes = { recipient: '수급자', staff: '근로자', center: '센터' };
export const dateFormats = { issued: '발행일', period: '인정기간', none: '없음' };
export const subModes = { none: '쓰지 않음', optional: '선택', required: '필수' };
export const pageModes = { none: '쓰지 않음', multi: '여러 장' };
export const linkKinds = { recipientDocument: '수급자 서류', staffDocument: '직원 서류', training: '법정의무교육', none: '연결 안 함' };

// Mac and phone uploads often use decomposed Hangul (NFD); spaces inside a field are ignored.
export const squash = value => String(value ?? '').normalize('NFC').replace(/\s+/g, '');

function validDate(text) {
  if (!/^\d{8}$/.test(text)) return false;
  const value = `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6)}`;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export function splitExtension(name) {
  const text = String(name ?? '').normalize('NFC').trim();
  const match = /^(.*)\.([A-Za-z0-9]{1,10})$/.exec(text);
  return match ? { stem: match[1], ext: match[2].toLowerCase() } : { stem: text, ext: '' };
}

const fail = (reason, field) => ({ ok: false, reason, field });

/** Reads a canonical file name. Rules are matched by 주제1 + 주제2 (or a former 주제2 name). */
export function parseCanonicalName(name, rules) {
  const { stem, ext } = splitExtension(name);
  if (!ext) return fail('확장자가 없습니다', 'ext');
  if (!supportedExtensions.includes(ext)) return fail('지원하지 않는 형식입니다', 'ext');
  const tokens = stem.split('_').map(squash);
  if (tokens.length < 3) return fail('칸이 부족합니다 (이름_주제1_주제2_날짜)', 'format');
  if (tokens.some(token => !token)) return fail('빈 칸이 있습니다 (밑줄이 연달아 있음)', 'format');
  const [person, topic1, topic2] = tokens;
  const matching = rules.filter(rule => squash(rule.topic1) === topic1 &&
    [rule.topic2, ...(rule.formerNames ?? [])].some(value => squash(value) === topic2));
  const rule = matching.find(item => item.active) ?? matching[0];
  if (!rule) return fail(`규칙에 없는 주제입니다 (${topic1}_${topic2})`, 'topic');
  if (!rule.active) return fail('중지된 규칙입니다', 'topic');
  const rest = tokens.slice(3);
  let sub = '', date = '', period = null, page = '';
  const values = (rule.sub?.values ?? []).map(squash);
  if (rule.sub?.mode === 'required') {
    if (!values.includes(rest[0])) return fail(`세부 구분이 필요합니다 (${(rule.sub.values ?? []).join(', ')})`, 'sub');
    sub = rest.shift();
  } else if (rule.sub?.mode === 'optional' && values.includes(rest[0])) sub = rest.shift();
  if (rule.dateFormat === 'issued') {
    const token = rest.shift();
    if (!token) return fail('발행일이 없습니다 (YYYYMMDD)', 'date');
    if (!validDate(token)) return fail('발행일 형식이 틀렸습니다 (YYYYMMDD)', 'date');
    date = token;
  } else if (rule.dateFormat === 'period') {
    const token = rest.shift();
    const match = /^(\d{8})~(\d{8})$/.exec(token ?? '');
    if (!token) return fail('인정기간이 없습니다 (YYYYMMDD~YYYYMMDD)', 'date');
    if (!match || !validDate(match[1]) || !validDate(match[2])) return fail('인정기간 형식이 틀렸습니다 (YYYYMMDD~YYYYMMDD)', 'date');
    if (match[1] > match[2]) return fail('인정기간 시작일이 종료일보다 늦습니다', 'date');
    period = { start: match[1], end: match[2] }; date = token;
  }
  if (rule.pages === 'multi') {
    const token = rest.shift();
    if (!/^\d{2}$/.test(token ?? '') || token === '00') return fail('쪽 번호가 필요합니다 (01~99)', 'page');
    page = token;
  }
  if (rest.length) return fail(`남는 칸이 있습니다 (${rest.join('_')})`, 'format');
  return { ok: true, rule, personName: person, sub, date, period, page, ext };
}

/** Rebuilds the canonical name, using the mapped person's directory name when given. */
export function canonicalName(parsed, personName = parsed.personName) {
  const { rule } = parsed;
  const parts = [squash(personName), rule.topic1, rule.topic2, parsed.sub, parsed.date, parsed.page].filter(Boolean);
  return `${parts.join('_')}.${parsed.ext}`;
}

/** Folder path under the person's folder. */
export function destinationFolder(rule, parsed) {
  const year = parsed.period ? parsed.period.start.slice(0, 4) : (parsed.date || '').slice(0, 4);
  return rule.folder.split('/').map(segment => segment
    .replaceAll('{연도}', year)
    .replaceAll('{인정기간}', parsed.period ? `${parsed.period.start}~${parsed.period.end}` : '')
    .replaceAll('{주제3}', parsed.sub || '')).filter(Boolean).join('/');
}

/** Up to three active rules whose names or keywords appear in a non-canonical file name. */
export function suggestRules(name, rules, limit = 3) {
  const text = squash(splitExtension(name).stem);
  return rules.filter(rule => rule.active).map(rule => {
    const terms = [rule.topic2, ...(rule.formerNames ?? []), ...(rule.keywords ?? [])].map(squash).filter(Boolean);
    return { rule, score: Math.max(0, ...terms.filter(term => text.includes(term)).map(term => term.length)) };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score).slice(0, limit).map(item => item.rule);
}

const forbidden = /[_/\\~]/;
const cleanList = (value, max) => Array.isArray(value)
  ? [...new Set(value.filter(item => typeof item === 'string').map(squash).filter(Boolean))].slice(0, max) : null;

/** Validates and normalizes a rule. Returns { value, errors } where errors is a list of messages. */
export function normalizeRule(input) {
  const errors = [];
  const name = (value, label) => {
    const text = squash(value);
    if (!text) errors.push(`${label}을(를) 입력해 주세요.`);
    else if (text.length > 30) errors.push(`${label}은(는) 30자 이하로 입력해 주세요.`);
    else if (forbidden.test(text)) errors.push(`${label}에는 _ / \\ ~ 를 쓸 수 없습니다.`);
    return text;
  };
  const pick = (value, options, label) => {
    if (!Object.hasOwn(options, value)) errors.push(`${label}을(를) 선택해 주세요.`);
    return value;
  };
  const targetType = pick(input?.targetType, targetTypes, '대상 종류');
  const topic1 = name(input?.topic1, '주제1');
  const topic2 = name(input?.topic2, '주제2');
  const formerNames = cleanList(input?.formerNames ?? [], 20);
  const keywords = cleanList(input?.keywords ?? [], 10);
  if (!formerNames || !keywords) errors.push('예전 이름과 찾는 단어 목록을 확인해 주세요.');
  for (const value of [...(formerNames ?? []), ...(keywords ?? [])]) {
    if (value.length > 30 || forbidden.test(value)) { errors.push('예전 이름과 찾는 단어는 30자 이하, _ / \\ ~ 없이 입력해 주세요.'); break; }
  }
  const subMode = pick(input?.sub?.mode, subModes, '세부 구분 사용 여부');
  const subValues = subMode === 'none' ? [] : cleanList(input?.sub?.values ?? [], 20);
  if (!subValues) errors.push('세부 구분 값을 확인해 주세요.');
  else if (subMode !== 'none' && !subValues.length) errors.push('세부 구분 값을 하나 이상 입력해 주세요.');
  for (const value of subValues ?? []) if (forbidden.test(value) || value.length > 30) { errors.push('세부 구분 값에는 _ / \\ ~ 를 쓸 수 없습니다.'); break; }
  const dateFormat = pick(input?.dateFormat, dateFormats, '날짜 형식');
  const pages = pick(input?.pages, pageModes, '쪽 번호');
  const folder = String(input?.folder ?? '').normalize('NFC').trim();
  const segments = folder.split('/');
  if (!folder) errors.push('넣을 폴더를 입력해 주세요.');
  else if (folder.length > 120 || segments.some(segment => !segment.trim() || segment === '.' || segment === '..' || /[\\]/.test(segment))) errors.push('넣을 폴더는 “폴더/폴더” 형식으로, 빈 칸이나 .. 없이 입력해 주세요.');
  if (folder.includes('{인정기간}') && dateFormat !== 'period') errors.push('{인정기간}은 날짜 형식이 인정기간일 때만 쓸 수 있습니다.');
  if (folder.includes('{연도}') && dateFormat === 'none') errors.push('{연도}는 날짜가 있는 규칙에서만 쓸 수 있습니다.');
  if (folder.includes('{주제3}') && subMode === 'none') errors.push('{주제3}은 세부 구분을 쓰는 규칙에서만 쓸 수 있습니다.');
  if (/\{(?!연도\}|인정기간\}|주제3\})[^}]*\}/.test(folder)) errors.push('넣을 폴더에는 {연도}, {인정기간}, {주제3}만 쓸 수 있습니다.');
  const linkKind = pick(input?.link?.kind ?? 'none', linkKinds, '앱 연결');
  const linkTarget = String(input?.link?.target ?? '').trim().slice(0, 80);
  if (typeof input?.active !== 'boolean') errors.push('사용 여부를 확인해 주세요.');
  const value = { targetType, topic1, topic2, formerNames: (formerNames ?? []).filter(item => item !== topic2), sub: { mode: subMode, values: subValues ?? [] },
    dateFormat, pages, folder: segments.map(segment => segment.trim()).join('/'), link: { kind: linkKind, target: linkKind === 'none' ? '' : linkTarget }, keywords: keywords ?? [], active: input?.active === true };
  return { value, errors };
}

const sampleDates = { issued: '20260302', period: '20260909~20280908', none: '' };
/** Example file name and destination shown while a rule is being edited. */
export function rulePreview(rule, personName = rule.targetType === 'center' ? '센터' : '홍길동') {
  const date = sampleDates[rule.dateFormat] ?? '';
  const parsed = { rule, personName, sub: rule.sub?.mode === 'required' ? (rule.sub.values?.[0] ?? '') : '', date,
    period: rule.dateFormat === 'period' ? { start: '20260909', end: '20280908' } : null, page: rule.pages === 'multi' ? '01' : '', ext: 'jpg' };
  const folder = destinationFolder(rule, parsed);
  return { name: canonicalName(parsed), folder: rule.targetType === 'center' ? folder : `${personName}/${folder}` };
}
