import { hasPlanWorker, managerOnlyPlan, normalizeName, normalizeNumber } from './service-calendar.mjs';
import { checkRfid } from './rfid-review.mjs';
export const pendingFlags = ['예정', '진행 중', '자료 범위 미확인', '전송자료 없음'];
// Schedule-change verdicts that are not errors.
// '중복 전송'은 같은 요원이 같은 방문을 한 번 더 찍은 것이라 안내만 한다.
export const okFlags = ['정상', '취소됨', '요원 다름', '중복 전송'];
// 2026-12 청구분부터 쓰는 판정(종료미전송 구분·210분·1일 2회·실시간에만 있는 전송·중복 전송·계획보다 30분 이상 긴 서비스).
export const CLAIM_FLAGS = { endMissing: '종료미전송', endBlank: '종료 입력 필요', long: '210분 이상', twice: '1일 2회', outside: '계획 외 전송', dup: '중복 전송', over: '서비스 시간 초과' };
// 계획 60분에 89분까지는 같은 구간이고, 90분부터 서비스 시간 초과다.
const OVER_MINUTES = 30;
export const claimRulesFor = (month) => String(month ?? '') >= '2026-12';
// '수정 전송'은 롱텀에서 이미 고친 건이라 그것만으로는 열린 건이 아니다.
export const correctedFlag = '수정 전송';
export const needsReview = (item) => item.flags.some(flag => !okFlags.includes(flag) && flag !== correctedFlag && !pendingFlags.includes(flag));
const workerName = (w) => typeof w === 'string' ? w : w?.name ?? '';
const seconds = (stamp) => Date.parse(stamp.replace(' ', 'T') + 'Z') / 1000;
const start = (plan) => seconds(plan.date + ' ' + plan.start + ':00');
const end = (plan) => seconds(plan.date + ' ' + plan.end + ':00');
const distance = (plan, actual) => Math.abs(start(plan) - seconds(actual.start)) +
    (actual.end ? Math.abs(end(plan) - seconds(actual.end)) : 0);
