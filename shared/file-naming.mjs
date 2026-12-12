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

// The checks run in the order a name is built: 1 이름(생년월일) → 2 주제1 → 3 주제2 → 4 나머지(주제3·날짜·쪽).
export const checkSteps = ['name', 'topic1', 'topic2', 'detail'];
const stepOf = field => field === 'name' || field === 'topic1' || field === 'topic2' ? field : 'detail';
const fail = (reason, field, extra = {}) => ({ ok: false, reason, field, step: stepOf(field), ...extra });

/** 홍길동(700506) → { name: '홍길동', birth: '700506' }. Center documents use the name 센터 without a birth date. */
export function parsePersonToken(token) {
  const match = /^(.+)\((\d{6})\)$/.exec(squash(token));
  return match ? { name: match[1], birth: match[2] } : { name: squash(token), birth: '' };
}
export const personToken = (name, birth) => birth ? `${squash(name)}(${birth})` : squash(name);

const aliasesOf = rule => [...(rule.formerNames ?? []), ...(rule.keywords ?? [])].map(squash).filter(Boolean);

/**
 * Reads a canonical file name step by step. 주제2 must equal the rule's standard name exactly:
 * a former name or keyword (성희롱) is reported as an error with the standard name (성희롱예방교육) to use.
 */
export function parseCanonicalName(name, rules) {
  const { stem, ext } = splitExtension(name);
  if (!ext) return fail('확장자가 없습니다', 'ext');
  if (!supportedExtensions.includes(ext)) return fail('지원하지 않는 형식입니다', 'ext');
  const tokens = stem.split('_').map(squash);
  if (tokens.some(token => !token)) return fail('빈 칸이 있습니다 (밑줄이 연달아 있음)', 'format');
  const person = parsePersonToken(tokens[0]);
  const center = person.name === '센터' && !person.birth;
  if (!center && !person.birth) return fail('이름 뒤에 생년월일 6자리가 없습니다. 예: 홍길동(700506)', 'name');
  const [, topic1, topic2] = tokens;
  const active = rules.filter(rule => rule.active);
  if (!topic1) return fail('주제1(큰 주제)이 없습니다', 'topic1');
  const inTopic = active.filter(rule => squash(rule.topic1) === topic1);
  if (!inTopic.length) {
    if (rules.some(rule => squash(rule.topic1) === topic1)) return fail('중지된 주제입니다', 'topic1');
    return fail(`주제1(큰 주제) “${topic1}”이(가) 목록에 없습니다`, 'topic1');
  }
  if (!topic2) return fail('주제2(소주제)가 없습니다', 'topic2');
  const rule = inTopic.find(item => squash(item.topic2) === topic2);
  if (!rule) {
    const alias = inTopic.find(item => aliasesOf(item).includes(topic2)) ?? inTopic.find(item => aliasesOf(item).some(term => topic2.includes(term)));
    if (alias) return fail(`소주제 표기가 다릅니다: ${topic2} → ${alias.topic2}`, 'topic2', { suggestion: alias });
    const elsewhere = active.find(item => squash(item.topic2) === topic2);
    if (elsewhere) return fail(`“${topic2}”은(는) ${elsewhere.topic1}의 소주제입니다`, 'topic2', { suggestion: elsewhere });
    if (rules.some(item => squash(item.topic1) === topic1 && squash(item.topic2) === topic2)) return fail('중지된 소주제입니다', 'topic2');
    return fail(`${topic1}에 “${topic2}” 소주제가 없습니다`, 'topic2');
  }
  if (rule.targetType === 'center' && !center) return fail('센터 서류는 이름 칸에 “센터”를 씁니다', 'name', { suggestion: rule });
  if (rule.targetType !== 'center' && center) return fail('이 서류는 사람 이름(생년월일)을 씁니다', 'name', { suggestion: rule });
  const rest = tokens.slice(3);
  let sub = '', date = '', period = null, page = '';
  const values = (rule.sub?.values ?? []).map(squash);
  const detail = (reason, field) => fail(reason, field, { suggestion: rule });
  if (rule.sub?.mode === 'required') {
    if (!values.includes(rest[0])) return detail(`세부 구분이 필요합니다 (${(rule.sub.values ?? []).join(', ')})`, 'sub');
    sub = rest.shift();
  } else if (rule.sub?.mode === 'optional' && values.includes(rest[0])) sub = rest.shift();
  if (rule.dateFormat === 'issued') {
    const token = rest.shift();
    if (!token) return detail('발행일이 없습니다 (YYYYMMDD)', 'date');
    if (!validDate(token)) return detail('발행일 형식이 틀렸습니다 (YYYYMMDD)', 'date');
    date = token;
  } else if (rule.dateFormat === 'period') {
    const token = rest.shift();
    const match = /^(\d{8})~(\d{8})$/.exec(token ?? '');
    if (!token) return detail('인정기간이 없습니다 (YYYYMMDD~YYYYMMDD)', 'date');
    if (!match || !validDate(match[1]) || !validDate(match[2])) return detail('인정기간 형식이 틀렸습니다 (YYYYMMDD~YYYYMMDD)', 'date');
    if (match[1] > match[2]) return detail('인정기간 시작일이 종료일보다 늦습니다', 'date');
    period = { start: match[1], end: match[2] }; date = token;
  }
  if (rule.pages === 'multi') {
    const token = rest.shift();
    if (!/^\d{2}$/.test(token ?? '') || token === '00') return detail('쪽 번호가 필요합니다 (01~99)', 'page');
    page = token;
  }
  if (rest.length) return detail(`남는 칸이 있습니다 (${rest.join('_')})`, 'format');
  return { ok: true, rule, personName: person.name, birth: person.birth, sub, date, period, page, ext };
}

