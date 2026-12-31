import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { viewTitles } from '../src/lib/navigation.ts';
import { screenGuides, guideFolded, setGuideFolded } from '../src/lib/screen-guides.ts';

// Where each screen's buttons and tabs are written. A [name] in a guide must be on that screen.
const sources = {
  work: ['src/WorkHub.tsx', 'src/WorkQuickMemos.tsx'],
  memoSort: ['src/MemoSort.tsx'],
  inbox: ['src/Inbox.tsx'],
  recipientServices: ['src/RecipientServiceMonth.tsx', 'src/RecipientRoundingCells.tsx'],
  staffServiceConnections: ['src/StaffServiceConnections.tsx', 'src/RecipientServiceMonth.tsx', 'src/ServiceWorkerMatching.tsx'],
  visits: ['src/WorkVisits.tsx'],
  rfid: ['src/RfidCompareView.tsx', 'src/RfidCheck.tsx', 'src/RfidBulkCheck.tsx'],
  rfidLegacy: ['src/WorkRfid.tsx', 'src/RfidCheck.tsx', 'src/RfidBulkCheck.tsx'],
  // 본인부담금 runs in an iframe built from the reviewed prototype and its runtime.
  copay: ['docs/prototypes/copay-review.html', 'src/copay-runtime.js'],
  recipients: ['src/App.tsx'],
  prospects: ['src/ProspectManagement.tsx'],
  periodicChecks: ['src/RecipientPeriodicChecks.tsx'],
  staffDirectory: ['src/StaffDirectory.tsx'],
  employmentContracts: ['src/App.tsx'],
  records: ['src/StaffRecords.tsx', 'src/StaffAttendanceBoard.tsx'],
  signLedger: ['src/SignLedger.tsx'],
  staffCounseling: ['src/StaffCounseling.tsx', 'src/StaffCounselingPaper.tsx'],
  training: ['src/StaffTraining.tsx'],
  staffYearRoster: ['src/StaffYearRoster.tsx'],
  recipientStatus: ['src/RecipientStatus.tsx', 'src/RecipientYearStatus.tsx', 'src/RecipientMonthStatus.tsx', 'src/RecipientStatusCellEditor.tsx'],
  payroll: ['src/Payroll.tsx', 'src/PayrollHours.tsx', 'src/PayrollLedger.tsx', 'src/PayrollSlips.tsx'],
  quickRegister: ['src/QuickRegister.tsx'],
  evaluation: ['src/EvaluationAnalysis.tsx'],
  operationsDashboard: ['src/OperationsDashboard.tsx'],
  documentRegister: ['src/DocumentRegister.tsx'],
  userManual: ['src/UserManual.tsx'],
  developmentTickets: ['src/DevelopmentTickets.tsx'],
  userChecklist: ['src/UserChecklist.tsx'],
  designGallery: ['src/DesignGallery.tsx'],
  payrollReconcile: ['src/PayrollReconcile.tsx'],
  claimPrep: ['src/ClaimPrep.tsx'],
  careSettings: ['src/CareSettings.tsx'],
  institution: ['src/InstitutionResources.tsx'],
};
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('records guide walks the attendance board', () => {
  assert.deepEqual(screenGuides.records.steps, ['날짜를 누르거나 끌어서 고릅니다.', '근무 형태 버튼을 누릅니다.', '⚠ 날은 오른쪽 근거를 보고 고칩니다.', '미리 만들 때는 [월말까지 가안 채우기]를 누릅니다.']);
});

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

