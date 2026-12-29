import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PDFDocument} from 'pdf-lib';
import {openForm} from '../src/lib/pdf-stamp.ts';

const font=fs.readFileSync('public/fonts/NanumGothic-Regular.ttf');
const blank=async()=>{const d=await PDFDocument.create();d.addPage([595,842]);return d.save();};

test('text2: 띄어쓰기·~ 없는 긴 낱말은 한 줄로 찍고 넘치면 overflow에 남긴다', async () => {
  const f=await openForm(await blank(),font);
  f.text2(f.pages[0],'long','가'.repeat(80),100,100,60);
  assert.deepEqual(f.overflow,['long']);
});

test('text2: 들어가면 overflow가 없다', async () => {
  const f=await openForm(await blank(),font);
  f.text2(f.pages[0],'short','가나',100,100,200);
  assert.deepEqual(f.overflow,[]);
});
