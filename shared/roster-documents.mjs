const YEAR_FOLDER = /^(19|20)\d{2}(년)?$/;
const YEARLY = ['health', 'contract', 'criminal', 'disabilityAbuse', 'elderAbuse'];
const KNOWN = new Set(['certificate', ...YEARLY]);
const CRIMINAL = [['criminal', '범죄경력'], ['disabilityAbuse', '장애인학대'], ['elderAbuse', '노인학대']];

export function rosterStatus(row, year) {
  const end = String(row?.end || '').trim();
  const start = String(row?.start || '').trim();
  if (!end || end >= `${year}-12-31`) return '재직중';
  if (start >= `${year}-01-01`) return '입사';
  return '재직중';
}

export function jobLabel(job) {
  const text = String(job || '');
  return text.includes('요양보호사') ? '요양보호사 1급' : text;
}

export function folderYear(path) {
  const parts = String(path || '').split('/').map((part) => part.trim());
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    if (YEAR_FOLDER.test(parts[i])) return Number.parseInt(parts[i], 10);
  }
  return null;
}

function cell(ok, label, files, unassigned, counts) {
  const out = { ok, label: unassigned > 0 ? `${label} · 연도 미지정 ${unassigned}개` : label, files, unassigned };
  if (counts) out.counts = counts;
  return out;
}

export function checkDocuments(files, year) {
  const counted = {};
  const unassigned = {};
  for (const kind of YEARLY) { counted[kind] = []; unassigned[kind] = 0; }
  const certificate = [];
  let unclassified = 0;
  for (const file of files) {
    if (!KNOWN.has(file.kind)) { unclassified += 1; continue; }
    if (file.kind === 'certificate') { certificate.push(file); continue; }
    const fy = folderYear(file.path);
    if (fy === null) unassigned[file.kind] += 1;
    else if (fy === year) counted[file.kind].push(file);
  }

  const cert = cell(certificate.length >= 1, certificate.length >= 1 ? '✓' : '없음', certificate, 0);

  const hn = counted.health.length;
  const health = cell(hn >= 1 && hn <= 4, hn === 0 ? '없음' : hn <= 4 ? '✓' : `${hn}장(최대 4)`, counted.health, unassigned.health);

  const counts = {};
  for (const [kind] of CRIMINAL) counts[kind] = counted[kind].length;
  const missing = CRIMINAL.filter(([kind]) => counts[kind] === 0).map(([, label]) => label);
  const criminal = cell(missing.length === 0, missing.length === 0 ? '✓' : `${missing.join('·')} 없음`,
    CRIMINAL.flatMap(([kind]) => counted[kind]), CRIMINAL.reduce((sum, [kind]) => sum + unassigned[kind], 0), counts);

  const cn = counted.contract.length;
  const contract = cell(cn === 3, cn === 0 ? '없음' : cn === 3 ? '✓' : cn < 3 ? `${cn}/3` : `${cn}장(3장 기준)`, counted.contract, unassigned.contract);

  return { certificate: cert, health, criminal, contract, unclassified };
}

export function documentsComplete(result) {
  return result.certificate.ok && result.health.ok && result.criminal.ok && result.contract.ok;
}
