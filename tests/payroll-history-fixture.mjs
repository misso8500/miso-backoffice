// 지난 급여 가져오기 시험용 급여대장 모음: 가명 합성 데이터만. 실제 급여대장(tmp/)은 열지도 복사하지도 않는다.
import ExcelJS from 'exceljs';

export const BASIC=[['번호'],['성명'],['주민번호'],['구분'],['근무시간'],['기본급'],['서비스\n수급자'],['계약\n시급']];
export const PAY_JAN=[['주휴수당','시간'],['주휴수당','금액'],['휴일수당'],['장기근속\n장려금'],['연차수당'],['중증\n수급자\n가산'],['비과세\n급여등']];
export const PAY_OCT=[['주휴수당','시간'],['주휴수당','금액'],['휴일수당'],['장기근속\n장려금'],['연차수당'],['중증\n수급자\n가산'],['비과세\n차량수당'],['비과세\n식대'],['비과세\n기타수당'],['요양\n보호사\n보수교육']];
export const TAIL=last=>[['지급총액'],['비과세\n제외\n(4대보험\n신고금액)'],['갑근세','','공제내역'],['주민세','','공제내역'],['국민연금\n(4.5%)','','공제내역'],['건강보험\n(3.545%)','','공제내역'],['장기요양\n(12.95%)','','공제내역'],['고용보험\n(0.9%)','','공제내역'],['공제액','','공제내역'],['본인\n부담금'],['실지급액'],[last],['고용\n(회사)'],['산재\n(회사)'],['4대보험\n산재포함']];
export const JAN=[...BASIC,...PAY_JAN,...TAIL('퇴직금')];
export const OCT=[...BASIC,...PAY_OCT,...TAIL('퇴직금')];
export const FIX=[...BASIC,...PAY_OCT,...TAIL('차액 지급')];
export const key=h=>h[1]?`${h[0]}|${h[1]}`:h[0];