// Labels a person can see on buttons and tabs: the text inside <button>…</button> (plain text and
// string literals in it), checkbox labels, and tab names kept as ['key','이름'] pairs or label:'이름'.
function skipTag(src, start) {
  let depth = 0, quote = '';
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0) return i + 1;
  }
  return src.length;
}
function textsOf(inner) {
  const texts = [];
  for (const [, , body] of inner.matchAll(/(['`])((?:\\.|(?!\1)[^\\])*)\1/g)) texts.push(body);
  texts.push(inner.replace(/(['`"])(?:\\.|(?!\1)[^\\])*\1/g, ' ').replace(/<[^>]*>/g, ' ').replace(/\{[^{}]*\}/g, ' '));
  return texts;
}
function visibleLabels(src) {
  const labels = [];
  for (const [tag, close] of [['<button', '</button>'], ['<label', '</label>']]) {
    for (let at = src.indexOf(tag); at !== -1; at = src.indexOf(tag, at + 1)) {
      const open = skipTag(src, at), end = src.indexOf(close, open);
      if (end === -1) continue;
      if (tag === '<label' && !/type="checkbox"/.test(src.slice(at, end))) continue;
      labels.push(...textsOf(src.slice(open, end)));
    }
  }
  for (const [, label] of src.matchAll(/\[\s*'[\w-]+'\s*,\s*'([^']+)'\s*\]/g)) labels.push(label);
  for (const [, label] of src.matchAll(/label\s*:\s*'([^']+)'/g)) labels.push(label);
  for (const [, label] of src.matchAll(/<PrintBundleButton\s+label="([^"]+)"/g)) labels.push(label);
  return labels;
}
const clean = text => text.replace(/\$\{[^}]*\}/g, ' ').replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s+/g, ' ').trim();
/** [이름] matches a label exactly, or a counted label such as `${n}건 한 번에 저장`. */
function onScreen(label, labels) {
  const counted = raw => {
    if (!raw.includes('${')) return false;
    const text = clean(raw);
    // Only a count and its unit may come before the label ("3건", "라운딩 2명").
    return text.endsWith(' ' + label) && text.slice(0, -label.length).trim().split(' ').length <= 2;
  };
  return labels.some(raw => clean(raw) === label || counted(raw))
    || labels.some(raw => raw.split(/\s{2,}|\n/).map(clean).includes(label));
}

test('every [button] named in a guide is a button or tab label on that screen', () => {
  assert.deepEqual(Object.keys(sources).sort(), Object.keys(viewTitles).sort());
  for (const [view, g] of Object.entries(screenGuides)) {
    const labels = sources[view].flatMap(path => visibleLabels(read(path)));
    for (const s of [...g.steps, g.notHere ?? '']) {
      for (const [, label] of s.matchAll(/\[([^\]]+)\]/g)) assert.ok(onScreen(label, labels), `${view}: [${label}] is not a button or tab label on this screen`);
    }
  }
});

test('label check rejects words that are only headings or messages', () => {
  const src = "<h3>확정하기</h3><button onClick={()=>go(a>b)}><Check/>{x?'검토하고 일지 확정':'이달 확정'}</button><button>↑ 종합현황 엑셀 임포트</button><button>{`${n}건 한 번에 저장`}</button><label><input type=\"checkbox\"/><strong>RFID 확인 완료</strong></label><p>직원 추가로 시작하세요.</p>";
  const labels = visibleLabels(src);
  for (const ok of ['이달 확정', '검토하고 일지 확정', '종합현황 엑셀 임포트', '한 번에 저장', 'RFID 확인 완료']) assert.ok(onScreen(ok, labels), ok);
  for (const bad of ['확정하기', '직원 추가', '저장']) assert.ok(!onScreen(bad, labels), bad);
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
    assert.equal(guideFolded('recipients'), true);
    setGuideFolded('recipients', false);
    assert.equal(store.get('miso.guide.recipients'), 'open');
    assert.equal(guideFolded('recipients'), false);
    assert.equal(guideFolded('staffDirectory'), true);
    setGuideFolded('recipients', true);
    assert.equal(guideFolded('recipients'), true);
    setGuideFolded('training', false);
    assert.equal(guideFolded('training'), false);
  } finally { delete globalThis.localStorage; }
});

test('fold state uses the screen default when storage throws', () => {
  const boom = () => { throw new Error('blocked'); };
  globalThis.localStorage = { getItem: boom, setItem: boom, removeItem: boom };
  try {
    assert.equal(guideFolded('training'), false);
    assert.equal(guideFolded('recipientServices'), true);
    assert.doesNotThrow(() => setGuideFolded('training', true));
    assert.doesNotThrow(() => setGuideFolded('training', false));
  } finally { delete globalThis.localStorage; }
});
