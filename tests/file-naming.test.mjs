import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCanonicalName, canonicalName, destinationFolder, suggestRules, normalizeRule, rulePreview, parsePersonToken } from '../shared/file-naming.mjs';

const rule = (over = {}) => ({ targetType: 'staff', topic1: '법정의무교육', topic2: '성희롱예방교육', formerNames: ['직장내성희롱예방교육'],
  sub: { mode: 'none', values: [] }, dateFormat: 'issued', pages: 'none', folder: '법정의무교육/{연도}', link: { kind: 'training', target: 'sexual-harassment' },
  keywords: ['성희롱'], active: true, ...over });
const training = rule();
const privacy = rule({ topic2: '개인정보보호교육', formerNames: [], keywords: ['개인정보'] });
const contract = rule({ topic1: '직원서류', topic2: '근로계약서', formerNames: [], keywords: ['근로계약'], pages: 'multi', folder: '직원서류/{연도}' });
const recognition = rule({ targetType: 'recipient', topic1: '인정서류', topic2: '장기요양인정서', formerNames: [], sub: { mode: 'optional', values: ['정정본'] },
  dateFormat: 'period', pages: 'multi', folder: '인정서류/{인정기간}', link: { kind: 'recipientDocument', target: 'recognition' }, keywords: ['인정서'] });
const identity = rule({ targetType: 'recipient', topic1: '공통서류', topic2: '신분증', formerNames: [], dateFormat: 'none', pages: 'multi', folder: '공통서류', keywords: ['신분증'] });
const notice = rule({ targetType: 'center', topic1: '기관서류', topic2: '공문', formerNames: [], keywords: [], folder: '공문/{연도}' });
const rules = [training, privacy, contract, recognition, identity, notice];
const failure = name => { const result = parseCanonicalName(name, rules); assert.equal(result.ok, false, name); return result; };

test('a full name passes all steps and keeps the birth date', () => {
  const parsed = parseCanonicalName('홍길동(700506)_법정의무교육_성희롱예방교육_20260302.pdf', rules);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.rule, training);
  assert.equal(parsed.personName, '홍길동');
  assert.equal(parsed.birth, '700506');
  assert.equal(destinationFolder(training, parsed), '법정의무교육/2026');
  assert.equal(canonicalName(parsed), '홍길동(700506)_법정의무교육_성희롱예방교육_20260302.pdf');
});

test('step 1: the name needs a 6-digit birth date', () => {
  const result = failure('홍길동_법정의무교육_성희롱예방교육_20260302.pdf');
  assert.equal(result.step, 'name');
  assert.match(result.reason, /생년월일 6자리/);
  assert.equal(failure('홍길동(7005)_법정의무교육_성희롱예방교육_20260302.pdf').step, 'name');
  assert.equal(failure('IMG_0001.jpg').step, 'name');
  assert.deepEqual(parsePersonToken('홍 길동(700506)'), { name: '홍길동', birth: '700506' });
});

test('step 2: the big topic must be on the list', () => {
  const result = failure('홍길동(700506)_교육_성희롱예방교육_20260302.pdf');
  assert.equal(result.step, 'topic1');
  assert.match(result.reason, /“교육”이\(가\) 목록에 없습니다/);
  assert.equal(failure('홍길동(700506).pdf').step, 'topic1');
  assert.equal(parseCanonicalName('홍길동(700506)_법정의무교육_성희롱예방교육_20260302.pdf', [{ ...training, active: false }]).reason, '중지된 주제입니다');
});

test('step 3: the sub topic must match the standard name exactly', () => {
  const short = failure('홍길동(700506)_법정의무교육_성희롱_20260302.pdf');
  assert.equal(short.step, 'topic2');
  assert.equal(short.reason, '소주제 표기가 다릅니다: 성희롱 → 성희롱예방교육');
  assert.equal(short.suggestion, training);
  const former = failure('홍길동(700506)_법정의무교육_직장내성희롱예방교육_20260302.pdf');
  assert.equal(former.step, 'topic2');
  assert.equal(former.suggestion, training);
  const wrongTopic = failure('홍길동(700506)_직원서류_성희롱예방교육_20260302.pdf');
  assert.equal(wrongTopic.step, 'topic2');
  assert.equal(wrongTopic.reason, '“성희롱예방교육”은(는) 법정의무교육의 소주제입니다');
  assert.equal(wrongTopic.suggestion, training);
  const unknown = failure('홍길동(700506)_법정의무교육_소방교육_20260302.pdf');
  assert.equal(unknown.reason, '법정의무교육에 “소방교육” 소주제가 없습니다');
  assert.equal(unknown.suggestion, undefined);
  assert.equal(failure('홍길동(700506)_법정의무교육.pdf').step, 'topic2');
});