function nearest(items, score) {
    let best, lowest = Infinity;
    for (const item of items) {
        const n = score(item);
        if (n < lowest) {
            lowest = n;
            best = item;
        }
        else if (n === lowest)
            best = undefined;
    }
    return best;
}
// Only pair mutually unique closest times. Ties and competing rows stay visible.
function pairDay(plans, actuals) {
    const matches = new Map();
    const consumed = new Set();
    const preferred = new Map(actuals.map(a => [a, nearest(plans, p => distance(p, a))]));
    for (const plan of plans) {
        const actual = nearest(actuals, a => distance(plan, a));
        if (actual && preferred.get(actual) === plan) {
            matches.set(plan, actual);
            consumed.add(actual);
        }
    }
    return { matches, extra: actuals.filter(a => !consumed.has(a)) };
}
const addFlag = (item, flag) => {
    if (item.flags.includes(flag))
        return;
    item.flags = item.flags.length === 1 && item.flags[0] === '정상' ? [flag] : [...item.flags, flag];
};
// 중복 전송은 짝지은 방문과 시간이 겹치거나 시작·종료가 그 방문의 시작·종료와 30분 안인 전송만이다.
function near(matched, actual) {
    const a = [seconds(matched.start), matched.end ? seconds(matched.end) : null];
    const b = [seconds(actual.start), actual.end ? seconds(actual.end) : null];
    if (a[1] !== null && b[1] !== null && b[0] < a[1] && a[0] < b[1])
        return true;
    return a.some(x => x !== null && b.some(y => y !== null && Math.abs(x - y) <= 1800));
}
export function isShort({plan,actual}) {
    if (!plan || !actual?.end) return false;
    return totalMinutes(actual) < (end(plan) - start(plan)) / 60;
}
const totalMinutes = (actual) => actual.minutes ?? (actual.end ? (seconds(actual.end) - seconds(actual.start)) / 60 : null);
// 기준 시각을 정하지 않은 달(2026-12~)은 올린 전송자료의 마지막 전송 시각까지를 판정 범위로 본다.
// 기준 시각이 없으면 짝 없는 계획이 모두 '자료 범위 미확인'으로 남아 미전송을 못 잡았다(2026-12-31 QA).
export const latestTransferTime = (rows) => rows.reduce((max, r) => { for (const t of [r.start, r.end]) if (t && t > max) max = t; return max; }, '').replace(' ', 'T').slice(0, 16);
export function compareCalendar(people, rows, now, through, options = {}) {
    const claimRules = !!options.claimRules;
    if (claimRules && !through && rows.length) through = latestTransferTime(rows);
    const result = [];
    const directory = new Map();
    const days = new Map();
    function group(person, number, date) {
        const key = number + '/' + date;
        if (!days.has(key))
            days.set(key, { person, number, date, plans: [], active: [], outside: [], unused: false });
        return days.get(key);
    }
    for (const person of people) {
        const number = normalizeNumber(person.careNumber ?? '');
        if (number)
            directory.set(number, directory.has(number) ? null : person);
    }
    for (const person of people) {
        const number = normalizeNumber(person.careNumber ?? '');
        for (const plan of person.schedule ?? []) {
            if (managerOnlyPlan(plan.worker))
                continue;
            if (directory.get(number) !== person)
                result.push({ number, name: person.name, date: plan.date, plan, flags: ['수급자 확인'] });
            else
                group(person, number, plan.date).plans.push(plan);
        }
    }
    for (const actual of rows) {
        const { number, name } = actual, date = actual.start.slice(0, 10);
        const person = directory.get(number);
        const verified = person && normalizeName(person.name) === normalizeName(name);
        // 실시간전송내용에만 있는 행은 계획과 짝짓지 않는다(미사용 행 포함).
        if (claimRules && actual.outside) {
            if (verified && person.schedule?.length)
                group(person, number, date).outside.push(actual);
            else
                result.push({ number, name, date, actual, flags: verified ? [CLAIM_FLAGS.outside] : ['수급자 확인', CLAIM_FLAGS.outside] });
            continue;
        }
        if (!actual.active) {
            if (verified)
                group(person, number, date).unused = true;
            continue;
        }
        if (!verified || !person.schedule?.length) {
            const flags = [verified ? '달력 미등록' : '수급자 확인'];
            if (!actual.end)
                flags.push('종료미전송');
            result.push({ number, name, date, actual, flags });
        }
        else
            group(person, number, date).active.push(actual);
    }
    for (let { person, number, date, plans, active, outside, unused } of days.values()) {
        const base = { name: person.name, number, date };
        const cancelled = plans.filter(p => p.cancelled);
        plans = plans.filter(p => !p.cancelled);
        for (const plan of cancelled)
            result.push({ ...base, plan, flags: ['취소됨'] });
        const { matches, extra } = pairDay(plans, active);
        // 실시간전송내용에만 있는 사용 전송: 전송이 없는 계획과 같은 요양보호사이고 시작이 1시간 안이면 같은 방문으로 짝짓는다.
        // 요양요원전송내역을 받은 뒤 달력에 일정을 넣은 경우(그 파일엔 계획이 없어 빠짐) 달력을 고쳐도 짝이 안 맞던 문제(2026-12-31).
        if (claimRules)
            for (const plan of plans) {
                if (plan.cancelled || matches.has(plan))
                    continue;
                const i = outside.findIndex(a => a.active && a.end && hasPlanWorker(workerName(plan.worker), a.worker) && Math.abs(seconds(a.start) - start(plan)) <= 3600);
                if (i >= 0)
                    matches.set(plan, outside.splice(i, 1)[0]);
            }
        const ambiguous = extra.length > 0 && matches.size < plans.length;
        // 계획보다 전송이 많은 날, 짝지은 전송과 같은 요원·급여의 남는 전송은 중복 전송이다.
        const paired = [...matches.values()];
        const surplus = active.length + outside.filter(a => a.active).length > plans.length;
        const duplicate = (actual) => claimRules && actual.active && surplus &&
            paired.some(m => m.service === actual.service && hasPlanWorker(m.worker, actual.worker) && near(m, actual));
        const missingItems = [], pairedItems = [];
        for (const plan of plans) {
            const actual = matches.get(plan);
            const from = start(plan), to = end(plan);
            if (!actual) {
                const status = ambiguous ? '연결 확인' : from > seconds(now) ? '예정' : to > seconds(now) ? '진행 중' :
                    !rows.length ? '전송자료 없음' : !through || to > seconds(through) ? '자료 범위 미확인' : '전송기록 없음';
                const item = { ...base, plan, flags: status === '전송기록 없음' && unused ? [status, '미사용 기록 있음'] : [status] };
                result.push(item);
                missingItems.push(item);
                continue;
            }
            const a = seconds(actual.start), b = actual.end ? seconds(actual.end) : null;
            const status = checkRfid({ from, to, start: a, end: b, kind: actual.correctedAt || (claimRules && b !== null && actual.kind === CLAIM_FLAGS.endMissing) ? '' : actual.kind, worker: actual.worker, line: 0 });
            const flags = actual.correctedAt && b !== null ? [correctedFlag] : [];
            // 2026-12~: 시작·종료가 어긋나도 서비스 시간이 계획 이상이면 정상(30분 이상 길면 '서비스 시간 초과'가 따로 붙는다).
            // 계획보다 짧을 때만 시간 차이(화면에서는 미만전송)로 둔다(2026-12-31 사용자). 시작은 1시간 안에서만 봐준다.
            // 시작이 1시간 넘게 어긋나면 다른 시간대 방문이라 일정 변경 확인이 필요하다(그대로 시간 차이).
            const short = claimRules && isShort({plan,actual});
            const servedEnough = claimRules && b !== null && Math.abs(a - from) <= 3600 && !short;
            // 자동전송도 시작·종료 허용 범위와 별개로 계획 총시간을 확인한다.
            if (short && status === '정상') flags.push('시간 차이');
            if (status !== '정상' && !((status === '계획 불일치' || status === '초과전송') && servedEnough))
                flags.push(status === '계획 불일치' || status === '초과전송' ? '시간 차이' : status);
            if (b === null && Math.abs(a - from) > 1800)
                flags.push('시간 차이');
            const original = plan.original;
            if (original && (original.start !== plan.start || original.end !== plan.end) && flags.includes('시간 차이') &&
                Math.abs(a - start(original)) < Math.abs(a - from))
                flags.push('일정 수정');
            if (!hasPlanWorker(workerName(plan.worker), actual.worker))
                flags.push(original && hasPlanWorker(workerName(original.worker), actual.worker) ? '요원 다름' : '제공자 변경');
            if (!actual.minutes)
                flags.push('총시간 확인');
            const item = { ...base, plan, actual, flags: flags.length ? flags : ['정상'], startDelta: a - from, endDelta: b === null ? undefined : b - to };
            // 롱텀이 종료미전송으로 둔 건은 수정 전송이 있어도 종료미전송이다.
            if (claimRules && actual.kind === '종료미전송') {
                addFlag(item, CLAIM_FLAGS.endMissing);
                if (!actual.end)
                    addFlag(item, CLAIM_FLAGS.endBlank);
            }
            result.push(item);
            pairedItems.push(item);
        }
        for (const actual of outside) {
            // 종료 없이 한 번만 찍힌 태그(시작전송)는 따로 세우지 않고 가까운 계획에 붙인다(2026-12-31 QA).
            // · 전송이 없는 계획 근처(시작 30분 전 ~ 종료 1시간 뒤)면 그 계획의 시작미전송 단서로(그 시각이 종료 태그).
            // · 이미 짝지은 전송의 끝 근처(±30분)면 종료를 찍으려던 태그로 보고 흡수한다.
            if (claimRules && !actual.end && !actual.active) {
                const at = seconds(actual.start);
                const lone = missingItems.find(m => !m.tagOnly && at >= start(m.plan) - 1800 && at <= end(m.plan) + 3600);
                if (lone) { lone.tagOnly = actual.start.slice(11, 16); continue; }
                const host = pairedItems.find(m => { const e = m.actual.end ? seconds(m.actual.end) : end(m.plan); return Math.abs(at - e) <= 1800; });
                // 종료 시각을 이미 보정한 방문은 별도 태그를 선택 목록에 남긴다.
                // 원본 구분은 보존하고, 보정 시각이 있는 방문에는 종료 입력을 다시 요구하지 않는다.
                if (host?.actual.correctedAt && host.actual.end && host.actual.kind === '종료미전송') {
                    host.flags = host.flags.filter(flag => flag !== CLAIM_FLAGS.endMissing);
                    result.push({ ...base, actual, flags: [CLAIM_FLAGS.dup] });
                    continue;
                }
                if (host) { host.endTag = actual.start.slice(11, 16); continue; }
            }
            result.push({ ...base, actual, flags: [duplicate(actual) ? CLAIM_FLAGS.dup : CLAIM_FLAGS.outside] });
        }
        for (const actual of extra) {
            if (!ambiguous && duplicate(actual)) {
                result.push({ ...base, actual, flags: [CLAIM_FLAGS.dup] });
                continue;
            }
            const flags = [ambiguous ? '연결 확인' : '계획 외 제공'];
            if (!actual.end)
                flags.push('종료미전송');
            result.push({ ...base, actual, flags });
        }
    }
    if (claimRules) {
        const counted = result.filter(item => item.actual?.active && !item.flags.includes(CLAIM_FLAGS.dup));
        const key = (item) => item.number + '/' + item.date + '/' + item.actual.service;
        const count = new Map();
        for (const item of counted)
            count.set(key(item), (count.get(key(item)) ?? 0) + 1);
        for (const item of counted) {
            const total = totalMinutes(item.actual);
            if (item.actual.end && total >= 210)
                addFlag(item, CLAIM_FLAGS.long);
            if (item.plan && item.actual.end && total !== null && total - (end(item.plan) - start(item.plan)) / 60 >= OVER_MINUTES)
                addFlag(item, CLAIM_FLAGS.over);
            if (count.get(key(item)) >= 2)
                addFlag(item, CLAIM_FLAGS.twice);
        }
    }
    return result.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, 'ko') ||
        (a.plan?.start ?? a.actual.start.slice(11)).localeCompare(b.plan?.start ?? b.actual.start.slice(11)));
}
