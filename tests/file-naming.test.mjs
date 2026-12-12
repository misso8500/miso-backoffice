import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCanonicalName, canonicalName, destinationFolder, suggestRules, normalizeRule, rulePreview } from '../shared/file-naming.mjs';

const rule = (over = {}) => ({ targetType: 'staff', topic1: '법정의무교육', topic2: '직장내성희롱예방교육', formerNames: ['성희롱예방교육'],
  sub: { mode: 'none', values: [] }, dateFormat: 'issued', pages: 'none', folder: '법정의무교육/{연도}', link: { kind: 'training', target: 'sexual-harassment' },
  keywords: ['성희롱'], active: true, ...over });
const training = rule();
const recognition = rule({ targetType: 'recipient', topic1: '인정서류', topic2: '장기요양인정서', formerNames: [], sub: { mode: 'optional', values: ['정정본'] },
  dateFormat: 'period', pages: 'multi', folder: '인정서류/{인정기간}', link: { kind: 'recipientDocument', target: 'recognition' }, keywords: ['인정서'] });
const identity = rule({ targetType: 'recipient', topic1: '공통서류', topic2: '신분증', formerNames: [], dateFormat: 'none', pages: 'multi', folder: '공통서류', keywords: ['신분증'] });
const rules = [training, recognition, identity];

test('training certificate name is read and placed by issue year', () => {
  const parsed = parseCanonicalName('홍길동_법정의무교육_직장내성희롱예방교육_20260302.pdf', rules);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.rule, training);
  assert.equal(parsed.personName, '홍길동');
  assert.equal(parsed.date, '20260302');
  assert.equal(destinationFolder(training, parsed), '법정의무교육/2026');
  assert.equal(canonicalName(parsed), '홍길동_법정의무교육_직장내성희롱예방교육_20260302.pdf');
});

test('a former topic name is accepted and rewritten to the current name', () => {
  const parsed = parseCanonicalName('홍길동_법정의무교육_성희롱예방교육_20260302.PDF', rules);
  assert.equal(parsed.ok, true);
  assert.equal(canonicalName(parsed, '홍길동'), '홍길동_법정의무교육_직장내성희롱예방교육_20260302.pdf');
});

test('recognition period, optional sub topic and pages', () => {
  const plain = parseCanonicalName('김수급_인정서류_장기요양인정서_20260909~20280908_01.jpg', rules);
  assert.equal(plain.ok, true);
  assert.deepEqual(plain.period, { start: '20260909', end: '20280908' });
  assert.equal(destinationFolder(recognition, plain), '인정서류/20260909~20280908');
  const corrected = parseCanonicalName('김수급_인정서류_장기요양인정서_정정본_20260909~20280908_02.jpg', rules);
  assert.equal(corrected.ok, true);
  assert.equal(corrected.sub, '정정본');
  assert.equal(canonicalName(corrected), '김수급_인정서류_장기요양인정서_정정본_20260909~20280908_02.jpg');
  const required = rule({ ...recognition, sub: { mode: 'required', values: ['정정본'] } });
  assert.deepEqual(parseCanonicalName('김수급_인정서류_장기요양인정서_20260909~20280908_01.jpg', [required]), { ok: false, reason: '세부 구분이 필요합니다 (정정본)', field: 'sub' });
});

test('names without a date use no date field', () => {
  const parsed = parseCanonicalName('김수급_공통서류_신분증_01.png', rules);
  assert.equal(parsed.ok, true);
  assert.equal(destinationFolder(identity, parsed), '공통서류');
});

test('format errors name the field', () => {
  const field = name => { const result = parseCanonicalName(name, rules); assert.equal(result.ok, false, name); return result.field; };
  assert.equal(field('IMG_0001.jpg'), 'format');
  assert.equal(field('홍길동_사진_기타_20260101.jpg'), 'topic');
  assert.equal(field('KakaoTalk.jpg'), 'format');
  assert.equal(field('홍길동_법정의무교육_직장내성희롱예방교육_20260230.pdf'), 'date');
  assert.equal(field('홍길동_법정의무교육_직장내성희롱예방교육.pdf'), 'date');
  assert.equal(field('홍길동_법정의무교육_직장내성희롱예방교육_20260302_01.pdf'), 'format');
  assert.equal(field('김수급_인정서류_장기요양인정서_20280909~20260908_01.jpg'), 'date');
  assert.equal(field('김수급_인정서류_장기요양인정서_20260909~20280908.jpg'), 'page');
  assert.equal(field('김수급_인정서류_장기요양인정서_20260909~20280908_00.jpg'), 'page');
  assert.equal(field('홍길동__직장내성희롱예방교육_20260302.pdf'), 'format');
  assert.equal(field('홍길동_법정의무교육_직장내성희롱예방교육_20260302.hwp'), 'ext');
  assert.equal(field('확장자없음'), 'ext');
  assert.equal(parseCanonicalName('홍길동_법정의무교육_직장내성희롱예방교육_20260302.pdf', [{ ...training, active: false }]).reason, '중지된 규칙입니다');
});

test('decomposed Hangul and spaces inside fields match the same rule', () => {
  const nfd = '홍길동_법정의무교육_직장내 성희롱예방교육_20260302.pdf'.normalize('NFD');
  const parsed = parseCanonicalName(` ${nfd} `, rules);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.personName, '홍길동');
  assert.equal(canonicalName(parsed), '홍길동_법정의무교육_직장내성희롱예방교육_20260302.pdf');
});

test('rule suggestions use names and keywords, skip inactive rules, at most three', () => {
  assert.deepEqual(suggestRules('KakaoTalk_성희롱 수료증.jpg', rules), [training]);
  assert.deepEqual(suggestRules('장기요양인정서 스캔.pdf', rules), [recognition]);
  assert.deepEqual(suggestRules('성희롱.jpg', [{ ...training, active: false }]), []);
  const many = Array.from({ length: 5 }, (_, index) => rule({ topic2: `교육${index}`, keywords: ['교육'] }));
  assert.equal(suggestRules('교육.jpg', many).length, 3);
});

test('rule validation', () => {
  const ok = normalizeRule({ ...training, topic2: '직장 내 성희롱 예방교육', formerNames: ['성희롱예방교육', '직장내성희롱예방교육'] });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.value.topic2, '직장내성희롱예방교육');
  assert.deepEqual(ok.value.formerNames, ['성희롱예방교육']);
  const errors = input => normalizeRule({ ...training, ...input }).errors;
  assert.ok(errors({ topic1: '법정_교육' }).length);
  assert.ok(errors({ topic2: '' }).length);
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
  assert.deepEqual(rulePreview(training), { name: '홍길동_법정의무교육_직장내성희롱예방교육_20260302.jpg', folder: '홍길동/법정의무교육/2026' });
  assert.deepEqual(rulePreview(recognition), { name: '홍길동_인정서류_장기요양인정서_20260909~20280908_01.jpg', folder: '홍길동/인정서류/20260909~20280908' });
});