/** Builds the canonical name from its parts. */
export function canonicalName(parsed) {
  const { rule } = parsed;
  const who = rule.targetType === 'center' ? '센터' : personToken(parsed.personName, parsed.birth);
  const parts = [who, rule.topic1, rule.topic2, parsed.sub, parsed.date, parsed.page].filter(Boolean);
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

const forbidden = /[_/\\~()]/;
const cleanList = (value, max) => Array.isArray(value)
  ? [...new Set(value.filter(item => typeof item === 'string').map(squash).filter(Boolean))].slice(0, max) : null;

/** Validates and normalizes a rule. Returns { value, errors } where errors is a list of messages. */
export function normalizeRule(input) {
  const errors = [];
  const name = (value, label) => {
    const text = squash(value);
    if (!text) errors.push(`${label}을(를) 입력해 주세요.`);
    else if (text.length > 30) errors.push(`${label}은(는) 30자 이하로 입력해 주세요.`);
    else if (forbidden.test(text)) errors.push(`${label}에는 _ / \\ ~ ( ) 를 쓸 수 없습니다.`);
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
  if (!formerNames || !keywords) errors.push('다른 표기와 찾는 단어 목록을 확인해 주세요.');
  for (const value of [...(formerNames ?? []), ...(keywords ?? [])]) {
    if (value.length > 30 || forbidden.test(value)) { errors.push('다른 표기와 찾는 단어는 30자 이하, _ / \\ ~ ( ) 없이 입력해 주세요.'); break; }
  }
  const subMode = pick(input?.sub?.mode, subModes, '세부 구분 사용 여부');
  const subValues = subMode === 'none' ? [] : cleanList(input?.sub?.values ?? [], 20);
  if (!subValues) errors.push('세부 구분 값을 확인해 주세요.');
  else if (subMode !== 'none' && !subValues.length) errors.push('세부 구분 값을 하나 이상 입력해 주세요.');
  for (const value of subValues ?? []) if (forbidden.test(value) || value.length > 30) { errors.push('세부 구분 값에는 _ / \\ ~ ( ) 를 쓸 수 없습니다.'); break; }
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
  const parsed = { rule, personName, birth: rule.targetType === 'center' ? '' : '700506', sub: rule.sub?.mode === 'required' ? (rule.sub.values?.[0] ?? '') : '', date,
    period: rule.dateFormat === 'period' ? { start: '20260909', end: '20280908' } : null, page: rule.pages === 'multi' ? '01' : '', ext: 'jpg' };
  const folder = destinationFolder(rule, parsed);
  return { name: canonicalName(parsed), folder: rule.targetType === 'center' ? folder : `${personName}/${folder}` };
}
