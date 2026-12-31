import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import JSZip from 'jszip';
import {ledgerHwpx,fillSection} from '../src/lib/sign-ledger-hwpx.ts';
import {ledgerPaperMarkup} from '../src/lib/sign-ledger.ts';

// 채우기용 한글 서식에 확인대장을 채운다. 지어낸 이름만 쓴다.
const template=readFileSync(new URL('../public/templates/sign-ledger-fill.hwpx',import.meta.url));
const inst={name:'가상센터',address:'가상시 가상로 1',representative:'가대표'};
const row=i=>({date:`1/${i}`,item:'설명 확인',recipient:`가상${i}`,signer:i%2?`가상${i}`:'',relation:i%2?'본인':''});
const ledger=n=>({title:'2027년 <계획> 설명 & 확인',content:'줄1\n줄2',period:'1/2~1/15',manager:'가상담당',issuedOn:'2027-01-15',rows:Array.from({length:n},(_,i)=>row(i+1))});

test('18줄 이하는 자리표시만 채우고 남은 줄은 비운다',async()=>{
  const out=await ledgerHwpx(template,ledger(2),inst);
  const zip=await JSZip.loadAsync(out);
  assert.equal(Object.keys(zip.files)[0],'mimetype');
  const s=await zip.file('Contents/section0.xml').async('string');
  assert.equal(/\{\{[A-Z0-9_]+\}\}/.test(s),false);
  assert.ok(s.includes('2027년 &lt;계획&gt; 설명 &amp; 확인'));
  assert.ok(s.includes('줄1 줄2'));
  assert.ok(s.includes('2027년 1월 15일')&&s.includes('가상센터장 가대표'));
  assert.ok(s.includes('>가상2<'));
  assert.ok(s.includes('rowCnt="19"'));
  assert.equal(/\{\{/.test(await zip.file('Preview/PrvText.txt').async('string')),false);
});

test('40줄이면 54줄(3쪽) 표가 되고 줄 주소가 이어진다',async()=>{
  const zip0=await JSZip.loadAsync(template);
  const s=fillSection(await zip0.file('Contents/section0.xml').async('string'),ledger(40),inst);
  assert.ok(s.includes('rowCnt="55"'));
  assert.ok(s.includes('rowAddr="54"'));
  assert.ok(s.includes('>가상40<'));
  assert.equal(/\{\{/.test(s),false);
  // 연번 1~54가 모두 있다.
  for(const n of [1,18,19,54])assert.ok(s.includes(`>${n}<`),String(n));
  // 시험 밖에서 한글 검사기로 열어 보도록 파일을 남길 수 있다.
  if(process.env.SIGN_LEDGER_OUT){const out=await ledgerHwpx(template,ledger(40),inst);writeFileSync(process.env.SIGN_LEDGER_OUT,out);}
});

test('종이 미리보기는 18줄 단위로 빈 줄을 채우고 글자를 이스케이프한다',()=>{
  const html=ledgerPaperMarkup(ledger(20),inst,'2027-01-15');
  assert.equal((html.match(/<tr><td>/g)||[]).length,36);
  assert.ok(html.includes('2027년 &lt;계획&gt; 설명 &amp; 확인'));
  assert.ok(html.includes('가상센터장 가대표')&&html.includes('2027년 1월 15일'));
  const blank=ledgerPaperMarkup({...ledger(0),issuedOn:''},inst,'2027-01-15');
  assert.ok(blank.includes('년        월        일'));
});
