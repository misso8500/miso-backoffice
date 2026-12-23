import type {Worksheet} from 'exceljs';

export type Columns={key:number;month:number;amount:number};
type Entry={row:number;amount:number};
type Records=Map<string,Entry>;

function monthOf(value:unknown){
  if(value instanceof Date&&Number.isFinite(value.getTime()))return value.toISOString().slice(0,7);
  const match=String(value??'').trim().match(/^(\d{4})([-./]?)(\d{2})(?:\2(\d{2}))?$/);
  if(!match)return '';
  const month=match[1]+'-'+match[3];
  const date=month+'-'+(match[4]??'01');
  return Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date?month:'';
}

function amountOf(value:unknown){
  const text=String(value??'').trim();
  if(!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text))return null;
  const amount=Number(text.replaceAll(',',''));
  return Number.isSafeInteger(amount)?amount:null;
}

export function readRecords(sheet:Worksheet,header:number,columns:Columns,month:string):Records {
  const records:Records=new Map();
  const indices=Object.values(columns);
  if(!Number.isInteger(header)||header<1||header>=sheet.rowCount)throw Error('열 제목 행과 데이터 범위를 확인하세요.');
  if(new Set(indices).size!==3||indices.some(i=>!Number.isInteger(i)||i<1||i>sheet.columnCount))
    throw Error('대조 번호, 귀속월, 금액 열을 각각 다르게 선택하세요.');
  sheet.eachRow((row,index)=>{
    if(index<=header)return;
    const key=row.getCell(columns.key).value;
    const id=typeof key==='string'?key.trim():typeof key==='number'&&Number.isSafeInteger(key)?String(key):'';
    if(!id)throw Error(index+'행의 대조 번호를 확인하세요. 합계 행을 제외하고 수식은 값으로 바꿔 주세요.');
    if(monthOf(row.getCell(columns.month).value)!==month)
      throw Error(index+'행의 귀속월을 확인하세요. '+month+' 자료만 선택하세요.');
    const amount=amountOf(row.getCell(columns.amount).value);
    if(amount===null)throw Error(index+'행의 금액을 원 단위 정수로 확인하세요. 빈칸과 수식은 계산하지 않습니다.');
    const prior=records.get(id);
    if(prior)throw Error(prior.row+'행과 '+index+'행의 대조 번호가 같습니다. 건별로 고유한 번호가 필요합니다.');
    records.set(id,{row:index,amount});
    if(records.size>20000)throw Error('한 파일에 20,000건까지 비교할 수 있습니다.');
  });
  if(!records.size)throw Error('열 제목 아래에 비교할 자료가 없습니다.');
  return records;
}

export function comparePayments(claims:Records,payments:Records){
  const rows=Array.from(new Set([...claims.keys(),...payments.keys()]),id=>{
    const claim=claims.get(id),payment=payments.get(id);
    const difference=claim&&payment?payment.amount-claim.amount:null;
    if(difference!==null&&!Number.isSafeInteger(difference))throw Error('차액이 계산 범위를 넘습니다.');
    const status=!claim?'지급자료에만 있음':!payment?'청구자료에만 있음':difference===0?'금액 일치':'금액 차이';
    return {claim,payment,difference,status};
  });
  const sum=(records:Records)=>{
    let total=0;
    for(const {amount} of records.values()){
      total+=amount;
      if(!Number.isSafeInteger(total))throw Error('합계가 계산 범위를 넘습니다.');
    }
    return total;
  };
  return {rows,claimed:sum(claims),paid:sum(payments)};
}
