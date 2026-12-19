const compact = (value: string) => value.replace(/\s/g, '')
function timestamp(value: string) {
  const match = value.trim().match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})\s+(\d{1,2}):([0-5]\d)(?::[0-5]\d)?$/)
  if (!match || Number(match[4]) > 23) return
  const [, year, month, day, hour, minute] = match
  return { date: [year, month.padStart(2,'0'), day.padStart(2,'0')].join('-'), time: hour.padStart(2,'0') + ':' + minute }
}

export async function readVisitTransfers(buffer: ArrayBuffer, month: string, today: string) {
  const { default: { Workbook } } = await import('exceljs')
  const workbook = await new Workbook().xlsx.load(buffer)
  const sheet = workbook.worksheets[0]
  const headers = new Map<string, number>()
  sheet?.getRow(2).eachCell((cell, index) => {
    const key = compact(cell.text)
    if (!headers.has(key)) headers.set(key, index)
  })
  const required = ['수급자명','인정번호','서비스관리자명','시작시간','종료시간','사용여부','급여종류']
  if (!sheet || required.some(key => !headers.has(key))) throw new Error('전송내용 엑셀의 두 번째 행에서 필수 열을 찾지 못했습니다.')
  const visits: {date:string;name:string;number:string;manager:string;start:string;end:string}[] = []
  const skipped: string[] = []
  sheet.eachRow((row, index) => {
    if (index <= 2) return
    const get = (key:string) => row.getCell(headers.get(key)!).text.trim()
    const timeCell = (key:string) => {
      const value = row.getCell(headers.get(key)!).value
      return timestamp(value instanceof Date ? value.toISOString().slice(0,19).replace('T',' ') : get(key))
    }
    const start = timeCell('시작시간')
    if (!start && (get('수급자명') || get('인정번호'))) skipped.push(index+'행 시작시간 오류')
    if (!start || !start.date.startsWith(month+'-')) return
    const {date} = start
    const parsed = new Date(date+'T00:00:00Z')
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== date || date > today) {
      skipped.push(index+'행 방문일 오류 또는 미래 날짜')
      return
    }
    const end = timeCell('종료시간')
    const name = get('수급자명'), number = compact(get('인정번호')).toUpperCase(), manager = get('서비스관리자명')
    if (!name || !number || !manager || get('사용여부') !== '사용' || get('급여종류') !== '요양' || end?.date !== date || end.time <= start.time) {
      skipped.push(index+'행 '+name+' 입력값·사용여부·급여종류 확인')
      return
    }
    visits.push({date,name,number,manager,start:start.time,end:end.time})
  })
  return {visits,skipped}
}
