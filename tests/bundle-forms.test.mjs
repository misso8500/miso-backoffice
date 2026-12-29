import test from 'node:test';
import assert from 'node:assert/strict';
import {bundleForms,bundleValues,blankSchedule,normalizeSchedule,bundlePlan} from '../shared/bundle-forms.mjs';
import {bundleItems,newRecipientProgress} from '../shared/new-recipient-steps.mjs';

const person=(extra={})=>({name:'홍길동',residentRegistrationNumber:'400101-1000001',address:'가상시 1',registeredAddress:'가상시 0',phone:'010-1111-2222',contactName:'홍보호',contactRelation:'자녀',contactPhone:'010-3333-4444',contactResidentRegistrationNumber:'700202-2000002',application:{hasGuardian:'yes',agent:'guardian',guardianAddress:'가상시 9'},...extra});
const opts=(extra={})=>({date:'2026-12-29',centerPhone:'062-952-8500',schedule:blankSchedule(),caregiver:null,...extra});
const recipient=(extra={})=>({name:'홍길동',birthDate:'1940-01-01',longTermCareNumber:'L1234567890',careGrade:'3등급',phone:'010-1111-2222',address:'가상시 1',reductionType:'일반',serviceStartDate:'2026-12-01',serviceEndDate:'2027-11-30',representativeName:'홍보호',representativeRelation:'자녀',representativePhone:'010-3333-4444',...extra});

test('서식 4종이 데이터로 정의된다', () => {
  assert.deepEqual(Object.keys(bundleForms).sort(),['careGuide11','contract','needsAssessment','rfidConsent']);
  for (const id of Object.keys(bundleForms)) assert.ok(bundleItems.some(item => item.id === id));
  assert.equal(bundleForms.needsAssessment.pdf, 'needs-assessment.pdf');
  assert.deepEqual(bundleForms.needsAssessment.fields, []);
});

test('연결 수급자 값이 우선이고 다르면 differs에 남는다', () => {
  const r = bundleValues(person(), recipient({address:'가상시 7',phone:'010-9999-0000'}), opts());
  assert.equal(r.values.address, '가상시 7');
  assert.equal(r.values.phone, '010-9999-0000');
  assert.equal(r.values.grade, '3등급');
  assert.equal(r.values.number, 'L1234567890');
  assert.equal(r.values['period.start.y'], '2026');
  assert.equal(r.values['period.end.m'], '11');
  assert.equal(r.values['period.end.d'], '30');
  assert.deepEqual(r.differs.map(d => d.key).sort(), ['address', 'phone']);
  assert.deepEqual(r.differs.find(d => d.key === 'address'), {key:'address',label:'수급자 주소',prospect:'가상시 1',recipient:'가상시 7'});
  assert.equal(r.values.name, '홍길동');
  assert.equal(r.values['guardian.birth'], '1970-02-02');
  assert.equal(r.values['guardian.address'], '가상시 9');
  assert.equal(r.values['date.y'], '2026');
  assert.equal(r.values.centerPhone, '062-952-8500');
});

test('수급자 없으면 등급·인정번호·계약기간이 blanks에', () => {
  const r = bundleValues(person(), null, opts());
  const keys = r.blanks.map(b => b.key);
  for (const key of ['grade', 'number', 'period.start.y', 'period.end.y']) assert.ok(keys.includes(key), key);
  assert.equal(r.values.grade, '');
  assert.equal(r.values.name, '홍길동');
  assert.equal(r.values.birth, '1940-01-01');
  assert.equal(r.values.address, '가상시 1');
  assert.deepEqual(r.differs, []);
  assert.ok(r.blanks.find(b => b.key === 'caregiver'));
});

test('보호자가 없다고 한 고객은 보호자 칸을 blanks로 묻지 않는다', () => {
  const r = bundleValues(person({contactName:'',contactPhone:'',contactRelation:'',contactResidentRegistrationNumber:'',application:{hasGuardian:'no',agent:'none'}}), null, opts());
  assert.ok(!r.blanks.some(b => b.key.startsWith('guardian.')));
  const r2 = bundleValues(person({contactResidentRegistrationNumber:''}), null, opts());
  assert.ok(r2.blanks.some(b => b.key === 'guardian.birth'));
});

test('경감 구분은 하나만 표시된다', () => {
  const marks = value => { const v = bundleValues(person(), recipient({reductionType:value}), opts()).values; return ['general','reduced','basic'].filter(k => v['reduction.' + k]); };
  assert.deepEqual(marks('일반'), ['general']);
  assert.deepEqual(marks('경감대상자'), ['reduced']);
  assert.deepEqual(marks('국민기초생활 수급권자'), ['basic']);
  assert.deepEqual(marks('이상한 값'), []);
});

test('생년월일은 주민번호에서 날짜만', () => {
  const r = bundleValues(person({residentRegistrationNumber:'020304-3123456'}), null, opts());
  assert.equal(r.values.birth, '2002-03-04');
  assert.ok(!JSON.stringify(r).includes('3123456'));
});

test('normalizeSchedule는 40자로 자르고 모르는 요일을 버린다', () => {
  const s = normalizeSchedule({rows:[{label:'이용시간1',days:{mon:'가'.repeat(50),xyz:'버림',tue:5}}],note:'메모'});
  assert.equal(s.rows.length, 2);
  assert.equal(s.rows[0].days.mon.length, 40);
  assert.equal(s.rows[0].days.tue, '');
  assert.equal(s.rows[0].days.xyz, undefined);
  assert.deepEqual(Object.keys(s.rows[1].days), ['mon','tue','wed','thu','fri','sat','sun']);
  assert.deepEqual(normalizeSchedule(null), blankSchedule());
  const v = bundleValues(person(), null, opts({schedule:s})).values;
  assert.equal(v['schedule.1.mon'].length, 40);
});

const progress = (checklist = {}) => newRecipientProgress(checklist, {created: true}, '2026-12-29');
const all = new Set(['contract', 'careGuide11', 'rfidConsent']);

test('bundlePlan은 na·monthly·drive·paper·PDF 없음을 excluded로 나눈다', () => {
  const plan = bundlePlan(person(), progress({'bundle.r.contract':{na:true}}), all);
  const ex = (copy, id) => plan.excluded.find(e => e.copy === copy && e.id === id)?.reason;
  assert.equal(ex('r', 'contract'), 'na');
  assert.equal(ex('c', 'contract'), undefined);
  assert.equal(ex('r', 'calendar'), 'monthly');
  assert.equal(ex('r', 'certificate'), 'drive');
  assert.equal(ex('r', 'emergencyContact'), 'paper');
  assert.equal(ex('c', 'needsAssessment'), 'no-pdf');
  assert.equal(ex('r', 'emergencyGuide'), 'no-pdf');
  assert.equal(ex('r', 'unprovidedRecord'), 'monthly');
});

test('bundlePlan 순서는 목차 순서', () => {
  const plan = bundlePlan(person(), progress(), all);
  assert.deepEqual(plan.copies.map(c => c.copy), ['r', 'c']);
  assert.deepEqual(plan.copies[0].items.map(i => i.id), ['contract', 'careGuide11', 'rfidConsent']);
  assert.deepEqual(plan.copies[1].items.map(i => i.id), ['contract']);
  assert.deepEqual(plan.copies[0].items[0], {id:'contract',label:'계약서(개인정보동의서 포함)',group:'plan'});
  assert.equal(plan.copies[0].items[1].group, 'provided');
});
