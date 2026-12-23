import test from 'node:test';
import assert from 'node:assert/strict';
import {recipientRegister} from '../server/document-register.mjs';
import {rosterOf} from '../server/staff-year-roster.mjs';
import {recipientChecks,staffChecks} from '../src/lib/document-register.ts';
import {checkDocuments} from '../shared/roster-documents.mjs';

const date='2026-02-28';
const period={id:'now',startDate:'2025-01-01',endDate:'2026-03-31'};
const archived={id:'old',startDate:'2024-01-01',endDate:'2024-12-31'};
const pages=[{kind:'identity',periodId:'',fileId:'private-identity'},{kind:'plan',periodId:'old',fileId:'private-plan'},
  {kind:'recognition',periodId:'now',fileId:'private-recognition'}];
const recipient={state:'등록 기준',periods:[archived,period],pages};
const status=(row,at=date)=>Object.fromEntries(recipientChecks(row,at).map(c=>[c.title,c.status]));
test('인정기간 만료 한 달 전 월말부터 경고하고 이전 기간 서류는 현재 건에 포함하지 않는다',()=>{
  assert.equal(status(recipient,'2026-02-27').인정기간,'정상');
  assert.deepEqual(status(recipient),{인정기간:'만료 임박',신분증:'정상',장기요양인정서:'정상',개인별장기요양이용계획서:'누락',복지용구확인서:'참고'});
  assert.equal(status(recipient,period.endDate).인정기간,'만료 임박');
  assert.equal(status(recipient,'2026-06-01').인정기간,'만료');
  assert.equal(status({...recipient,periods:[period,{...period,id:'duplicate'}]}).인정기간,'확인 필요');
  assert.equal(status({...recipient,periods:[]}).인정기간,'확인 필요');
});
test('원본 확인에서 미연결·읽기 실패·파일 유실을 구분하며 파일 식별값을 반환하지 않는다',async()=>{
  const payload={folderId:'private-folder',periods:[period],pages};
  const rows=[payload,JSON.stringify({...payload,folderId:'broken'}),null].map((value,i)=>({id:String(i),name:'동명',birth_date:'1950-01-01',enabled:1,payload:value}));
  const transaction=fn=>fn(async sql=>sql.includes('FROM recipient_plans')?
    {rows:[{recipient_id:'0',schedule:{recognitionPeriod:period}},
      {recipient_id:'2',schedule:JSON.stringify({recognitionPeriod:period})}]}:{rows});
  let reads=0;
  const reader=id=>({tree:async()=>{
    reads++;
    if(id==='broken')throw Error('Drive unavailable');
    return {files:[{id:'private-identity'}]};
  }});
  const initial=await recipientRegister(transaction,false,reader);
  assert.equal(reads,0);
  assert.equal(initial[0].periods.length,1);
  assert.equal(initial[2].periods[0].id,null);
  assert.equal(status(initial[2]).인정기간,'만료 임박');
  assert.equal(status(initial[0]).장기요양인정서,'정상');
  const list=await recipientRegister(transaction,true,reader);
  assert.equal(reads,2);
  assert.deepEqual(list.map(p=>p.state),['원본 확인','조회 실패','폴더 미연결']);
  assert.equal(status(list[0]).장기요양인정서,'누락');
  assert.deepEqual(status(list[1]),{인정기간:'만료 임박','수급자 서류':'확인 필요'});
  assert.equal(new Set(list.map(p=>p.label)).size,3);
  assert(!JSON.stringify(list).includes('private-'));
});
test('직원 서류는 개별 계약 링크의 연도를 구별하며 퇴사일을 근로계약 만료일로 사용하지 않는다',()=>{
  const data={contracts:[{id:'c',contract_start_date:'2025-01-01',contract_end_date:'2026-05-31'}],matches:[],
    profiles:[{id:'p',anchor_contract_id:'c',payload:JSON.stringify({name:'직원',start:'2020-01-01',end:'2028-01-01',
      documents:['2025','2026'].map(year=>({year,type:'contract',url:'https://drive.google.com/'+year}))})}]};
  assert.equal(rosterOf(2026,data).rows[0].documentLinks,undefined);
  const row=rosterOf(2026,{...data,register:true}).rows[0];
  assert.deepEqual(row.documentLinks.map(l=>l.year),['2026']);
  const columns=[{id:'contract',label:'근로계약서'}];
  const checks=staffChecks(row,{status:'ok',...checkDocuments([],2026)},date,columns);
  assert.deepEqual(checks.map(c=>c.status),['만료 임박','확인 필요']);
  assert.equal(checks[1].detail,'개별 링크 대조');
  assert.equal(staffChecks(row,{status:'error'},date,columns)[1].detail,'조회 실패');
  assert.equal(staffChecks({...row,contractPeriods:[]},{status:'no-folder'},date,columns)[0].detail,'기간 미등록');
});

test('원본을 열 때 기준일에 유효한 기간과 가장 최근 만료 기간을 선택한다',()=>{
  const next={id:'next',startDate:'2027-01-01',endDate:'2028-01-01'};
  const row={...recipient,periods:[next,archived,period]};
  assert.equal(recipientChecks(row,date).find(c=>c.title==='개인별장기요양이용계획서').periodId,'now');
  assert.equal(recipientChecks(row,'2026-05-01')[0].periodId,'now');
  assert.equal(recipientChecks({...row,periods:[period,period]},date)[0].periodId,null);
});
