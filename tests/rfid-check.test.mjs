import test from 'node:test'
import assert from 'node:assert/strict'
import {checkRfid,compareRfid} from '../src/lib/rfid-check.ts'

const plan={number:'A',from:3600,to:10800,kind:'자동전송',start:3600,end:10800}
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