// rows: [{values:{header: value}, merge?: n}] — merge는 번호·성명·주민번호 칸을 아래 n행과 병합한다.
export function ledger(w,name,headers,rows){
  const s=w.addWorksheet(name);
  s.getCell('A2').value=name.replace(/^\d+년 /,'')+' 급여대장';
  headers.forEach((h,i)=>{
    const c=i+1;
    if(h.length===1){s.getCell(7,c).value=h[0];s.mergeCells(7,c,9,c);}
    else{s.getCell(7,c).value=h[2]||'지급내역';s.getCell(8,c).value=h[0];s.getCell(9,c).value=h[1]||null;}
  });
  // 주휴수당은 8행에서 두 칸 병합, 9행에 시간/금액
  const weekly=headers.findIndex(h=>h[0]==='주휴수당')+1;s.mergeCells(8,weekly,8,weekly+1);
  let r=10;
  for(const row of rows){
    headers.forEach((h,i)=>{const v=row.values[key(h)];if(v!==undefined)s.getCell(r,i+1).value=v;});
    if(row.merge)for(const c of row.mergeCols||[1,2,3])s.mergeCells(r,c,r+row.merge,c);
    r++;
  }
  return s;
}
export const col=(headers,k)=>{const i=headers.findIndex(h=>key(h)===k)+1;let s='';for(let n=i;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;};
export const DEDUCT=['갑근세','주민세','국민연금\n(4.5%)','건강보험\n(3.545%)','장기요양\n(12.95%)','고용보험\n(0.9%)'];
export const deductions=([tax,local,pension,health,care,employment])=>Object.fromEntries(DEDUCT.map((k,i)=>[k,[tax,local,pension,health,care,employment][i]]));

// 1월(30칸): 가명병, 비과세 급여등 한 칸
export const janRow={values:{'번호':1,'성명':'가명 병','주민번호':new Date(Date.UTC(1975,4,5)),'구분':'방문요양','근무시간':60,'기본급':600000,'서비스\n수급자':'수급자을','계약\n시급':13000,
  '주휴수당|시간':3,'주휴수당|금액':120000,'연차수당':36000,'비과세\n급여등':200000,'지급총액':956000,'비과세\n제외\n(4대보험\n신고금액)':756000,
  ...deductions([0,0,35910,26800,3520,6800]),'공제액':73030,'본인\n부담금':0,'실지급액':882970,'퇴직금':63000,'고용\n(회사)':8690,'산재\n(회사)':0}};
// 1월 실제 배치: 두 행 근로자의 아래 행은 번호(A)·성명(B) 모두 빈 칸(병합 아님), 지급총액 수식은 첫 행에 두 행 범위로.
// 표 끝은 A='계', B='N 명'(성명 칸에 인원), 지급총액 = SUM(위 행들).
export const janRows=[janRow,
  {values:{'번호':2,'성명':'가명 정','주민번호':new Date(Date.UTC(1985,2,3)),'구분':'방문요양','근무시간':30,'기본급':300000,'서비스\n수급자':'수급자무','계약\n시급':12000,
    '주휴수당|금액':60000,'지급총액':{formula:'SUM(F11:F12,I11:O12)',result:600000},'비과세\n제외\n(4대보험\n신고금액)':600000,
    ...deductions([0,0,28500,0,0,0]),'공제액':28500,'본인\n부담금':0,'실지급액':571500}},
  {values:{'구분':'방문요양','근무시간':20,'기본급':200000,'서비스\n수급자':'수급자기','주휴수당|금액':40000}},
  {values:{'번호':'계','성명':'2 명','지급총액':{formula:'SUM(P10:P12)',result:1556000},'실지급액':{formula:'SUM(Z10:Z12)',result:1454470}}},
  {values:{}}
];
// 10월(33칸): 가명갑 한 행, 가명을 두 행 병합
export const octRows=[
  {values:{'번호':1,'성명':'가명갑','주민번호':'700101-2000000','구분':'방문요양','근무시간':50,'기본급':500000,'서비스\n수급자':'수급자갑','계약\n시급':13000,
    '주휴수당|시간':2.5,'주휴수당|금액':100000,'연차수당':30000,'요양\n보호사\n보수교육':40000,'지급총액':670000,'비과세\n제외\n(4대보험\n신고금액)':670000,
    ...deductions([0,0,31820,23750,3120,6030]),'공제액':64720,'본인\n부담금':0,'실지급액':605280,'퇴직금':0}},
  {merge:1,values:{'번호':2,'성명':'가명을','주민번호':new Date(Date.UTC(1980,1,2)),'구분':'가족요양','근무시간':30,'기본급':300000,'서비스\n수급자':'수급자병','계약\n시급':12000,
    '주휴수당|금액':50000,'연차수당':20000,'비과세\n식대':100000,'지급총액':{formula:'SUM(F11:F12,J11:R12)',result:720000},'비과세\n제외\n(4대보험\n신고금액)':620000,
    ...deductions([0,0,29450,22290,2920,5580]),'공제액':{formula:'SUM(U11:Z11)',result:60240},'본인\n부담금':150000,'실지급액':{formula:'S11-AA11-AB11',result:509760}}},
  {values:{'구분':'방문요양','근무시간':20,'기본급':200000,'서비스\n수급자':'수급자정','계약\n시급':12000,'주휴수당|금액':40000,'연차수당':10000}},
  // 10월 실제 배치: A='계'(성명 빈 칸) 다음 직종별 소계 3행(A 직종, D 'N 명'), 그 뒤 빈 행.
  {values:{'번호':'계','지급총액':{formula:'SUM(S67:S69)',result:1390000},'실지급액':{formula:'SUM(AC67:AC69)',result:1115040}}},
  {values:{'번호':'센터장','구분':'0 명','지급총액':0,'실지급액':0}},
  {values:{'번호':'사회복지사','구분':'1 명','지급총액':670000,'실지급액':605280}},
  {values:{'번호':'요양보호사','구분':'1 명','지급총액':{formula:'SUM(S11:S12)',result:720000},'실지급액':509760}},
  {values:{}},
  {values:{'성명':'가명무','근무시간':10,'기본급':100000,'지급총액':100000}}
];
export const fixRows=[
  {merge:1,mergeCols:[2,3],values:{'번호':'4월','성명':'가명갑','주민번호':'700101-2000000','지급총액':670000,'실지급액':605280}},
  {values:{'번호':'4월(수정)','지급총액':700000,'실지급액':635030,'차액 지급':29750}}
];

export const endRow=(gross,net)=>({values:{'번호':'계','지급총액':gross,'실지급액':net}});
export async function fixture(){
  const w=new ExcelJS.Workbook();
  ledger(w,'2026년 1월',JAN,janRows);
  ledger(w,'2026년 3월',JAN,[janRow,endRow(956000,882970)]);
  ledger(w,'2026년 4월',JAN,[janRow,endRow(956000,882970)]);
  ledger(w,'2026년 10월',OCT,octRows);
  ledger(w,'2026년 11월',OCT,[octRows[0],endRow(670000,605280)]);
  const t=w.addWorksheet('갑근세');
  for(let d=1;d<=11;d++)t.getCell(5,d+2).value=d;
  t.addRow([]);
  t.getRow(7).values=[770,775,1000,500,0,0,0,0,0,0,0,0,0];
  t.getRow(8).values=[775,780,1100,550,0,0,0,0,0,0,0,0,0];
  t.getRow(9).values=['10,000천원 초과'];
  ledger(w,'2026년 급여 착오분',FIX,fixRows).getCell('A7').value='귀속';
  w.addWorksheet('(참조) 근로자개인정보').getCell('A1').value='가명';
  return Buffer.from(await w.xlsx.writeBuffer());
}
