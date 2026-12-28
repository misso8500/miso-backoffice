import {test} from 'node:test';
import assert from 'node:assert/strict';
import {entriesToTransfers} from '../src/lib/rfid-recipient-replace.ts';

const sec=text=>Date.parse(text.replace(' ','T')+'Z')/1000;
const entry=(start,end,number='L0000000001')=>({line:2,name:'가상',worker:'직원',number,kind:'자동전송',from:0,to:0,start:sec(start),end:end&&sec(end)});

test('entries become transfer rows and an open end stays null',()=>{
  const {rows,skipped}=entriesToTransfers([entry('2026-12-02 09:00:00','2026-12-02 10:30:00'),entry('2026-12-03 09:00:00',null)],'2026-12','L0000000001');
  assert.equal(skipped,0);assert.equal(rows.length,2);
  assert.deepEqual(rows[0],{number:'L0000000001',name:'가상',worker:'직원',service:'방문요양',kind:'자동전송',minutes:90,start:'2026-12-02 09:00:00',end:'2026-12-02 10:30:00',active:true});
  assert.equal(rows[1].end,null);assert.equal(rows[1].minutes,null);
});
test('other recipients and other months are rejected',()=>{
  assert.throws(()=>entriesToTransfers([entry('2026-12-02 09:00:00',null),entry('2026-12-02 09:00:00',null,'L0000000002')],'2026-12','L0000000001'),/다른 수급자 행이 있습니다\./);
  assert.throws(()=>entriesToTransfers([entry('2026-11-02 09:00:00',null)],'2026-12','L0000000001'),/12월 자료가 아닙니다\./);
});
test('untransmitted rows (start null) are skipped and counted',()=>{
  const {rows,skipped}=entriesToTransfers([{...entry('2026-12-02 09:00:00',null),start:null},entry('2026-12-03 09:00:00','2026-12-03 10:00:00')],'2026-12','L0000000001');
  assert.equal(rows.length,1);assert.equal(skipped,1);
});
test('stored service is carried over, default 방문요양 when none',()=>{
  const e=[entry('2026-12-02 09:00:00',null)];
  const stored=s=>({number:'L0000000001',service:s}),other={number:'L0000000002',service:'방문간호'};
  assert.equal(entriesToTransfers(e,'2026-12','L0000000001',[stored('방문목욕'),stored('방문목욕'),stored('방문요양'),other,other,other]).rows[0].service,'방문목욕');
  assert.equal(entriesToTransfers(e,'2026-12','L0000000001',[other]).rows[0].service,'방문요양');
  assert.equal(entriesToTransfers(e,'2026-12','L0000000001').rows[0].service,'방문요양');
});
