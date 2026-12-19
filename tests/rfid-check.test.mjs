import test from 'node:test'
import assert from 'node:assert/strict'
import {checkRfid,compareRfid,tagLabel,parseRfid} from '../src/lib/rfid-check.ts'
import ExcelJS from 'exceljs'

const plan={number:'A',from:3600,to:10800,kind:'자동전송',start:3600,end:10800}
test('수정 표시, 수정 이력, 미전송 상태를 계획 시간 판정과 구분한다',async()=>{
  const book=new ExcelJS.Workbook(), sheet=book.addWorksheet('전송')
  sheet.addRow(['','','','급여계약통보','급여계약통보','서비스제공','서비스제공'])
  sheet.addRow(['수급자성명(서명)','인정관리번호','구분','시작','종료','시작','종료'])
  const start='2026-02-01 09:00',end='2026-02-01 12:00'
  sheet.addRow(['테스트','A','자동전송',start,end,start+' (수정)',end])
  const {entries}=await parseRfid(await book.xlsx.writeBuffer())
  assert.equal(compareRfid(entries,[])[0].status,'전송수정')
  const person={id:'a',name:'테스트',careNumber:'A',document:{reviews:[{completion:{after:plan}}]}}
  const rows=compareRfid([{...plan,name:'테스트'},{...plan,name:'테스트',number:'B'}],[],[person])
  assert.deepEqual(rows.map(r=>[r.recipientId,r.tag]),[['a','전송수정'],[undefined,'전송완료']])
  assert.equal(tagLabel({...plan,kind:'전송수정'}),'전송수정')
  assert.equal(tagLabel({...plan,edited:true,start:null}),'시작미전송')
  assert.equal(tagLabel({...plan,end:null}),'종료미전송')
  assert.equal(tagLabel({...plan,start:null,end:null}),'태그미전송')
})
test('RFID compares both endpoints to the second',()=>{
  for(const [start,end,status] of [
    [1800,12600,'정상'],[5400,9000,'정상'],[1799,10800,'계획 불일치'],
    [5401,10800,'계획 불일치'],[3600,8999,'계획 불일치'],[3600,12601,'초과전송'],
    [null,null,'태그미전송'],[null,10800,'시작미전송'],[3600,null,'종료미전송']
  ])assert.equal(checkRfid({...plan,start,end}),status)
  assert.equal(checkRfid({...plan,kind:'종료미전송'}),'종료미전송')
})
test('RFID identifies missing schedule rows by recipient and both planned times',()=>{
  const results=compareRfid([plan],[plan,{...plan,number:'B'},{...plan,from:15000,to:18000}])
  assert.deepEqual(results.map(r=>r.status),['정상','태그미전송','태그미전송'])
})
