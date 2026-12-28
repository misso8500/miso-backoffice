const tolerance=1800
export function checkRfid(row){
  const {start,end,from,to,kind}=row
  const a=start===null?null:start-from,b=end===null?null:end-to
  const noStart=start===null||['시작미전송','종료전송','태그미전송'].includes(kind)
  const noEnd=end===null||['종료미전송','시작전송','태그미전송'].includes(kind)
  const near=a!==null&&Math.abs(a)<=tolerance
  if(noStart&&noEnd)return '태그미전송'
  if(noStart)return '시작미전송'
  if(noEnd)return '종료미전송'
  if(start>=end)return '시간 오류'
  if(near&&b!==null&&b>tolerance)return '초과전송'
  return near&&b!==null&&Math.abs(b)<=tolerance?'정상':'계획 불일치'
}

// 막는 이상 건인지. '계획 불일치'는 계획표와 실제로 대조된 태그(planned)에서만 막는다(Ruling D·I).
export function blockingRfid(row){
  const result=checkRfid(row)
  return result!=='정상'&&!(result==='계획 불일치'&&row.planned!==true)
}

export function sameTransfer(a,b){
  return ['from','to','start','end','kind','worker'].every(key=>a[key]===b[key])
}