// 카톡용 변경 일정표 이미지 배치 계산. 모든 이름·번호는 가상 값이다.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {imageCandidates,buildImageLayout,copayText,maskPrivate} from '../shared/schedule-change-image-layout.mjs';

const month='2026-12';
const v=(d,start,end,worker='박가상')=>({date:`2026-12-${String(d).padStart(2,'0')}`,start,end,worker,kind:'가족'});
const calendar=[v(9,'10:00','11:00'),v(17,'10:00','11:00'),v(23,'11:30','12:30'),v(24,'10:00','11:00')];
let seq=0;
const at=()=>`2026-12-29T05:${String(seq++).padStart(2,'0')}:00.000Z`;
const base=(id,d,kind,before,after,extra={})=>({id,month,recipientId:'r1',date:`2026-12-${String(d).padStart(2,'0')}`,kind,before,after,reason:'사유 '+id,actorId:'a',createdAt:at(),...extra});
const time=(id,d,from,to)=>base(id,d,'time',{date:base('',d).date,start:from[0],end:from[1]},{date:base('',d).date,start:to[0],end:to[1]});
const cancel=(id,d,from)=>base(id,d,'cancel',{date:base('',d).date,start:from[0],end:from[1]},null);
const sub=(id,d,span,from,to)=>base(id,d,'substitute',{date:base('',d).date,start:span[0],end:span[1],worker:{name:from}},{date:base('',d).date,start:span[0],end:span[1],worker:{id:'w2',name:to}});
const revert=(id,target,d)=>base(id,d,'revert',null,null,{targetId:target,reason:''});
const recipient={name:'김가상',grade:'4등급',reductionType:'일반'};
const layout=(changes,fresh,extra={})=>buildImageLayout({month,recipient,calendar,changes,fresh,holidays:['2026-12-25'],printedAt:'2026-12-30T08:54',...extra});
const cells=l=>l.weeks.flat().filter(Boolean);
const cell=(l,d)=>cells(l).find(c=>c.day===d);
const text=line=>line.map(s=>s.text).join('');
const styled=(c,style)=>c.lines.flat().filter(s=>s.style===style).map(s=>s.text);

test('후보: 보내지 않은 변경만 기본 선택된다',()=>{
  const a=time('a',9,['10:00','11:00'],['14:00','15:00']),b=cancel('b',17,['10:00','11:00']);
  const list=imageCandidates([a,b],[{id:'s1',changeIds:['a'],createdAt:at()}]);
  assert.deepEqual(list.map(c=>[c.id,c.sent]),[['a',true],['b',false]]);
});

test('1일분만 바꾸면 그 1칸만 강조하고 목록도 1줄',()=>{
  const a=time('a',9,['10:00','11:00'],['14:00','15:00']);
  const l=layout([a],['a']);
  assert.deepEqual(cells(l).filter(c=>c.highlight).map(c=>c.day),[9]);
  const c9=cell(l,9);
  assert.deepEqual(c9.lines.map(text),['[가족/박가상]','10:00~11:00','14:00~15:00']);
  assert.deepEqual(styled(c9,'struck'),['10:00~11:00']);
  assert.deepEqual(styled(c9,'new'),['14:00~15:00']);
  assert.deepEqual(l.list,[{date:'12/9',text:'시간 10:00~11:00 → 14:00~15:00',reason:'사유 a'}]);
});

test('보낸 뒤 2일분을 더 바꾸면 그 2칸만 강조하고 예전 변경 날은 바뀐 일정만 평범하게',()=>{
  const a=time('a',9,['10:00','11:00'],['14:00','15:00']),b=cancel('b',17,['10:00','11:00']),c=sub('c',23,['11:30','12:30'],'박가상','이가상');
  const changes=[a,b,c],shares=[{id:'s1',changeIds:['a'],createdAt:at()}];
  const fresh=imageCandidates(changes,shares).filter(x=>!x.sent).map(x=>x.id);
  assert.deepEqual(fresh,['b','c']);
  const l=layout(changes,fresh);
  assert.deepEqual(cells(l).filter(x=>x.highlight).map(x=>x.day),[17,23]);
  const c9=cell(l,9);
  assert.deepEqual(c9.lines.map(text),['[가족/박가상]','14:00~15:00']);
  assert.ok(c9.lines.flat().every(s=>s.style==='plain'));
  assert.deepEqual(cell(l,17).lines.map(text),['[가족/박가상]','10:00~11:00 취소']);
  assert.deepEqual(styled(cell(l,17),'new'),[' 취소']);
  assert.deepEqual(cell(l,23).lines.map(text),['[가족/박가상]','[가족/이가상]','11:30~12:30']);
  assert.deepEqual(styled(cell(l,23),'struck'),['[가족/박가상]']);
  assert.deepEqual(l.list.map(x=>x.date),['12/17','12/23']);
  assert.equal(l.list[1].text,'요양보호사 박가상 → 이가상');
});

test('같은 방문을 보낸 뒤 다시 바꾸면 지난번 보낸 시간이 줄 긋기 된다',()=>{
  const a=time('a',9,['10:00','11:00'],['14:00','15:00']),b=time('b',9,['14:00','15:00'],['16:00','17:00']);
  const l=layout([a,b],['b']);
  assert.deepEqual(styled(cell(l,9),'struck'),['14:00~15:00']);
  assert.deepEqual(styled(cell(l,9),'new'),['16:00~17:00']);
});

