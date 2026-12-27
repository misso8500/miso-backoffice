// docs/guides/guides.json(점검표 데이터 원본)을 게시용 docs/guides/index.html 안에 넣는다.
// 앱의 개발자 › 사용자 점검표도 같은 JSON을 읽는다. JSON을 고친 뒤 이 스크립트를 실행한다.
import { readFile, writeFile } from 'node:fs/promises';

const PAGE = 'docs/guides/index.html', DATA = 'docs/guides/guides.json';
const START = '<script id="guides-data" type="application/json">', END = '</script>';

export function embed(html, json) {
  const body = JSON.stringify(JSON.parse(json)).replace(/</g, '\\u003c');
  const block = START + body + END;
  const at = html.indexOf(START);
  if (at < 0) return html.replace('<script>\nconst VERDICTS', block + '\n<script>\nconst VERDICTS');
  return html.slice(0, at) + block + html.slice(html.indexOf(END, at) + END.length);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await writeFile(PAGE, embed(await readFile(PAGE, 'utf8'), await readFile(DATA, 'utf8')));
  console.log('embedded ' + DATA + ' into ' + PAGE);
}
