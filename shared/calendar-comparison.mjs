import { normalizeName, normalizeNumber } from './service-calendar.mjs';
import { checkRfid } from './rfid-review.mjs';
export const pendingFlags = ['예정', '진행 중', '자료 범위 미확인', '전송자료 없음'];
// Schedule-change verdicts that are not errors.
export const okFlags = ['정상', '취소됨', '요원 다름'];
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
export function compareCalendar(people, rows, now, through) {
    const result = [];
    const directory = new Map();
    const days = new Map();
    function group(person, number, date) {
        const key = number + '/' + date;
        if (!days.has(key))
            days.set(key, { person, number, date, plans: [], active: [], unused: false });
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
    for (let { person, number, date, plans, active, unused } of days.values()) {
        const base = { name: person.name, number, date };
        const cancelled = plans.filter(p => p.cancelled);
        plans = plans.filter(p => !p.cancelled);
        for (const plan of cancelled)
            result.push({ ...base, plan, flags: ['취소됨'] });
        const { matches, extra } = pairDay(plans, active);
        const ambiguous = extra.length > 0 && matches.size < plans.length;
        for (const plan of plans) {
            const actual = matches.get(plan);
            const from = start(plan), to = end(plan);
            if (!actual) {
                const status = ambiguous ? '연결 확인' : from > seconds(now) ? '예정' : to > seconds(now) ? '진행 중' :
                    !rows.length ? '전송자료 없음' : !through || to > seconds(through) ? '자료 범위 미확인' : '전송기록 없음';
                result.push({ ...base, plan, flags: status === '전송기록 없음' && unused ? [status, '미사용 기록 있음'] : [status] });
                continue;
            }
            const a = seconds(actual.start), b = actual.end ? seconds(actual.end) : null;
            const status = checkRfid({ from, to, start: a, end: b, kind: actual.correctedAt ? '' : actual.kind, worker: actual.worker, line: 0 });
            const flags = actual.correctedAt && b !== null ? [correctedFlag] : [];
            if (status !== '정상')
                flags.push(status === '계획 불일치' || status === '초과전송' ? '시간 차이' : status);
            if (b === null && Math.abs(a - from) > 1800)
                flags.push('시간 차이');
            const original = plan.original;
            if (original && (original.start !== plan.start || original.end !== plan.end) && flags.includes('시간 차이') &&
                Math.abs(a - start(original)) < Math.abs(a - from))
                flags.push('일정 수정');
            if (normalizeName(workerName(plan.worker)) !== normalizeName(actual.worker))
                flags.push(original && normalizeName(workerName(original.worker)) === normalizeName(actual.worker) ? '요원 다름' : '제공자 변경');
            if (!actual.minutes)
                flags.push('총시간 확인');
            result.push({ ...base, plan, actual, flags: flags.length ? flags : ['정상'], startDelta: a - from, endDelta: b === null ? undefined : b - to });
        }
        for (const actual of extra) {
            const flags = [ambiguous ? '연결 확인' : '계획 외 제공'];
            if (!actual.end)
                flags.push('종료미전송');
            result.push({ ...base, actual, flags });
        }
    }
    return result.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, 'ko') ||
        (a.plan?.start ?? a.actual.start.slice(11)).localeCompare(b.plan?.start ?? b.actual.start.slice(11)));
}
