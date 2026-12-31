// 확인대장: 수급자·보호자에게 서명 받는 센터 공용 대장. 서버 검사와 화면이 같이 쓴다.
export const LEDGER_ROWS_PER_PAGE=18;
export const LEDGER_MAX_ROWS=300;
export const LEDGER_RELATIONS=['본인','보호자','가족','기타'];
const LIMITS={title:80,content:600,period:60,manager:60,issuedOn:10,date:10,item:60,recipient:40,signer:40,relation:10};

export const emptyLedgerRow=(item='')=>({date:'',item,recipient:'',signer:'',relation:''});
export const emptyLedger=(issuedOn='')=>({title:'',content:'',period:'',manager:'',issuedOn,rows:[]});

/** 종이에 그릴 줄 수: 적어도 한 쪽(18줄), 넘으면 쪽 단위로 채운다(빈 줄은 손으로 쓴다). */
export const paperRowCount=n=>Math.max(1,Math.ceil(Math.max(n,1)/LEDGER_ROWS_PER_PAGE))*LEDGER_ROWS_PER_PAGE;

/** 입력 검사. 틀리면 문구를 담은 Error를 던진다(서버는 400으로 바꾼다). */
export function checkLedger(body){
  const fail=message=>{throw Object.assign(new Error(message),{status:400});};
  if(!body||typeof body!=='object')fail('확인대장 내용을 확인해 주세요.');
  const text=(value,key,label)=>{
    if(value===undefined||value===null)value='';
    if(typeof value!=='string')fail(`${label}을(를) 확인해 주세요.`);
    const v=value.replace(/\r\n?/g,'\n').trim();
    if(v.length>LIMITS[key])fail(`${label}은(는) ${LIMITS[key]}자까지 쓸 수 있습니다.`);
    return v;
  };
  const title=text(body.title,'title','제목');
  if(!title)fail('제목을 써 주세요.');
  const issuedOn=text(body.issuedOn,'issuedOn','맺음 날짜');
  if(issuedOn&&!/^\d{4}-\d{2}-\d{2}$/.test(issuedOn))fail('맺음 날짜를 확인해 주세요.');
  if(!Array.isArray(body.rows)||body.rows.length>LEDGER_MAX_ROWS)fail(`서명 줄은 ${LEDGER_MAX_ROWS}줄까지 쓸 수 있습니다.`);
  const rows=body.rows.map(row=>{
    if(!row||typeof row!=='object')fail('서명 줄을 확인해 주세요.');
    const relation=text(row.relation,'relation','관계');
    if(relation&&!LEDGER_RELATIONS.includes(relation))fail('관계를 확인해 주세요.');
    return {date:text(row.date,'date','일자'),item:text(row.item,'item','항목'),recipient:text(row.recipient,'recipient','수급자'),signer:text(row.signer,'signer','확인자'),relation};
  });
  return {title,content:text(body.content,'content','확인 내용'),period:text(body.period,'period','확인 기간'),manager:text(body.manager,'manager','담당자'),issuedOn,rows};
}
