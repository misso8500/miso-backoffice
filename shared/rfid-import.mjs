function validTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value)) return false;
  const date = new Date(value.replace(' ', 'T') + 'Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,19).replace('T',' ') === value;
}

export function normalizeTransfers(input, month) {
  if (!Array.isArray(input) || !input.length || input.length > 10000) throw Error('전송 기록은 1~10,000행까지 등록할 수 있습니다.');
  const rows = new Map();
  for (const [index, item] of input.entries()) {
    const {number, name, worker, service, kind, minutes, start, end, active, correctedAt} = item ?? {};
    if (![name, worker, service, kind].every(v => typeof v === 'string' && v.trim() && v.length <= 100) ||
        typeof number !== 'string' || !/^L\d{10}$/.test(number) || !validTime(start) ||
        (end !== null && (!validTime(end) || end <= start)) ||
        !(minutes === null || (Number.isInteger(minutes) && minutes >= 0 && minutes <= 1440)) ||
        typeof active !== 'boolean' ||
        (correctedAt !== undefined && (typeof correctedAt !== 'string' || !/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(correctedAt)))) throw Error((index+2)+'행의 인적사항, 시간 또는 사용여부를 확인해 주세요.');
    if (start.slice(0,7) !== month) throw Error((index+2)+'행이 조회 월과 다릅니다. '+start.slice(0,7)+' 자료입니다.');
    const row = {number,name,worker,service,kind,minutes,start,end,active};
    if (correctedAt !== undefined) row.correctedAt = correctedAt;
    rows.set(JSON.stringify(row),row);
  }
  return [...rows.values()].sort((a,b) => a.start.localeCompare(b.start));
}

// Compare exact records first. A changed visit and a second visit cannot be
// distinguished by recipient and day alone, so require review of the whole day.
export function compareTransfers(previous, incoming) {
  const key = row => row.number + '/' + row.start.slice(0,10);
  const encoded = rows => new Set(rows.map(row => JSON.stringify(row)));
  const before = encoded(previous), after = encoded(incoming);
  const added = incoming.filter(row => !before.has(JSON.stringify(row)));
  const missing = previous.filter(row => !after.has(JSON.stringify(row)));
  const changed = new Set(added.map(key));
  const conflicts = new Set(missing.filter(row => changed.has(key(row))).map(key));
  const retained = missing.filter(row => !conflicts.has(key(row)));
  const removed = missing.filter(row => conflicts.has(key(row)));
  return {
    added: added.filter(row => !conflicts.has(key(row))),
    replacements: added.filter(row => conflicts.has(key(row))),
    removed, retained, same: incoming.length - added.length,
    merged: [...incoming,...retained].sort((a,b) => a.start.localeCompare(b.start))
  };
}
