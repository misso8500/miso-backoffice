import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { viewTitles } from '../src/lib/navigation.ts';
import { screenGuides, guideFolded, setGuideFolded } from '../src/lib/screen-guides.ts';

// Where each screen's buttons and tabs are written. A [name] in a guide must be on that screen.
const sources = {
  work: ['src/WorkHub.tsx', 'src/WorkQuickMemos.tsx'],
  recipientServices: ['src/RecipientServiceMonth.tsx', 'src/RecipientRoundingCells.tsx'],
  staffServiceConnections: ['src/StaffServiceConnections.tsx', 'src/RecipientServiceMonth.tsx', 'src/ServiceWorkerMatching.tsx'],
  visits: ['src/WorkVisits.tsx'],
  rfid: ['src/WorkRfid.tsx'],
  // 본인부담금 runs in an iframe built from the reviewed prototype and its runtime.
  copay: ['docs/prototypes/copay-review.html', 'src/copay-runtime.js'],
  recipients: ['src/App.tsx'],
  prospects: ['src/ProspectManagement.tsx'],
  periodicChecks: ['src/RecipientPeriodicChecks.tsx'],
  staffDirectory: ['src/StaffDirectory.tsx'],
  employmentContracts: ['src/App.tsx'],
  records: ['src/StaffRecords.tsx', 'src/StaffAttendanceTable.tsx'],
  staffCounseling: ['src/StaffCounseling.tsx', 'src/StaffCounselingPaper.tsx'],
  training: ['src/StaffTraining.tsx'],
  payroll: ['src/Payroll.tsx', 'src/PayrollWork.tsx', 'src/PayrollReview.tsx'],
  institution: ['src/InstitutionResources.tsx'],
};
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('every screen has 2 to 4 short steps', () => {
  assert.deepEqual(Object.keys(screenGuides).sort(), Object.keys(viewTitles).sort());
  for (const [view, g] of Object.entries(screenGuides)) {
    assert.ok(g.steps.length >= 2 && g.steps.length <= 4, view);
    for (const s of [...g.steps, ...(g.notHere ? [g.notHere] : [])]) {
      assert.ok(s.length <= 60, `${view}: ${s}`);
      // On-screen labels in [ ] are copied as they are; the rest is plain Korean.
      assert.ok(!/[A-Za-z]/.test(s.replace(/\[[^\]]*\]/g, '').replaceAll('RFID', '')), `${view}: no English words: ${s}`);
      assert.ok(/다\.$/.test(s), `${view}: one polite sentence ending in 다.: ${s}`);
    }
  }
});

test('every [button] named in a guide exists in that screen\'s source', () => {
  assert.deepEqual(Object.keys(sources).sort(), Object.keys(viewTitles).sort());
  for (const [view, g] of Object.entries(screenGuides)) {
    const text = sources[view].map(read).join('\n');
    for (const s of [...g.steps, g.notHere ?? '']) {
      for (const [, label] of s.matchAll(/\[([^\]]+)\]/g)) assert.ok(text.includes(label), `${view}: [${label}] is not on this screen`);
    }
  }
});

test('the 법정의무교육 guide names its real buttons', () => {
  const steps = screenGuides.training.steps.join(' ');
  for (const label of ['[수료 처리]', '[한 번에 저장]', '[수료 현황 인쇄]']) assert.ok(steps.includes(label), label);
});

test('fold state is remembered per screen', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  try {
    assert.equal(guideFolded('training'), false);
    setGuideFolded('training', true);
    assert.equal(store.get('miso.guide.training'), 'folded');
    assert.equal(guideFolded('training'), true);
    assert.equal(guideFolded('periodicChecks'), false);
    setGuideFolded('training', false);
    assert.equal(guideFolded('training'), false);
  } finally { delete globalThis.localStorage; }
});

test('fold state falls back to open when storage throws', () => {
  const boom = () => { throw new Error('blocked'); };
  globalThis.localStorage = { getItem: boom, setItem: boom, removeItem: boom };
  try {
    assert.equal(guideFolded('training'), false);
    assert.doesNotThrow(() => setGuideFolded('training', true));
    assert.doesNotThrow(() => setGuideFolded('training', false));
  } finally { delete globalThis.localStorage; }
});
