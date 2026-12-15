import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveTerms, buildMonthRows, migrateLegacyRows, previousHours, workerKeyOf } from '../src/lib/payroll.ts';

// 가명 합성 자료만 사용한다.
const term = (id, wageType, wageAmount, extra = {}) => ({ id, wageType, wageAmount, nonTaxableMealAllowance: 0, nonTaxableVehicleAllowance: 0, otherNonTaxablePay: 0, ...extra });
const condition = (termId, recipientId, extra = {}) => ({
  termId, recipientId, serviceType: '방문요양', familyCare: false, matchingStatus: 'active', statusDate: '',
  effectiveStartDate: '2026-01-01', effectiveEndDate: '2026-12-31', workDays: '', workStartTime: '', workEndTime: '', breakMinutes: 0,
  monthlyHourLimit: 0, vehicleSupportPerVisit: 0, changeReason: '', documentStatus: 'confirmed', ...extra
});
const contract = (extra = {}) => ({
  id: 'c1', workerName: '가나다', workerBirthDate: '1970-01-01', residentRegistrationNumber: '', primaryBank: '', bankAccountNumber: '',
  workerAddress: '', jobTitle: '요양보호사', employmentType: '', workplaceType: 'recipient_home', workplace: '', recipientAssignments: [],
  contractStartDate: '2026-01-01', contractEndDate: '2026-12-31', workDays: '', workStartTime: '', workEndTime: '', breakMinutes: 0,
  wageType: '시급', wageAmount: 13000, nonTaxableVehicleAllowance: 0, nonTaxableMealAllowance: 0, taxableExtraPay: 0,
  paymentDate: '', insuranceStatus: '', insuranceSnapshots: [], enabled: true, createdAt: '', updatedAt: '',
  contractTerms: [term('t1', '시급', 13000, { otherNonTaxablePay: 5000 }), term('t2', '시급', 13500)],
  workConditions: { monthlyTravelAllowance: 30000, history: [], conditions: [
    condition('t1', 'r1', { vehicleSupportPerVisit: 2000 }), condition('t2', 'r2')] },
  ...extra
});
const recipients = [{ id: 'r1', name: '마바사', serviceType: '방문요양' }, { id: 'r2', name: '아자차', serviceType: '방문요양' }];
const row = (recipientId, care = '방문', fixed = false) => ({ contractId: 'c1', recipientId, care, fixed });

test('resolveTerms picks the condition for recipient, care and period', () => {
  const c = contract();
  assert.deepEqual(resolveTerms(row('r1'), c, '2026-11'),
    { wage: 13000, taxableExtra: 0, meal: 0, otherNonTaxable: 5000, travel: 30000, vehiclePerVisit: 2000, vehicleMonthly: 0 });
  assert.equal(resolveTerms(row('r2'), c, '2026-11').wage, 13500);
  assert.equal(resolveTerms(row('r1', '가족'), c, '2026-11'), null);
  const ended = contract({ contractEndDate: '', workConditions: { ...c.workConditions, conditions: [condition('t1', 'r1', { effectiveEndDate: '2026-06-30' })] } });
  assert.equal(resolveTerms(row('r1'), ended, '2026-11'), null);
  assert.equal(resolveTerms(row('r1'), ended, '2026-06').wage, 13000);
  const overlap = contract({ workConditions: { ...c.workConditions, conditions: [condition('t1', 'r1'), condition('t2', 'r1')] } });
  assert.equal(resolveTerms(row('r1'), overlap, '2026-11'), null);
  assert.equal(resolveTerms(row('r1'), undefined, '2026-11'), null);
  const family = contract({ workConditions: { ...c.workConditions, conditions: [condition('t2', 'r1', { familyCare: true, serviceType: '' })] } });
  assert.equal(resolveTerms(row('r1', '가족'), family, '2026-11').wage, 13500);
  assert.equal(resolveTerms(row('r1', '방문'), family, '2026-11'), null);
  const old = contract({ contractTerms: [], workConditions: undefined, wageAmount: 12500, nonTaxableMealAllowance: 100000, nonTaxableVehicleAllowance: 70000, taxableExtraPay: 40000 });
  assert.deepEqual(resolveTerms(row('r1'), old, '2026-11'),
    { wage: 12500, taxableExtra: 0, meal: 100000, otherNonTaxable: 40000, travel: 0, vehiclePerVisit: 0, vehicleMonthly: 70000 });
});

