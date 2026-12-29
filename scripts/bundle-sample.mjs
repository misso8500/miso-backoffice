// 묶음 인쇄 서식에 가상 값을 찍어 견본 PDF를 만든다. 칸 위치를 눈으로 확인하는 용도(그림 변환은 따로).
// 사용: node scripts/bundle-sample.mjs [출력폴더=tmp] [--long]   --long이면 80자 주소로 넘침을 본다.
import fs from 'node:fs';
import path from 'node:path';
import {openForm} from '../src/lib/pdf-stamp.ts';
import {bundleForms,bundleValues} from '../shared/bundle-forms.mjs';

const out=process.argv[2]&&!process.argv[2].startsWith('--')?process.argv[2]:'tmp',long=process.argv.includes('--long');
const address=long?'경기도 가상시 가상구 가상동로 123번길 45-67, 가상아파트 101동 1203호 (가상동, 가상마을 가상단지) 뒤편 가상빌라 별관 2층 201호':'경기도 가상시 가상구 가상로 12, 101동 1203호';
const prospect={name:'홍길동',residentRegistrationNumber:'400101-1000000',address,phone:'010-0000-0000',
 contactName:'홍길순',contactRelation:'딸',contactPhone:'010-0000-0001',contactResidentRegistrationNumber:'700202-2000000',application:{guardianAddress:address}};
const recipient={name:'홍길동',careGrade:'3등급',longTermCareNumber:'L0000000000-000',reductionType:'경감대상자',serviceStartDate:'2027-01-05',serviceEndDate:'2029-12-31'};
const schedule={rows:[{days:{mon:'09:00~12:00',tue:'09:00~12:00',wed:'09:00~12:00',thu:'09:00~12:00',fri:'09:00~12:00',sat:'',sun:''}},{days:{mon:'14:00~16:00',wed:'14:00~16:00'}}]};
const {values}=bundleValues(prospect,recipient,{date:'2026-12-29',centerPhone:'031-000-0000',schedule,caregiver:'김요양'});
const font=fs.readFileSync('public/fonts/NanumGothic-Regular.ttf');
fs.mkdirSync(out,{recursive:true});
for(const [id,form] of Object.entries(bundleForms)){
 const file=path.join('public/templates/new-recipient/pdf',form.pdf);
 if(!form.fields.length||!fs.existsSync(file))continue;
 const f=await openForm(fs.readFileSync(file),font);
 for(const fd of form.fields){
  const page=f.pages[fd.page-1],v=values[fd.key]||'';
  if(fd.mark){if(v)f.check(page,fd.at);}else (fd.lines===2?f.text2:f.text)(page,fd.key,v,fd.at[0],fd.at[1],fd.width,fd.size);
 }
 const {bytes,overflow}=await f.save();
 const target=path.join(out,`r8b3b-sample-${id}${long?'-long':''}.pdf`);
 fs.writeFileSync(target,bytes);
 console.log(target,'쪽',[...new Set(form.fields.map(x=>x.page))].join(','),overflow.length?`넘침: ${overflow.join(', ')}`:'');
}
