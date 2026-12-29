// 가상 값으로 묶음 PDF 견본을 만든다(목차 표지·이어 붙이기 확인용). 사용: node scripts/bundle-pdf-sample.mjs [출력=tmp/r8b3b-bundle-sample.pdf] [none|copy|item]
import fs from 'node:fs';
import {bundleForms,bundleValues,bundlePlan,blankSchedule} from '../shared/bundle-forms.mjs';
import {buildBundlePdf} from '../shared/bundle-pdf-core.mjs';
const out=process.argv[2]||'tmp/r8b3b-bundle-sample.pdf',duplex=process.argv[3]||'none';
const prospect={name:'홍길동',residentRegistrationNumber:'400101-1000000',address:'경기도 가상시 가상구 가상로 12, 101동 1203호',phone:'010-0000-0000',contactName:'홍길순',contactRelation:'딸',contactPhone:'010-0000-0001',application:{hasGuardian:'yes'}};
const {values}=bundleValues(prospect,null,{date:'2026-12-29',centerPhone:'031-000-0000',schedule:blankSchedule(),caregiver:'김요양'});
const plan=bundlePlan(prospect,{cells:{'bundle.r.welfareEquipment':{na:true},'bundle.c.welfareEquipment':{na:true}}},new Set(['contract','careGuide11','rfidConsent']));
const r=await buildBundlePdf({plan,values,forms:bundleForms,duplex,cover:{center:'미소 노인재가복지센터',recipient:'홍길동',birth:'1940-01-01',grade:'3등급'}},async p=>fs.readFileSync('public/'+p),fs.readFileSync('public/fonts/NanumGothic-Regular.ttf'));
fs.writeFileSync(out,r.bytes);console.log(out,'쪽',r.pages,'넘침',JSON.stringify(r.overflow));
