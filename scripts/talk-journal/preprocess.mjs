// Turns KakaoTalk group-chat exports into one worker's day-by-day work evidence, the first step of
// drafting 업무수행일지 from the chat.
//
//   node scripts/talk-journal/preprocess.mjs --out tmp/talk-work/hwang-days.json "tmp/Talk_…-1.txt" "tmp/Talk_…-2.txt"
//
// What it does, in order:
//   1. parse "2026. 9. 15. 오전 9:35, 이름 : 내용" messages (continuation lines join the message above),
//   2. drop the overlap between split export files and noise ("네", 사진, 이모티콘, deleted messages),
//   3. keep the worker's own messages, plus the director's messages addressed to the worker (flagged for review),
//   4. mask phone numbers, account numbers, resident numbers and login IDs/passwords,
//   5. group by day into 오전 (before 12:00), 오후 (12:00–18:29) and 시간외 (18:30 onwards, before 07:00).
// The output holds names of recipients and staff, so it belongs in tmp/talk-work/, which git ignores locally.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); if (i < 0) return fallback; const [, value] = args.splice(i, 2); return value; };
const out = option('--out', 'tmp/talk-work/hwang-days.json');
const worker = option('--worker', '황영상');
const director = option('--director', '신수연');
// How the director addresses the worker in the chat.
const callNames = option('--call', '황샘,황쌤,황선생,영상샘,영상쌤,영상씨,@황영상').split(',');
const files = args;
if (!files.length) { console.error('usage: preprocess.mjs [--out file] [--worker 이름] chat.txt …'); process.exit(1); }

const header = /^(\d{4})\. (\d{1,2})\. (\d{1,2})\. (오전|오후) (\d{1,2}):(\d{2}), (.+?) : (.*)$/;
const systemLine = /^(\d{4})\. (\d{1,2})\. (\d{1,2})\. (오전|오후) (\d{1,2}):(\d{2}): /;
const dayLine = /^\d{4}년 \d{1,2}월 \d{1,2}일 .요일$/;
const pad = value => String(value).padStart(2, '0');

export function parseTalk(text) {
  const messages = [];
  for (const raw of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const match = header.exec(raw);
    if (match) {
      const [, y, mo, d, half, h, mi, who, body] = match;
      const hour = Number(h) % 12 + (half === '오후' ? 12 : 0);
      messages.push({ date: `${y}-${pad(mo)}-${pad(d)}`, time: `${pad(hour)}:${mi}`, who, text: body });
    } else if (systemLine.test(raw) || dayLine.test(raw) || raw.startsWith('저장한 날짜') || /^Talk_.*\.txt$/.test(raw.trim())) continue;
    else if (messages.length) messages.at(-1).text += '\n' + raw;
  }
  return messages;
}

const noise = /^(네+|넵|넹|넴|네네|응|웅|오키|ㅇㅋ|ok|확인(했습니다|하였습니다|요)?|알겠습니다|감사합니다|수고하셨습니다|고생하셨습니다|좋습니다|맞습니다|잘 다녀오세요|다녀오세요|ㅎ+|ㅋ+|ㅠ+|사진( \d+장)?|동영상|이모티콘|메시지가 삭제되었습니다)[.~!?^ ]*$/i;
const loginWords = /비밀번호|비번|아이디|로그인|패스워드|password|\bpw\b|\bid\b/i;

export function mask(text) {
  let value = text
    .replace(/https?:\/\/\S+/g, '[링크]')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[이메일]')
    .replace(/\b\d{6}\s?-\s?[1-4]\d{6}\b/g, '[주민번호]')
    .replace(/(주민(?:등록)?번호[^0-9\n]{0,6})\d{6}(?:\s?-?\s?\d{1,7})?/g, '$1[주민번호]')
    .replace(/\bL\d{10}\b/g, '[인정번호]')
    .replace(/\b01[016789][- .]*\d{3,4}[- .]*\d{4}\b/g, '[전화번호]')
    .replace(/\b0\d{1,2}-\d{3,4}-\d{4}\b/g, '[전화번호]')
    // Account numbers: three or more dash-separated digit groups that are not a date like 2026-01-06 or 26-01-06.
    .replace(/\b\d{2,6}(?:-\d{2,7}){2,4}\b/g, found => /^(\d{4}|\d{2})-(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])$/.test(found) ? found : '[계좌번호]')
    // Password-like anywhere: letters and digits mixed with a trailing symbol, like "abcd1234**" or "xy12ab!".
    .replace(/(?<![\w])(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{4,}[!@#$%^&*]+/g, '[가림]');
  if (loginWords.test(value)) {
    // "비밀번호 : abc123!", "아이디 : 0105…", "비밀번호 86… 입니다": hide the value, keep the sentence.
    value = value.replace(/(비밀번호|비번|아이디|패스워드|password|pw|id)(\s*[:=：]?\s*)(\S+)/gi,
      (all, word, gap, token) => /[0-9A-Za-z!@#$%^&*]/.test(token) && !/^(재설정|초기화|변경|분실|찾기|확인|\[)/.test(token) ? `${word}${gap}[가림]` : all);
    // Stray credential-looking tokens in the same message: letters and digits mixed.
    value = value.replace(/(?<![\w.[])(?=[\w!@#$%^&*]*\d)(?=[\w!@#$%^&*]*[A-Za-z])[A-Za-z0-9!@#$%^&*]{6,}(?![\w.\]])/g, '[가림]');
    // A bare code on its own, like "도어락 비번 변경하였습니다 / 8615 입니다".
    value = value.replace(/(?<![\d:.\-~/])\d{4,8}(?![\d:.\-~/시분])/g, '[가림]');
  }
  return value;
}

const bucket = time => time < '07:00' || time >= '18:30' ? 'after' : time < '12:00' ? 'morning' : 'afternoon';

export function workerDays(messages, { worker, director, callNames }) {
  const seen = new Set(), days = new Map();
  for (const message of messages) {
    const key = `${message.date}|${message.time}|${message.who}|${message.text}`;
    if (seen.has(key)) continue; // the split export files overlap
    seen.add(key);
    const own = message.who === worker;
    const addressed = message.who === director && callNames.some(name => message.text.includes(name));
    if (!own && !addressed) continue;
    const lines = message.text.split('\n').map(line => line.trim()).filter(line => line && !noise.test(line));
    if (!lines.length) continue;
    const text = mask(lines.join('\n'));
    const kind = text.startsWith('파일: ') ? 'file' : own ? 'own' : 'instruction';
    if (!days.has(message.date)) days.set(message.date, { date: message.date, morning: [], afternoon: [], after: [] });
    days.get(message.date)[bucket(message.time)].push({ time: message.time, kind, text });
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

if (import.meta.url === new URL(process.argv[1], 'file:').href || process.argv[1]?.endsWith('preprocess.mjs')) {
  const messages = files.flatMap(file => parseTalk(readFileSync(file, 'utf8')));
  const days = workerDays(messages, { worker, director, callNames });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ worker, source: files.map(file => file.split(/[\\/]/).pop()), days }, null, 1));
  const items = days.reduce((sum, day) => sum + day.morning.length + day.afternoon.length + day.after.length, 0);
  console.log(`${worker}: ${days.length}일, ${items}건 → ${out} (${days[0]?.date} ~ ${days.at(-1)?.date})`);
}