test('monthly contract terms take non-taxable extras, vehicle allowance and travel, never a taxable extra', () => {
  // 계약의 taxableExtraPay는 첫 근로조건 항목의 기타 월 수당(비과세)을 그대로 비춘 값이라 과세 추가수당으로 쓰지 않는다.
  const monthly = contract({ id: 'c2', wageType: '월급', wageAmount: 2156880, taxableExtraPay: 100000, nonTaxableVehicleAllowance: 200000,
    contractTerms: [term('m1', '월급', 2156880, { nonTaxableMealAllowance: 200000, nonTaxableVehicleAllowance: 200000, otherNonTaxablePay: 100000 })],
    workConditions: { monthlyTravelAllowance: 50000, history: [], conditions: [] } });
  assert.deepEqual(resolveTerms({ contractId: 'c2', recipientId: '', care: '상근직', fixed: true }, monthly, '2026-11'),
    { wage: 2156880, taxableExtra: 0, meal: 200000, otherNonTaxable: 100000, travel: 50000, vehiclePerVisit: 0, vehicleMonthly: 200000 });
});

test('buildMonthRows keeps typed hours and refreshes terms', () => {
  const roster = [
    { id: 'r1', name: '마바사', checked: true, workers: [{ workerId: 'c1', serviceType: '방문요양' }] },
    { id: 'r2', name: '아자차', checked: true, workers: [{ workerId: 'c1', serviceType: '방문요양' }] },
    { id: 'r3', name: '빠짐', checked: false, workers: [{ workerId: 'c1', serviceType: '방문요양' }] }];
  const monthly = contract({ id: 'c2', workerName: '하하하', workerBirthDate: '19800202', wageType: '월급', wageAmount: 2156880,
    contractTerms: [term('m1', '월급', 2156880)], workConditions: { monthlyTravelAllowance: 0, history: [], conditions: [] } });
  const draft = contract({ id: 'c3', isDraft: true, workerName: '초안', wageType: '월급', contractTerms: [term('m2', '월급', 1)] });
  const first = buildMonthRows('2026-11', roster, [contract(), monthly, draft], recipients, []);
  assert.equal(first.length, 3);
  const [a, b, m] = first;
  assert.deepEqual([a.workerName, a.birth, a.recipientId, a.recipientName, a.care, a.contractId, a.fixed, a.hours, a.holidayHours, a.laborDayHours],
    ['가나다', '1970-01-01', 'r1', '마바사', '방문', 'c1', false, null, 0, 0]);
  assert.equal(a.workerKey, workerKeyOf('가나다', '1970-01-01'));
  assert.equal(a.terms.wage, 13000);
  assert.equal(b.terms.wage, 13500);
  assert.deepEqual([m.workerName, m.birth, m.care, m.fixed, m.recipientId, m.contractId, m.terms.wage], ['하하하', '1980-02-02', '상근직', true, '', 'c2', 2156880]);
  assert.ok(first.every(item => typeof item.id === 'string' && item.id));

  const typed = first.map(item => item.id === a.id ? { ...item, hours: 54, visits: 12 } : item);
  const raised = contract({ contractTerms: [term('t1', '시급', 14000), term('t2', '시급', 13500)] });
  const next = buildMonthRows('2026-11', roster, [raised, monthly], recipients, typed);
  assert.equal(next.length, 3);
  const kept = next.find(item => item.id === a.id);
  assert.equal(kept.hours, 54);
  assert.equal(kept.visits, 12);
  assert.equal(kept.terms.wage, 14000);
});

