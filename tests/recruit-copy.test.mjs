import test from 'node:test';
import assert from 'node:assert/strict';
import {regionOf,recruitFacts,goyong24Fields,daangnText,hiredAfter} from '../shared/recruit-copy.mjs';

test('regionOf keeps 시·군·구 and 읍·면·동 only', () => {
  assert.equal(regionOf('전남 함평군 함평읍 기각리 123-4'),'전남 함평군 함평읍');
  assert.equal(regionOf('광주광역시 북구 용봉동 101동 1203호'),'광주광역시 북구 용봉동');
  assert.equal(regionOf('광주광역시 북구 서하로 123'),'광주광역시 북구');
  assert.equal(regionOf(''),'');
});

const recipient={name:'가상가',longTermCareNumber:'L1234567890',birthDate:'1941-03-02',careGrade:'3등급',phone:'010-1111-2222',representativePhone:'010-3333-4444',address:'전남 함평군 함평읍 기각리 123-4',caregiverRequirements:'여성 선호'};
const profile={days:'월~금',hours:'09:00–12:00',wage:12500,transport:'1일 5,000원',requirements:'여성 선호',contact:'센터 061-000-0000',note:''};

test('recruitFacts gives an age band, not a birth date', () => {
  const f=recruitFacts(recipient,profile,'2026-12-28');
  assert.equal(f.ageBand,'80대');
  assert.equal(f.region,'전남 함평군 함평읍');
  assert.equal(f.grade,'3등급');
});
test('goyong24Fields come in the defined order with values', () => {
  const fields=goyong24Fields(recruitFacts(recipient,profile,'2026-12-28'));
  assert.deepEqual(fields.map(f=>f.label),['모집직종','근무지역','근무요일','근무시간','임금','교통비','자격·우대','수급자','문의']);
  assert.equal(fields.find(f=>f.label==='임금').value,'시급 12,500원');
  assert.equal(fields.find(f=>f.label==='수급자').value,'80대 · 3등급');
});
test('daangnText skips empty lines and never contains personal data', () => {
  const text=daangnText(recruitFacts(recipient,{...profile,transport:'',note:''},'2026-12-28'));
  assert.ok(!text.includes('교통비'));
  for(const secret of ['가상가','L1234567890','1941','010-1111-2222','010-3333-4444','기각리','123-4'])assert.ok(!text.includes(secret),secret);
  assert.match(text,/^\[요양보호사 구인\]/);
});
test('missing wage shows 협의', () => {
  assert.equal(goyong24Fields(recruitFacts(recipient,{...profile,wage:null},'2026-12-28')).find(f=>f.label==='임금').value,'협의');
});

const t=(date,worker)=>({start:`${date} 09:00:00`,worker});
test('hiredAfter: a worker who first appears after the first copy is hired', () => {
  assert.deepEqual(hiredAfter(['2026-11-10'],[t('2026-11-03','기존'),t('2026-11-20','신규'),t('2026-12-01','신규')]),{worker:'신규',firstDate:'2026-11-20'});
});
test('hiredAfter: a worker already coming before the copy is not a hire', () => {
  assert.equal(hiredAfter(['2026-11-10'],[t('2026-11-03','기존'),t('2026-11-25','기존')]),null);
});
test('hiredAfter: no copies or no transfers gives null', () => {
  assert.equal(hiredAfter([],[t('2026-11-20','신규')]),null);
  assert.equal(hiredAfter(['2026-11-10'],[]),null);
});
test('hiredAfter: first transfer next month is still caught', () => {
  assert.deepEqual(hiredAfter(['2026-11-28'],[t('2026-12-02','신규')]),{worker:'신규',firstDate:'2026-12-02'});
});
test('regionOf drops a leading postal code and requires a 시·도 first', () => {
  assert.equal(regionOf('61186 광주광역시 북구 용봉동 101동'),'광주광역시 북구 용봉동');
  assert.equal(regionOf('용봉동 101동 1203호'),'');
});
test('hiredAfter measures from the latest recruiting run, not the first copy ever', () => {
  // March run hired 봄요양; October run (gap > 30 days) should look for someone new after October.
  const tr=[t('2026-03-20','봄요양'),t('2026-09-30','봄요양'),t('2026-10-20','가을요양')];
  assert.deepEqual(hiredAfter(['2026-03-05','2026-03-06','2026-10-10'],tr),{worker:'가을요양',firstDate:'2026-10-20'});
  assert.equal(hiredAfter(['2026-03-05','2026-10-10'],[t('2026-03-20','봄요양'),t('2026-10-20','봄요양')]),null,'the March hire keeps coming, no new hire');
});
test('hiredAfter: a transfer on the copy day itself is not a hire', () => {
  assert.equal(hiredAfter(['2026-11-10'],[t('2026-11-10','당일')]),null);
});
test('hiredAfter ignores transfer rows without a start time', () => {
  assert.equal(hiredAfter(['2026-11-10'],[{worker:'빈칸'},{start:null,worker:'널'}]),null);
});
