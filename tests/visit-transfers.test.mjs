import test from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import {readVisitTransfers} from '../src/lib/visit-transfers.ts'

test('조회 월의 여러 방문일을 읽고 다른 달, 미래, 잘못된 날짜를 제외한다', async () => {
  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet('전송내용')
  sheet.addRow(['전송내용'])
  sheet.addRow(['수급자명','인정번호','서비스관리자명','시작시간','종료시간','사용여부','급여종류'])
  for (const date of ['2026-01-31','2026-02-01','2026-02-18','2026-02-19','2026-02-30','2026-03-01']) {
    const time = hour => date.endsWith('18') ? new Date(date+'T'+hour+':00:00Z') : date+' '+hour+':00'
    sheet.addRow(['수급자',date,'담당자',time('09'),time('10'),'사용','요양'])
  }
  const result = await readVisitTransfers(await book.xlsx.writeBuffer(),'2026-02','2026-02-18')
  assert.deepEqual(result.visits.map(v=>[v.date,v.start,v.end]),[
    ['2026-02-01','09:00','10:00'],['2026-02-18','09:00','10:00']
  ])
  assert.equal(result.skipped.length,2)
})