test('legacy minutes become half-hour steps', () => {
  const legacy = { workRows: [
    { id: 'x', date: '', worker: '가나다', birth: '19700101', recipient: '마바사', care: '방문요양', minutes: 3270, holiday: 100, fixed: false,
      recipientId: 'r1', contractId: 'c1', source: '급여마법사!5', inputs: { expected: 20, visits: 18, laborDay: null, vehicle: 4, extra: null, fullAttendance: false, longevity: 0.5, intensive: null, copay: null } },
    { id: 'y', date: '', worker: '가나다', birth: '1970-01-01', recipient: '아자차', care: '방문요양', minutes: null, holiday: null, fixed: false,
      recipientId: 'r2', contractId: 'c1', source: '' }] };
  const rows = migrateLegacyRows(legacy, '2026-11', [contract()], recipients);
  assert.equal(rows.length, 2);
  const [a, b] = rows;
  assert.deepEqual([a.hours, a.holidayHours, a.laborDayHours, a.expectedVisits, a.visits, a.fullAttendance, a.vehicleTrips, a.longevityRatio, a.educationPay],
    [54.5, 1.5, 0, 20, 18, false, 4, 0.5, 0]);
  assert.deepEqual([a.workerName, a.birth, a.recipientName, a.care, a.terms.wage], ['가나다', '1970-01-01', '마바사', '방문', 13000]);
  assert.deepEqual([b.hours, b.holidayHours, b.vehicleTrips, b.fullAttendance], [null, 0, 0, null]);
  assert.deepEqual(migrateLegacyRows(null, '2026-11', [], recipients), []);
  assert.deepEqual(migrateLegacyRows({ entries: [] }, '2026-11', [], recipients), []);
  const prev = previousHours(rows);
  assert.equal(prev.get(`${a.workerKey}|r1|방문`), 54.5);
  assert.equal(prev.get(`${a.workerKey}|r2|방문`), null);
});

test('legacy hours include holiday hours: excel rows already do, manual rows add them', () => {
  const one = (extra) => migrateLegacyRows({ workRows: [{ id: 'm', date: '', worker: '가나다', birth: '1970-01-01', recipient: '마바사', care: '방문요양',
    fixed: false, recipientId: 'r1', contractId: 'c1', source: '', ...extra }] }, '2026-11', [contract()], recipients)[0];
  const excel = one({ minutes: 3270, holiday: 100, source: '급여마법사!7' });
  assert.deepEqual([excel.hours, excel.holidayHours], [54.5, 1.5]);
  const manual = one({ minutes: 3000, holiday: 600 });
  assert.deepEqual([manual.hours, manual.holidayHours], [60, 10]);
  const holidayOnly = one({ minutes: null, holiday: 240 });
  assert.deepEqual([holidayOnly.hours, holidayOnly.holidayHours], [4, 4]);
  const empty = one({ minutes: null, holiday: null });
  assert.deepEqual([empty.hours, empty.holidayHours], [null, 0]);
});

test('legacy manual day rows with holiday are summed per row before merging', () => {
  const day = (date, minutes, holiday) => ({ id: date, date, worker: '가나다', birth: '1970-01-01', recipient: '마바사', care: '방문요양', minutes, holiday,
    fixed: false, recipientId: 'r1', contractId: 'c1', source: '' });
  const rows = migrateLegacyRows({ workRows: [day('2026-11-02', 180, 60), day('2026-11-03', null, 120), day('2026-11-04', 240, null)] }, '2026-11', [contract()], recipients);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].hours, rows[0].holidayHours], [10, 3]);
});

test('legacy rows for the same worker, recipient and care are summed into one row', () => {
  const day = (date, minutes) => ({ id: date, date, worker: '가나다', birth: '1970-01-01', recipient: '마바사', care: '방문요양', minutes, holiday: null,
    fixed: false, recipientId: 'r1', contractId: 'c1', source: '' });
  const rows = migrateLegacyRows({ workRows: [day('2026-11-02', 100), day('2026-11-03', 110)] }, '2026-11', [contract()], recipients);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].hours, 3.5);
});

