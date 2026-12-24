import type {Worksheet} from 'exceljs';

export type Columns={key:number;month:number;amount:number};
export type Entry={row:number;amount:number};
type Records=Map<string,Entry[]>;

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

export type CellIssue={address:string;field:'대조 번호'|'귀속월'|'금액';message:string};
export class RecordIssues extends Error {
  issues:CellIssue[];
  constructor(issues:CellIssue[]){
    super(issues[0].address+' '+issues[0].message);
    this.issues=issues;
  }
}

export function readRecords(sheet:Worksheet,header:number,columns:Columns,month:string):Records {
  const records:Records=new Map();
  const issues:CellIssue[]=[];
  let count=0;
  const indices=Object.values(columns);
  if(!Number.isInteger(header)||header<1||header>=sheet.rowCount)throw Error('열 제목 행과 데이터 범위를 확인하세요.');
  if(new Set(indices).size!==3||indices.some(i=>!Number.isInteger(i)||i<1||i>sheet.columnCount))
    throw Error('대조 번호, 귀속월, 금액 열을 각각 다르게 선택하세요.');
  sheet.eachRow((row,index)=>{
    if(index<=header)return;
    if(++count>20000)throw Error('한 파일에 20,000행까지 비교할 수 있습니다.');
    const keyCell=row.getCell(columns.key);
    const monthCell=row.getCell(columns.month);
    const amountCell=row.getCell(columns.amount);
    const key=keyCell.value;
    const id=typeof key==='string'?key.trim():typeof key==='number'&&Number.isSafeInteger(key)?String(key):'';
    const period=monthOf(monthCell.value);
    const amount=amountOf(amountCell.value);
    if(!id)issues.push({address:keyCell.address,field:'대조 번호',message:'대조 번호가 필요합니다. 합계 행을 제외하고 수식은 값으로 바꿔 주세요.'});
    if(period!==month)issues.push({address:monthCell.address,field:'귀속월',message:period?
      '귀속월이 다릅니다. '+month+' 자료만 선택하세요.':'귀속월 형식을 확인하세요. 예시 '+month+' 또는 '+month+'-01'});
    if(amount===null)issues.push({address:amountCell.address,field:'금액',message:'금액은 원 단위 정수로 입력하세요. 빈칸과 수식은 계산하지 않습니다.'});
    if(issues.length||amount===null)return;
    const entries=records.get(id)??[];
    entries.push({row:index,amount});
    records.set(id,entries);
  });
  if(issues.length)throw new RecordIssues(issues);
  if(!records.size)throw Error('열 제목 아래에 비교할 자료가 없습니다.');
  return records;
}

export function comparePayments(claims:Records,payments:Records){
  const rows=[];
  const duplicates:{index:number;claims:Entry[];payments:Entry[]}[]=[];
  let claimed=0,paid=0;
  for(const id of new Set([...claims.keys(),...payments.keys()])){
    const left=claims.get(id)??[],right=payments.get(id)??[];
    // Keep both sides out of totals until repeated identifiers can be reconciled.
    if(left.length>1||right.length>1){
      duplicates.push({index:duplicates.length+1,claims:left,payments:right});
      continue;
    }
    const claim=left[0],payment=right[0];
    const difference=claim&&payment?payment.amount-claim.amount:null;
    if(difference!==null&&!Number.isSafeInteger(difference))throw Error('차액이 계산 범위를 넘습니다.');
    claimed+=claim?.amount??0;
    paid+=payment?.amount??0;
    if(!Number.isSafeInteger(claimed)||!Number.isSafeInteger(paid))throw Error('합계가 계산 범위를 넘습니다.');
    const status=!claim?'지급자료에만 있음':!payment?'청구자료에만 있음':difference===0?'금액 일치':'금액 차이';
    rows.push({claim,payment,difference,status});
  }
  return {rows,duplicates,claimed,paid};
}

type Side='청구자료'|'지급자료';
const identifiers=['대조번호','청구번호','청구건번호','청구명세서번호'];
const periods=['귀속월','귀속연월','제공월','제공연월','제공일','제공일자','급여제공월','급여제공일자'];
const amounts={청구자료:['청구액','청구금액'],지급자료:['지급액','지급금액','실지급액','실지급금액']};
const known=new Set([...identifiers,...periods,...amounts.청구자료,...amounts.지급자료,'번호','금액','지급일','지급일자','지급월','청구일','연번','수급자명']);

export function suggestColumns(sheet:Worksheet,side:Side,header:number){
  const labels=new Map<number,string>();
  const choices:Record<keyof Columns,number[]>={key:[],month:[],amount:[]};
  if(Number.isInteger(header)&&header>0&&header<=sheet.rowCount){
    sheet.findRow(header)?.eachCell((cell,index)=>{
      if(typeof cell.value!=='string'||cell.isMerged)return;
      const label=cell.value.normalize('NFC').replace(/\s/g,'');
      const amount=label.replace(/\(원\)$/,'');
      if(identifiers.includes(label))choices.key.push(index);
      else if(periods.includes(label))choices.month.push(index);
      else if(amounts[side].includes(amount))choices.amount.push(index);
      // A user can select a data row. Never echo arbitrary spreadsheet values.
      if(known.has(label)||known.has(amount))labels.set(index,label);
    });
  }
  const unique=(indices:number[])=>indices.length===1?indices[0]:0;
  const columns={key:unique(choices.key),month:unique(choices.month),amount:unique(choices.amount)};
  return {labels,columns,choices};
}

export function suggestHeader(sheet:Worksheet,side:Side){
  let found=0;
  for(let i=1;i<=Math.min(20,sheet.rowCount-1);i++){
    const {choices}=suggestColumns(sheet,side,i);
    if(Object.values(choices).every(list=>list.length)){
      if(found)return 0;
      found=i;
    }
  }
  return found||1;
}

export const paymentFilters=['확인 필요','금액 차이','청구자료에만 있음','지급자료에만 있음','중복 번호','금액 일치','전체'] as const;
export type PaymentFilter=typeof paymentFilters[number];
export type PaymentSide='양쪽'|'청구'|'지급';

export function filterPayments(result:ReturnType<typeof comparePayments>,filter:PaymentFilter,side:PaymentSide,query:string){
  const number=query===''?null:/^[1-9]\d*$/.test(query)?Number(query):NaN;
  const counts:Record<string,number>=Object.fromEntries(paymentFilters.map(label=>[label,0]));
  const matches=(status:string)=>{
    counts[status]++;
    counts['전체']++;
    if(status!=='금액 일치')counts['확인 필요']++;
    return filter==='전체'||filter===status||(filter==='확인 필요'&&status!=='금액 일치');
  };
  const rows=result.rows.filter(r=>{
    if(number!==null&&!(side!=='지급'&&r.claim?.row===number)&&!(side!=='청구'&&r.payment?.row===number))return false;
    return matches(r.status);
  });
  const duplicates=result.duplicates.filter(group=>{
    if(number!==null&&!(side!=='지급'&&group.claims.some(r=>r.row===number))&&
      !(side!=='청구'&&group.payments.some(r=>r.row===number)))return false;
    return matches('중복 번호');
  });
  return {rows,duplicates,counts,invalid:number!==null&&!Number.isSafeInteger(number)};
}