test('step 4: details — date, recognition period, sub topic and pages', () => {
  const plain = parseCanonicalName('김수급(400305)_인정서류_장기요양인정서_20260909~20280908_01.jpg', rules);
  assert.equal(plain.ok, true);
  assert.equal(destinationFolder(recognition, plain), '인정서류/20260909~20280908');
  const corrected = parseCanonicalName('김수급(400305)_인정서류_장기요양인정서_정정본_20260909~20280908_02.jpg', rules);
  assert.equal(corrected.sub, '정정본');
  assert.equal(canonicalName(corrected), '김수급(400305)_인정서류_장기요양인정서_정정본_20260909~20280908_02.jpg');
  assert.equal(parseCanonicalName('김수급(400305)_공통서류_신분증_01.png', rules).ok, true);
  const detail = name => { const result = failure(name); assert.equal(result.step, 'detail', name); assert.ok(result.suggestion, name); return result.field; };
  assert.equal(detail('홍길동(700506)_법정의무교육_성희롱예방교육_20260230.pdf'), 'date');
  assert.equal(detail('홍길동(700506)_법정의무교육_성희롱예방교육.pdf'), 'date');
  assert.equal(detail('홍길동(700506)_법정의무교육_성희롱예방교육_20260302_01.pdf'), 'format');
  assert.equal(detail('김수급(400305)_인정서류_장기요양인정서_20280909~20260908_01.jpg'), 'date');
  assert.equal(detail('김수급(400305)_인정서류_장기요양인정서_20260909~20280908.jpg'), 'page');
  const required = rule({ ...recognition, sub: { mode: 'required', values: ['정정본'] } });
  assert.equal(parseCanonicalName('김수급(400305)_인정서류_장기요양인정서_20260909~20280908_01.jpg', [required]).field, 'sub');
});

test('center documents use 센터 without a birth date', () => {
  assert.equal(parseCanonicalName('센터_기관서류_공문_20260105.pdf', rules).ok, true);
  assert.equal(failure('홍길동(700506)_기관서류_공문_20260105.pdf').step, 'name');
  assert.equal(failure('센터_법정의무교육_성희롱예방교육_20260302.pdf').step, 'name');
});

test('format and extension errors', () => {
  assert.equal(failure('홍길동(700506)__성희롱예방교육_20260302.pdf').field, 'format');
  assert.equal(failure('홍길동(700506)_법정의무교육_성희롱예방교육_20260302.hwp').field, 'ext');
  assert.equal(failure('확장자없음').field, 'ext');
});

test('decomposed Hangul and spaces inside fields match the same rule', () => {
  const nfd = '홍길동(700506)_법정의무교육_성희롱 예방교육_20260302.pdf'.normalize('NFD');
  const parsed = parseCanonicalName(` ${nfd} `, rules);
  assert.equal(parsed.ok, true);
  assert.equal(canonicalName(parsed), '홍길동(700506)_법정의무교육_성희롱예방교육_20260302.pdf');
});

test('rule suggestions use names and keywords, skip inactive rules, at most three', () => {
  assert.deepEqual(suggestRules('KakaoTalk_성희롱 수료증.jpg', rules), [training]);
  assert.deepEqual(suggestRules('장기요양인정서 스캔.pdf', rules), [recognition]);
  assert.deepEqual(suggestRules('성희롱.jpg', [{ ...training, active: false }]), []);
  const many = Array.from({ length: 5 }, (_, index) => rule({ topic2: `교육${index}`, keywords: ['교육'] }));
  assert.equal(suggestRules('교육.jpg', many).length, 3);
});

test('rule validation', () => {
  const ok = normalizeRule({ ...training, topic2: '성희롱 예방교육', formerNames: ['직장내성희롱예방교육', '성희롱예방교육'] });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.value.topic2, '성희롱예방교육');
  assert.deepEqual(ok.value.formerNames, ['직장내성희롱예방교육']);
  const errors = input => normalizeRule({ ...training, ...input }).errors;
  assert.ok(errors({ topic1: '법정_교육' }).length);
  assert.ok(errors({ topic2: '' }).length);
  assert.ok(errors({ topic2: '교육(1)' }).length, 'parentheses are kept for the birth date');
  assert.ok(errors({ folder: '../밖' }).length);
  assert.ok(errors({ folder: '/앞' }).length);
  assert.ok(errors({ folder: '인정서류/{인정기간}' }).length);
  assert.ok(errors({ dateFormat: 'none' }).length, '{연도} needs a date');
  assert.ok(errors({ folder: '교육/{주제3}' }).length);
  assert.ok(errors({ folder: '교육/{월}' }).length);
  assert.ok(errors({ targetType: 'admin' }).length);
  assert.ok(errors({ sub: { mode: 'required', values: [] } }).length);
  assert.ok(errors({ active: 'yes' }).length);
});

test('rule preview shows an example name and folder', () => {
  assert.deepEqual(rulePreview(training), { name: '홍길동(700506)_법정의무교육_성희롱예방교육_20260302.jpg', folder: '홍길동/법정의무교육/2026' });
  assert.deepEqual(rulePreview(recognition), { name: '홍길동(700506)_인정서류_장기요양인정서_20260909~20280908_01.jpg', folder: '홍길동/인정서류/20260909~20280908' });
  assert.deepEqual(rulePreview(notice), { name: '센터_기관서류_공문_20260302.jpg', folder: '공문/2026' });
});