test('worker key matches the old review key', () => {
  assert.equal(workerKeyOf(' 홍 길동', '19700101'), JSON.stringify(['홍길동', '1970-01-01']));
});

test('headerIssues leaves out the empty tax table issue only while the table is empty', async () => {
  const { headerIssues } = await import('../src/lib/payroll.ts');
  const lines = [{ workerKey: 'a', issues: ['간이세액표 범위 밖'] }, { workerKey: 'b', issues: ['간이세액표 범위 밖', '계약 확인 필요'] }, { workerKey: 'c', issues: [] }];
  assert.deepEqual(headerIssues(lines, true).map(line => [line.workerKey, line.issues]), [['b', ['계약 확인 필요']]]);
  assert.deepEqual(headerIssues(lines, false).map(line => line.workerKey), ['a', 'b']);
});

test('ledger export has center columns and values only', async () => {
  const { exportLedgerWorkbook, ledgerFileName } = await import('../src/lib/payroll-export.ts');
  const { workerLedger, ledgerColumns, defaultPayrollSettings, defaultWorkerProfile } = await import('../shared/payroll-rules.mjs');
  const { default: { Workbook } } = await import('exceljs');
  const settings = { ...defaultPayrollSettings(2026), taxTable: [{ from: 770, to: 5000, amounts: [12340, 5670] }] };
  const terms = { wage: 13000, taxableExtra: 0, meal: 0, otherNonTaxable: 0, travel: 0, vehiclePerVisit: 0, vehicleMonthly: 0 };
  const hourRow = (workerName, recipientId, hours) => ({ id: workerName + recipientId, workerKey: workerKeyOf(workerName, '1970-01-01'), workerName, birth: '1970-01-01',
    contractId: 'c', recipientId, recipientName: '수급 ' + recipientId, care: '방문', fixed: false, hours, holidayHours: 0, laborDayHours: 0, visits: null,
    expectedVisits: null, fullAttendance: null, vehicleTrips: 0, longevityRatio: 0, educationPay: 0, terms });
  const profile = { ...defaultWorkerProfile(), insured: { pension: true, health: true, employment: true } };
  const lines = [
    workerLedger([hourRow('가나다', 'r1', 54), hourRow('가나다', 'r2', 30)], profile, settings, {}, {}),
    workerLedger([hourRow('라마바', 'r3', 80)], profile, settings, {}, { 'deductions.pension': 121790 })
  ];
  const blob = await exportLedgerWorkbook('2026-11', lines, { [lines[0].workerKey]: '13,000' });
  assert.equal(ledgerFileName('2026-11'), '급여대장-2026-11.xlsx');
  const book = new Workbook();
  await book.xlsx.load(await blob.arrayBuffer());
  const sheet = book.getWorksheet('급여대장');
  assert.ok(sheet, '시트 이름은 급여대장');
  assert.deepEqual(ledgerColumns.map((_, index) => sheet.getRow(1).getCell(index + 1).value), ledgerColumns.map(column => column.label));
  let formulas = 0;
  sheet.eachRow(row => row.eachCell(cell => { if (cell.type === 6 /* Formula */ || cell.formula) formulas += 1; }));
  assert.equal(formulas, 0, '수식 칸 없음');
  assert.equal(sheet.rowCount, lines.length + 2, '머리글 + 사람당 한 줄 + 합계');
  const col = key => ledgerColumns.findIndex(column => column.key === key) + 1;
  assert.equal(sheet.getRow(2).getCell(col('no')).value, 1);
  assert.equal(sheet.getRow(2).getCell(col('workerName')).value, '가나다');
  assert.equal(sheet.getRow(2).getCell(col('wage')).value, '13,000');
  assert.equal(sheet.getRow(2).getCell(col('recipients')).value, '수급 r1, 수급 r2');
  assert.equal(sheet.getRow(3).getCell(col('deductions.pension')).value, 121790);
  const total = sheet.getRow(lines.length + 2);
  assert.equal(total.getCell(col('workerName')).value, '합계');
  assert.equal(total.getCell(col('net')).value, lines[0].net + lines[1].net);
  assert.equal(total.getCell(col('gross')).value, lines[0].gross + lines[1].gross);
});