test('보낸 변경을 되돌리면 되돌림이 이번 변경분으로 강조된다',()=>{
  const a=time('a',9,['10:00','11:00'],['14:00','15:00']),r=revert('r','a',9);
  const list=imageCandidates([a,r],[{id:'s1',changeIds:['a'],createdAt:at()}]);
  assert.deepEqual(list.map(c=>[c.id,c.sent]),[['r',false]]);
  const l=layout([a,r],['r']);
  assert.deepEqual(styled(cell(l,9),'struck'),['14:00~15:00']);
  assert.deepEqual(styled(cell(l,9),'new'),['10:00~11:00']);
  assert.deepEqual(l.list,[{date:'12/9',text:'되돌림: 시간 10:00~11:00 → 14:00~15:00',reason:'원래대로'}]);
});

test('보내기 전에 바꾸고 되돌린 변경은 후보에 없다',()=>{
  const a=time('a',9,['10:00','11:00'],['14:00','15:00']),r=revert('r','a',9);
  assert.deepEqual(imageCandidates([a,r],[]),[]);
});

test('방문 추가는 새 줄로, 일요일·공휴일·토요일 색과 감경 구분 표시',()=>{
  const add=base('d',10,'add',null,{date:'2026-12-10',start:'14:00',end:'15:00'});
  const l=layout([add],['d']);
  assert.deepEqual(cell(l,10).lines.map(text),['[가족]','14:00~15:00']);
  assert.deepEqual(styled(cell(l,10),'new').length,2);
  assert.equal(cell(l,10).label,'10 (일반)');
  assert.equal(cell(l,25).tone,'sun');assert.equal(cell(l,25).holiday,'성탄절');
  assert.equal(cell(l,6).tone,'sun');assert.equal(cell(l,5).tone,'sat');
  assert.equal(l.weeks[0].slice(0,2).every(x=>x===null),true);
  assert.equal(l.list[0].text,'방문 추가 14:00~15:00');
});

test('머리: 수급자명·등급·본인부담율만, 출력일자',()=>{
  const l=layout([],[]);
  assert.deepEqual(l.header,[['수급자명','김가상'],['등급','4등급'],['본인부담율(최종)','일반/15.0%']]);
  assert.equal(l.title,'2026 년 12 월');
  assert.equal(l.printed,'출력일자:  2026. 12. 30  08:54 · 변경 반영');
  assert.equal(copayText('기초'),'기초/0.0%');assert.equal(copayText('감경'),'감경');assert.equal(copayText(''),'');
});

test('이미지 글자에 전화·인정번호·생년월일·주소가 없다 (사유에 적힌 번호도 가린다)',()=>{
  const a=time('a',9,['10:00','11:00'],['14:00','15:00']);
  a.reason='보호자 010-1234-5678 요청, L2601000133 확인';
  const l=layout([a],['a'],{recipient:{...recipient,phone:'010-9999-8888',careNumber:'L1234567890',birthDate:'1942-03-20',address:'서울시 가상구 1'}});
  const all=JSON.stringify(l);
  assert.doesNotMatch(all,/01[016789]-?\d{3,4}-?\d{4}/);
  assert.doesNotMatch(all,/L\d{10}/);
  assert.doesNotMatch(all,/1942|가상구/);
  assert.equal(maskPrivate('연락 01012345678'),'연락 ***');
});

test('보낸 방문 추가를 나중에 시간 변경하면 시간 변경 하나로 그린다',()=>{
  const add=base('x',10,'add',null,{date:'2026-12-10',start:'09:00',end:'10:00',worker:{name:'이가상'}});
  const t=time('y',10,['09:00','10:00'],['13:00','14:00']);
  const l=layout([add,t],['y']);
  assert.deepEqual(cell(l,10).lines.map(text),['[가족/이가상]','09:00~10:00','13:00~14:00']);
  assert.deepEqual(styled(cell(l,10),'struck'),['09:00~10:00']);
});

test('달력에서 없어진 방문을 바꾼 뒤 대체해도 한 방문으로 그리고 요양보호사를 잃지 않는다',()=>{
  const a=time('a',24,['11:00','12:00'],['12:00','13:00']);
  const s=sub('b',24,['12:00','13:00'],'박가상','최가상');
  const l=layout([a,s],['b'],{calendar:[v(24,'10:00','11:00'),v(24,'15:00','16:00')]});
  const lines=cell(l,24).lines.map(text);
  assert.ok(lines.includes('[가족/최가상]'),lines.join('|'));
  assert.ok(!lines.some(x=>x.includes('취소')),lines.join('|'));
});

test('아무것도 바꾸지 않은 이번 변경분은 칸을 강조하지 않는다',()=>{
  const s=sub('c',24,['10:00','11:00'],'김가상','박가상');
  const l=layout([s],['c']);
  assert.equal(cell(l,24).highlight,false);
});

test('사유의 인정번호·전화 다른 표기도 가린다',()=>{
  assert.equal(maskPrivate('L-2601000133 / L 2601000133 / 2601000133'),'*** / *** / ***');
  assert.equal(maskPrivate('센터 02-123-4567, 031 1234 5678'),'센터 ***, ***');
  assert.equal(maskPrivate('10:00~11:00 병원'),'10:00~11:00 병원');
});
