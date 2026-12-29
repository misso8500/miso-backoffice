import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {blankDelegation,centerInfo,defaultDelegation,delegationMissing,delegationPrint,normalizeDelegation} from '../shared/delegation.mjs';
import {fillDelegationPdf} from '../src/lib/delegation-pdf.ts';

const person={name:'이시험',residentRegistrationNumber:'400101-1000001',registeredAddress:'가상시 견본구 등록로 1',address:'가상시 견본구 실제로 2',phone:'010-1234-5678',ownerId:'staff-shin-suyeon',checklist:{}};
const staff={name:'신수연',birthDate:'1990-01-02'};

test('빈 위임장은 인정서·이용계획서만 체크한다',()=>{
 assert.deepEqual(blankDelegation(),{staffId:'',staffName:'',reason:'',scopes:{certificate:true,carePlanUse:true,welfareEquipment:false},date:''});
});
test('위임장에는 주민번호가 없다',()=>{
 const value=normalizeDelegation({...blankDelegation(),staffId:'s1',reason:'거동 불편',residentRegistrationNumber:'400101-1000001',staffBirthDate:'1990-01-02',date:'2026-12-29'});
 assert.ok(!JSON.stringify(value).includes('1000001'));assert.ok(!JSON.stringify(value).includes('1990-01-02'));
 const print=delegationPrint(person,value,staff,centerInfo);
 assert.equal(print.recipient.birthDate,'1940-01-01');assert.ok(!JSON.stringify(print).includes('1000001'));
});
test('정규화는 길이·날짜·체크를 확인한다',()=>{
 assert.throws(()=>normalizeDelegation({reason:'가'.repeat(201)}));assert.throws(()=>normalizeDelegation({date:'2026/12/29'}));assert.throws(()=>normalizeDelegation('x'));
 assert.deepEqual(normalizeDelegation({scopes:{welfareEquipment:true}}).scopes,{certificate:false,carePlanUse:false,welfareEquipment:true});
 assert.equal(normalizeDelegation(null),null);
});
test('대리인 관계는 기타(장기요양기관 직원)이고 휴대전화는 비어 있다',()=>{
 const {agent}=delegationPrint(person,{...blankDelegation(),staffId:'s1'},staff,centerInfo);
 assert.deepEqual(agent,{name:'신수연',birthDate:'1990-01-02',relation:'other',relationText:'장기요양기관 직원',address:centerInfo.address,phone:'062-952-8500',mobile:''});
});
test('센터 전화는 062-952-8500',()=>{assert.equal(centerInfo.phone,'062-952-8500');assert.equal(centerInfo.address,'광주광역시 광산구 수등로258번길10, 205호');});
test('수급자 주소는 고객 정보와 같은 값',()=>{
 assert.equal(delegationPrint(person,blankDelegation(),staff,centerInfo).recipient.address,person.address);
 assert.equal(delegationPrint({...person,address:''},blankDelegation(),staff,centerInfo).recipient.address,person.registeredAddress);
 const print=delegationPrint(person,blankDelegation(),staff,centerInfo);assert.equal(print.recipient.mobile,'010-1234-5678');assert.equal(print.recipient.phone,'');
 assert.equal(delegationPrint({...person,phone:'062-111-2222'},blankDelegation(),staff,centerInfo).recipient.phone,'062-111-2222');
});
test('복지용구가 해당 없음이면 기본 체크가 꺼진다',()=>{
 assert.equal(defaultDelegation(person,[{id:'staff-shin-suyeon',name:'신수연'}],'2026-12-29').scopes.welfareEquipment,true);
 const off=defaultDelegation({...person,checklist:{welfareEquipment:{na:true}}},[],'2026-12-29');
 assert.equal(off.scopes.welfareEquipment,false);assert.equal(off.staffId,'');assert.equal(off.date,'2026-12-29');
 assert.equal(defaultDelegation(person,[{id:'staff-shin-suyeon',name:'신수연'}],'2026-12-29').staffName,'신수연');
});
test('직원 미지정이면 agent.name이 비고 빈칸 경고 목록에 대리인이 있다',()=>{
 const print=delegationPrint(person,blankDelegation(),null,centerInfo);
 assert.equal(print.agent.name,'');assert.ok(delegationMissing(print).includes('대리인 성명'));
 assert.ok(!delegationMissing(delegationPrint(person,{...blankDelegation(),reason:'거동 불편',date:'2026-12-29'},staff,centerInfo)).length);
});
test('서식에 값을 찍고 긴 글은 알린다',async()=>{
 const form=readFileSync(new URL('../public/templates/delegation-form.pdf',import.meta.url)),font=readFileSync(new URL('../public/fonts/NanumGothic-Regular.ttf',import.meta.url));
 const print=delegationPrint(person,{...blankDelegation(),reason:'거동 불편',date:'2026-12-29'},staff,centerInfo);
 const result=await fillDelegationPdf(print,form,font);assert.ok(result.bytes.length>1000);assert.deepEqual(result.overflow,[]);
 assert.deepEqual((await fillDelegationPdf({...print,recipient:{...print.recipient,address:'가'.repeat(200)}},form,font)).overflow,['수급자 주소']);
});