// ---- 명세서 ----
const slipLine = (extra = {}) => ({
  workerKey: 'k', workerName: '가명보호', birth: '1970-01-01', position: '', care: '방문', recipients: ['가명수급 가', '가명수급 나'], hours: 54.5,
  items: { base: 557280, weeklyHoliday: 100000, weeklyHolidayHours: 8, holiday: 20640, annualLeave: 34500, longevity: 0, severe: 0, education: 0,
    vehicle: 20000, meal: 0, otherNonTaxable: 5000, laborDay: 0 },
  gross: 737420, nonTaxable: 25000, taxable: 712420,
  deductions: { incomeTax: 1270, localTax: 120, pension: 33840, health: 25610, care: 3360, employment: 6410 },
  deductionTotal: 70610, copay: 158650, net: 508160, severance: 0, employer: { employment: 0, accident: 0 }, overridden: [], computed: {}, issues: [],
  ...extra
});

test('slip lists pay items in center order and hides zero labor-day', async () => {
  const { slipData } = await import('../src/lib/payroll-slip.ts');
  const order = ['기본급', '주휴수당', '휴일수당', '연차수당', '장기근속장려금', '중증수급자 가산', '보수교육환급', '차량수당', '식대', '기타수당'];
  const slip = slipData('2026-11', slipLine(), '2026-12-25', '가명재가센터', '안내');
  assert.deepEqual(slip.pay.map(([label]) => label), order);
  assert.equal(slip.title, '2026년 11월 급여명세서');
  assert.deepEqual(slip.worker, { name: '가명보호', position: '', recipients: ['가명수급 가', '가명수급 나'], hours: 54.5 });
  assert.equal(slip.payTotal, 737420);
  assert.deepEqual(slip.pay[0], ['기본급', 557280]);
  const withLaborDay = slipData('2026-05', slipLine({ items: { ...slipLine().items, laborDay: 20640 } }), '2026-06-25', '가명재가센터', '');
  assert.deepEqual(withLaborDay.pay.map(([label]) => label), [...order.slice(0, 3), '근로자의 날 수당', ...order.slice(3)]);
  assert.deepEqual(withLaborDay.pay[3], ['근로자의 날 수당', 20640]);
});

test('slip deduction total includes copay', async () => {
  const { slipData } = await import('../src/lib/payroll-slip.ts');
  const line = slipLine();
  const slip = slipData('2026-11', line, '2026-12-25', '가명재가센터', '안내');
  assert.deepEqual(slip.deduct.map(([label]) => label), ['소득세', '주민세', '국민연금', '건강보험', '장기요양', '고용보험', '본인부담금']);
  assert.deepEqual(slip.deduct.at(-1), ['본인부담금', 158650]);
  assert.equal(slip.deductTotal, line.deductionTotal + line.copay);
  assert.equal(slip.net, line.net);
  assert.equal(slip.payDate, '2026-12-25');
  assert.equal(slip.institution, '가명재가센터');
  assert.equal(slip.notes, '안내');
});

test('slip file name', async () => {
  const { slipFileName } = await import('../src/lib/payroll-slip.ts');
  assert.equal(slipFileName('2026-11', '가명'), '2026-11_가명_급여명세서.png');
});

