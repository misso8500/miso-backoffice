import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import fontkit from '@pdf-lib/fontkit';
import {PDFDocument,PDFName,PDFRawStream,decodePDFRawStream} from 'pdf-lib';
import {applicationIdentity,applicationMissing,applicationPrint,blankApplication,recipientFieldsFrom,recipientMatch,residentBirthDate} from '../shared/care-application.mjs';
import {fillCareApplication} from '../src/lib/care-application-pdf.ts';
const person={name:'홍길동',residentRegistrationNumber:'400101-1000000',registeredAddress:'가상시 1',address:'가상시 1',phone:'010-0000-0000',contactName:'홍보호',contactRelation:'자녀',contactPhone:'010-0000-0001',contactResidentRegistrationNumber:'700202-2000000'};
const app={...blankApplication(),guardianAddress:'가상시 3',infectious:'no',mental:'no',date:'2026-12-28'};

test('보호자가 대리인이면 대리인 칸을 채우고 보호자 칸은 비운다',()=>{
 const p=applicationPrint(person,app);
 assert.deepEqual(p.agent,{name:'홍보호',number:'700202-2000000',address:'가상시 3',phone:'010-0000-0001',relation:'자녀',type:'family'});
 assert.deepEqual(p.guardian,{name:'',relation:'',address:'',phone:''});assert.equal(p.number,'400101-1000000');assert.deepEqual(applicationMissing(person,app),[]);assert.equal(applicationIdentity(app),'대리인(보호자) 신분증');
});
test('다른 대리인과 본인 신청은 서로의 값을 섞지 않는다',()=>{
 const other={...app,agent:'other',agentName:'김대리',agentRelation:'이웃'},p=applicationPrint(person,other);
 assert.equal(p.agent.name,'김대리');assert.equal(p.agent.number,'');assert.equal(p.guardian.name,'홍보호');assert(applicationMissing(person,other).includes('⑦ 대리인 주민등록번호'));
 const self=applicationPrint(person,{...other,agent:'none'});assert.equal(Object.values(self.agent).join(''),'');assert.equal(applicationIdentity({...app,agent:'none'}),'신청인 본인 신분증');
});
test('실제 거주지는 다를 때만, 변경 사유는 변경 신청에서만 찍는다',()=>{
 assert.equal(applicationPrint(person,app).actual,'');assert.equal(applicationPrint({...person,address:'가상시 2'},app).actual,'가상시 2');
 assert.equal(applicationPrint(person,{...app,reason:'남은 글'}).reason,'');assert.equal(applicationPrint(person,{...app,kind:'grade',reason:'악화'}).reason,'악화');
 assert(applicationMissing(person,{...app,kind:'benefit'}).includes('⑰ 변경 사유'));assert(applicationMissing(person,blankApplication()).includes('⑱ 전염성 질환'));
});
test('주민번호에서 생년월일을 구하고 잘못된 날짜는 버린다',()=>{
 for(const [number,date]of [['400101-1000000','1940-01-01'],['010203-4000000','2001-02-03'],['991231-9000000','1899-12-31'],['600101-6000000','1960-01-01'],['400231-1000000',''],['4001011','']])assert.equal(residentBirthDate(number),date);
});
test('동명이인은 같은 사람으로 단정하지 않는다',()=>{
 const row={name:'홍길동',operationalName:'',...recipientFieldsFrom(person)};
 assert.equal(recipientMatch(person,row).strong,true);assert.equal(recipientMatch(person,{...row,birthDate:'1941-01-01'}).strong,false);
 const onlyName=recipientMatch(person,{...row,birthDate:'',phone:'',representativePhone:''});assert.equal(onlyName.strong,false);assert.equal(onlyName.matched,true);
 assert.equal(recipientMatch(person,{...row,name:'다른 사람',birthDate:''}).matched,false);
});
test('채운 신청서는 두 쪽이고 긴 주소는 줄여 찍거나 넘침을 알린다',async()=>{
 const form=readFileSync(new URL('../public/templates/care-application-form.pdf',import.meta.url)),font=readFileSync(new URL('../public/fonts/NanumGothic-Regular.ttf',import.meta.url));
 const result=await fillCareApplication(applicationPrint({...person,address:'가상특별시 견본구 긴도로명길 1234번길 56-78, 견본아파트 제1234동 제5678호 (견본동)'},app),form,font);
 assert.deepEqual(result.overflow,[]);assert.equal((await PDFDocument.load(result.bytes)).getPageCount(),2);
 assert.deepEqual((await fillCareApplication(applicationPrint({...person,registeredAddress:'가'.repeat(300)},app),form,font)).overflow,['③ 주민등록지']);
 const strange=await fillCareApplication(applicationPrint({...person,name:'홍\n길동'},app),form,font);assert.equal(strange.overflow.length,0);
});
// 글꼴을 추려 넣으면(subset) 나눔고딕의 일부 글자가 모양 없이 들어가 종이에 빈칸으로 찍힌다.
test('PDF에 들어간 글꼴에 찍은 글자의 모양이 모두 있다',async()=>{
 const form=readFileSync(new URL('../public/templates/care-application-form.pdf',import.meta.url)),fontFile=readFileSync(new URL('../public/fonts/NanumGothic-Regular.ttf',import.meta.url));
 const {bytes}=await fillCareApplication(applicationPrint(person,app),form,fontFile),pdf=await PDFDocument.load(bytes),original=fontkit.create(fontFile);
 const embedded=pdf.context.enumerateIndirectObjects().filter(([,object])=>object.dict?.get?.(PDFName.of('FontFile2'))&&/Nanum/.test(String(object.dict.get(PDFName.of('FontName'))))||object.get?.(PDFName.of('FontFile2'))&&/Nanum/.test(String(object.get(PDFName.of('FontName')))));
 assert.equal(embedded.length,1);const descriptor=embedded[0][1].dict?.get?.(PDFName.of('FontFile2'))?embedded[0][1].dict:embedded[0][1],stream=pdf.context.lookup(descriptor.get(PDFName.of('FontFile2')));assert(stream instanceof PDFRawStream);
 const font=fontkit.create(Buffer.from(decodePDFRawStream(stream).decode())),shapes=new Set();for(let i=0;i<font.numGlyphs;i++){try{shapes.add(font.getGlyph(i).path.toSVG());}catch{/* 깨진 글자 */}}
 for(const char of new Set((person.name+person.registeredAddress+person.contactName+person.contactRelation+person.residentRegistrationNumber+person.phone).replace(/\s/g,'')))assert(shapes.has(original.glyphForCodePoint(char.codePointAt(0)).path.toSVG()),`글자 모양 없음: ${char}`);
});
