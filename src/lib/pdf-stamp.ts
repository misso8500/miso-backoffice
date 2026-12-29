import type {PDFFont,PDFPage} from 'pdf-lib';

// 빈 서식 위에 글과 체크를 찍는 도구. 좌표는 서식 한 쪽을 가로 924칸으로 놓고 왼쪽 위에서 잰 값이다.
export const GRID=924;
const SIZE=11,MIN_SIZE=6;
export type Mark=[x:number,y:number,scale?:number];

/** 서식과 글꼴을 읽어 찍기 도구를 준다. 최소 크기로도 칸을 넘는 항목은 overflow에 모인다. */
export async function openForm(form:ArrayBuffer|Uint8Array,fontFile:ArrayBuffer|Uint8Array){
 const [{PDFDocument},{default:fontkit}]=await Promise.all([import('pdf-lib'),import('@pdf-lib/fontkit')]);
 const pdf=await PDFDocument.load(form);pdf.registerFontkit(fontkit);// 추려 넣으면(subset) 글자가 빠지므로 글꼴 전체를 넣는다.
 const font:PDFFont=await pdf.embedFont(fontFile,{subset:false});
 const pages=pdf.getPages(),{width,height}=pages[0].getSize(),k=width/GRID,overflow:string[]=[];
 const text=(page:PDFPage,label:string,value:string,x:number,y:number,max:number,start=SIZE)=>{
  const line=(value||'').replace(/\s+/g,' ').trim();if(!line)return;
  let size=start;while(size>MIN_SIZE&&font.widthOfTextAtSize(line,size)>max*k)size-=.25;
  if(font.widthOfTextAtSize(line,size)>max*k&&!overflow.includes(label))overflow.push(label);
  page.drawText(line,{x:x*k,y:height-y*k,size,font});
 };
 // 한 줄에 안 들어가면 가운데에 가까운 띄어쓰기(또는 ~ 뒤)에서 나눠 두 줄로 찍는다. y는 한 줄일 때의 바닥선, gap은 두 줄 사이.
 const text2=(page:PDFPage,label:string,value:string,x:number,y:number,max:number,start=SIZE,gap=start/k*1.1)=>{
  const line=(value||'').replace(/\s+/g,' ').trim();
  if(font.widthOfTextAtSize(line,start)<=max*k)return text(page,label,line,x,y,max,start);
  const cuts=[...line.matchAll(/ |~/g)].map(c=>c[0]==='~'?c.index+1:c.index);
  if(!cuts.length)return text(page,label,line,x,y,max,start);
  const cut=cuts.reduce((a,b)=>Math.abs(b-line.length/2)<Math.abs(a-line.length/2)?b:a);
  text(page,label,line.slice(0,cut),x,y-gap/2,max,start);text(page,label,line.slice(cut),x,y+gap/2,max,start);
 };
 const check=(page:PDFPage,mark:Mark|undefined)=>{
  if(!mark)return;const [x,y,s=.65]=mark;
  for(const [x1,y1,x2,y2]of [[x-5*s,y,x-s,y+5*s],[x-s,y+5*s,x+6*s,y-7*s]])page.drawLine({start:{x:x1*k,y:height-y1*k},end:{x:x2*k,y:height-y2*k},thickness:1.3});
 };
 return {pdf,pages,text,text2,check,overflow,save:async()=>({bytes:await pdf.save(),overflow})};
}

const read=async(url:string,what:string)=>{const response=await fetch(url);if(!response.ok)throw Error(`${what} 서식을 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.`);return response.arrayBuffer();};
/** 서식과 글꼴을 한 번만 받아 둔다. 실패하면 다음에 다시 받는다. */
export function formAssets(url:string,what:string){
 let assets:Promise<[ArrayBuffer,ArrayBuffer]>|null=null;
 return async()=>{assets??=Promise.all([read(url,what),read('/fonts/NanumGothic-Regular.ttf',what)]);try{return await assets;}catch(error){assets=null;throw error;}};
}