test('slip wraps long recipient lists without dropping any name', async () => {
  const { slipData, recipientsText, wrapText } = await import('../src/lib/payroll-slip.ts');
  const names = ['가명수급 가', '가명수급 나', '가명수급 다', '가명수급 라', '가명수급 마', '가명수급 바'];
  const slip = slipData('2026-11', slipLine({ recipients: names }), '2026-12-25', '가명재가센터', '');
  assert.deepEqual(slip.worker.recipients, names);
  const measure = text => [...text].length * 26; // 가짜 폭: 글자당 26
  const width = 262;
  const lines = wrapText(measure, recipientsText(slip.worker.recipients), width);
  assert.ok(lines.length > 1, '한 줄에 들어가지 않으면 여러 줄');
  for (const line of lines) assert.ok(measure(line) <= width, `폭 안: ${line}`);
  const shown = lines.join('\n');
  for (const name of names) assert.ok(shown.includes(name.replace(' ', ' ')), `이름이 한 줄 안에 온전히: ${name}`);
  assert.equal(lines.join('').replace(/[\s,]/g, ''), names.join('').replace(/\s/g, ''), '잘린 글자 없음');
  // 공백 없는 긴 글도 글자 단위로 나눠 모두 남긴다.
  const long = '가'.repeat(30);
  assert.equal(wrapText(measure, long, width).join(''), long);
  assert.equal(recipientsText([]), '-');
});

test('slip pay date rolls December into January of the next year', async () => {
  const { slipPayDate, slipDateText } = await import('../src/lib/payroll-slip.ts');
  assert.equal(slipPayDate('2026-11'), '2026-12-25');
  assert.equal(slipPayDate('2026-12'), '2027-01-25');
  assert.equal(slipDateText(slipPayDate('2026-12')), '2027년 1월 25일');
});

// ---- 생년월일 맞춤(계약·급여 정보·지난 급여 가져오기가 같은 키) ----
test('payrollBirth agrees with the import birth rule for YYMMDD and YYMMDD-N', async () => {
  const { payrollBirth } = await import('../src/lib/payroll-work.ts');
  const { normalizeBirth } = await import('../shared/payroll-rules.mjs');
  const cases = [['1970-01-01', '1970-01-01'], ['19700101', '1970-01-01'], ['1970.01.01', '1970-01-01'], ['700101', '1970-01-01'],
    ['700101-2******', '1970-01-01'], ['700101-1234567', '1970-01-01'], ['050505-3******', '2005-05-05'], ['050505-4', '2005-05-05'],
    ['950505-1', '1995-05-05'], ['200101', '2020-01-01'], ['990101', '1999-01-01']];
  for (const [input, expected] of cases) {
    assert.equal(payrollBirth(input), expected, input);
    assert.equal(normalizeBirth(input), expected, `import rule: ${input}`);
  }
  assert.equal(payrollBirth(' 알 수 없음 '), '알 수 없음', '읽지 못하면 적힌 그대로');
  assert.equal(workerKeyOf('가명 보호', '700101-2******'), workerKeyOf('가명보호', '1970-01-01'));
  const { payrollWorkerKey } = await import('../server/payroll-history-import.mjs');
  assert.equal(payrollWorkerKey('가명 보호', normalizeBirth('700101')), workerKeyOf('가명보호', '700101'));
});

test('ledger wage column falls back to the imported line wage', async () => {
  const { wageText, exportLedgerWorkbook } = await import('../src/lib/payroll-export.ts');
  const { ledgerColumns } = await import('../shared/payroll-rules.mjs');
  const { default: { Workbook } } = await import('exceljs');
  const imported = slipLine({ workerKey: 'imp', wage: 13500 });
  assert.equal(wageText(imported, {}), '13,500');
  assert.equal(wageText(imported, { imp: '14,000' }), '14,000');
  assert.equal(wageText(slipLine(), {}), '');
  const book = new Workbook();
  await book.xlsx.load(await (await exportLedgerWorkbook('2026-10', [imported], {})).arrayBuffer());
  const col = ledgerColumns.findIndex(c => c.key === 'wage') + 1;
  assert.equal(book.getWorksheet('급여대장').getRow(2).getCell(col).value, '13,500');
});
