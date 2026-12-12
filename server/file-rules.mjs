import { randomUUID } from 'node:crypto';
import { createDriveReader, DriveError } from './drive.mjs';
import { resolveDrivePersonFolder } from './drive-person-folders.mjs';
import { recipientNotDeleted } from './recipient-deletions.mjs';
import { defaultTrainingItems } from './staff-training.mjs';
import { workError } from './work-tasks.mjs';
import { canonicalName, checkSteps, destinationFolder, normalizeRule, parseCanonicalName, squash, suggestRules } from '../shared/file-naming.mjs';

// Step 1 of file organizing: naming rules and a read-only check of the Drive inbox folder.
// Nothing here writes to Drive. The person is read from the file name: 이름(생년월일 6자리).

const base = { formerNames: [], sub: { mode: 'none', values: [] }, keywords: [], active: true };
export function seedRules() {
  const recipient = (topic1, topic2, dateFormat, folder, target, keywords, sub = base.sub) =>
    ({ ...base, targetType: 'recipient', topic1, topic2, dateFormat, pages: 'multi', folder, link: { kind: 'recipientDocument', target }, keywords, sub });
  const staff = (topic2, target, keywords) =>
    ({ ...base, targetType: 'staff', topic1: '직원서류', topic2, dateFormat: 'issued', pages: 'multi', folder: '직원서류/{연도}', link: { kind: 'staffDocument', target }, keywords });
  const corrected = { mode: 'optional', values: ['정정본'] };
  return [
    recipient('공통서류', '신분증', 'none', '공통서류', 'identity', ['신분증']),
    recipient('인정서류', '장기요양인정서', 'period', '인정서류/{인정기간}', 'recognition', ['인정서'], corrected),
    recipient('인정서류', '개인별장기요양이용계획서', 'period', '인정서류/{인정기간}', 'plan', ['이용계획서', '개장계'], corrected),
    recipient('인정서류', '복지용구확인서', 'period', '인정서류/{인정기간}', 'equipment', ['복지용구'], corrected),
    ...defaultTrainingItems.map(item => {
      // Standard names drop the 직장 내 prefix (성희롱예방교육); the long form is kept as another spelling to flag.
      const full = squash(item.name), topic2 = full.startsWith('직장내') ? full.slice(3) : full;
      return { ...base, targetType: 'staff', topic1: '법정의무교육', topic2, formerNames: topic2 === full ? [] : [full],
        dateFormat: 'issued', pages: 'none', folder: '법정의무교육/{연도}', link: { kind: 'training', target: item.id }, keywords: item.keywords.map(squash) };
    }),
    staff('근로계약서', 'contract', ['근로계약']),
    staff('요양보호사자격증', 'certificate', ['자격증']),
    staff('건강검진확인서', 'health', ['건강검진']),
    staff('범죄경력회보서', 'criminal', ['범죄경력']),
    staff('노인학대조회회신서', 'elderAbuse', ['노인학대조회', '노인학대회신']),
    staff('장애인학대조회회신서', 'disabilityAbuse', ['장애인학대조회', '장애인학대회신'])
  ];
}

const unpack = row => ({ id: row.id, ...JSON.parse(row.payload), version: Number(row.version), updatedAt: row.updated_at });
const list = value => (value ?? '').split(',').map(item => item.trim().toLowerCase()).filter(Boolean);
const supportedMime = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const birth6 = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ? value.slice(2).replaceAll('-', '') : '';

export function createFileRuleStore(transaction, dependencies = {}) {
  const env = dependencies.env ?? process.env;
  const inboxReader = dependencies.inboxReader ?? (id => createDriveReader({ ...env, DRIVE_TEST_FOLDER_ID: id }));
  const findFolder = dependencies.findFolder ?? resolveDrivePersonFolder;
  const today = dependencies.today ?? (() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date()));
  const canEdit = current => list(env.FILE_RULE_ADMIN_EMAILS).includes(String(current.me.email ?? '').toLowerCase());
  const inboxId = () => (env.DRIVE_INBOX_FOLDER_ID ?? '').trim();

  async function loadRules(q) {
    let rows = (await q('SELECT * FROM work_file_naming_rules ORDER BY created_at,id', [])).rows;
    if (!rows.length) {
      const now = new Date().toISOString();
      for (const [index, rule] of seedRules().entries()) {
        await q('INSERT INTO work_file_naming_rules(id,payload,version,updated_by,created_at,updated_at) VALUES($1,$2,1,$3,$4,$4) ON CONFLICT(id) DO NOTHING RETURNING id',
          [`seed-${String(index + 1).padStart(2, '0')}`, JSON.stringify(rule), 'system', now]);
      }
      rows = (await q('SELECT * FROM work_file_naming_rules ORDER BY created_at,id', [])).rows;
    }
    return rows.map(unpack);
  }

  async function people(q) {
    const day = today();
    const recipients = (await q(`SELECT id,name,birth_date,service_end_date FROM recipients WHERE enabled = TRUE AND ${recipientNotDeleted()} ORDER BY name`, [])).rows
      .map(row => ({ id: row.id, type: 'recipient', name: row.name, birth: birth6(row.birth_date), info: row.service_end_date && row.service_end_date < day ? '계약 종료' : '이용 중' }));
    const staff = (await q('SELECT * FROM staff_directory_profiles', [])).rows.map(unpack)
      .map(profile => ({ id: profile.id, type: 'staff', name: profile.name, birth: birth6(profile.birth), info: [profile.job, profile.status].filter(Boolean).join(' · '), driveFolderId: profile.driveFolderId || '' }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    return { recipient: recipients, staff };
  }

  function duplicateCheck(rules, value, id) {
    const names = new Set([value.topic2, ...value.formerNames]);
    const clash = rules.find(rule => rule.id !== id && rule.active && value.active && rule.topic1 === value.topic1 &&
      [rule.topic2, ...rule.formerNames].some(name => names.has(name)));
    if (clash) throw workError(409, `이미 같은 주제의 규칙이 있습니다 (${clash.topic1}_${clash.topic2}).`);
  }

  async function inboxFiles() {
    const id = inboxId();
    if (!id) return null;
    return (await inboxReader(id).children()).files;
  }

  return {
    async fileRules(current) {
      const rules = await transaction(loadRules);
      return { rules, canEdit: canEdit(current) };
    },

    async saveFileRule(id, body, current) {
      if (!canEdit(current)) throw workError(403, '이름 규칙을 고칠 권한이 없습니다. 관리자에게 요청해 주세요.');
      const { value, errors } = normalizeRule(body);
      if (errors.length) throw workError(400, errors[0]);
      return transaction(async q => {
        const rules = await loadRules(q), now = new Date().toISOString();
        const old = id ? rules.find(rule => rule.id === id) : null;
        if (id && !old) throw workError(404, '이름 규칙을 찾을 수 없습니다.');
        if (id && (!Number.isInteger(body.version) || body.version !== old.version)) throw workError(409, '다른 화면에서 규칙이 바뀌었습니다. 입력은 유지됩니다. 목록을 새로 확인해 주세요.');
        // A renamed topic keeps its old name so files already named that way are still recognized.
        if (old && old.topic2 !== value.topic2 && !value.formerNames.includes(old.topic2)) value.formerNames = [...value.formerNames, old.topic2];
        value.formerNames = value.formerNames.filter(name => name !== value.topic2);
        duplicateCheck(rules, value, id);
        const ruleId = id || randomUUID();
        const saved = old
          ? (await q('UPDATE work_file_naming_rules SET payload=$1,version=version+1,updated_by=$2,updated_at=$3 WHERE id=$4 AND version=$5 RETURNING *', [JSON.stringify(value), current.me.id, now, ruleId, old.version])).rows[0]
          : (await q('INSERT INTO work_file_naming_rules(id,payload,version,updated_by,created_at,updated_at) VALUES($1,$2,1,$3,$4,$4) RETURNING *', [ruleId, JSON.stringify(value), current.me.id, now])).rows[0];
        if (!saved) throw workError(409, '다른 화면에서 규칙이 바뀌었습니다. 목록을 새로 확인해 주세요.');
        const action = !old ? 'create' : old.active !== value.active ? (value.active ? 'activate' : 'deactivate') : 'update';
        await q('INSERT INTO work_file_naming_rule_events(id,rule_id,action,payload,actor,created_at) VALUES($1,$2,$3,$4,$5,$6) RETURNING id', [randomUUID(), ruleId, action, JSON.stringify(value), current.me.id, now]);
        return unpack(saved);
      });
    },

    fileRuleEvents(id) {
      return transaction(async q => ({ events: (await q('SELECT id,action,payload,actor,created_at FROM work_file_naming_rule_events WHERE rule_id=$1 ORDER BY created_at DESC,id', [id])).rows
        .map(row => ({ id: row.id, action: row.action, rule: JSON.parse(row.payload), actor: row.actor, createdAt: row.created_at })) }));
    },

    async fileInbox() {
      const { rules, directory, recipientFolders } = await transaction(async q => ({
        rules: await loadRules(q), directory: await people(q),
        recipientFolders: new Map((await q('SELECT recipient_id,folder_id FROM recipient_documents', [])).rows.map(row => [row.recipient_id, row.folder_id]))
      }));
      const publicPeople = Object.fromEntries(Object.entries(directory).map(([type, rows]) => [type, rows.map(({ driveFolderId, ...person }) => person)]));
      const files = await inboxFiles();
      const counts = { ready: 0, needsPerson: 0, invalid: 0, unsupported: 0 };
      if (!files) return { configured: false, files: [], counts, people: publicPeople };
      const folderCache = new Map();
      // The person's Drive folder: a saved link first, then the name lookup under the configured root.
      const personFolder = person => {
        const key = `${person.type}:${person.id}`;
        if (!folderCache.has(key)) folderCache.set(key, (async () => {
          if (person.type === 'recipient' && recipientFolders.has(person.id)) return { id: recipientFolders.get(person.id) };
          if (person.type === 'staff' && person.driveFolderId) return { id: person.driveFolderId };
          if (directory[person.type].filter(other => squash(other.name) === squash(person.name)).length > 1) return { error: '같은 이름이 있어 사람 폴더를 이름으로 찾을 수 없습니다. 상세 화면에서 폴더를 직접 연결해 주세요.' };
          try { const id = await findFolder(person.id, person.name, person.type === 'recipient' ? 'RECIPIENT' : 'STAFF', env); return id ? { id } : { error: '사람 폴더를 찾지 못했습니다.' }; }
          catch (error) { return { error: error instanceof DriveError ? error.message : '사람 폴더를 확인하지 못했습니다.' }; }
        })());
        return folderCache.get(key);
      };
      const ruleRef = rule => rule && { id: rule.id, targetType: rule.targetType, topic1: rule.topic1, topic2: rule.topic2 };
      // 1 이름 → 2 주제1 → 3 주제2 → 4 나머지: steps before the failing one passed, later ones were not checked.
      const steps = failed => Object.fromEntries(checkSteps.map((step, index) => [step,
        !failed ? 'ok' : index < checkSteps.indexOf(failed) ? 'ok' : step === failed ? 'error' : 'skip']));
      const result = [];
      for (const file of files) {
        const row = { id: file.id, name: file.name, mimeType: file.mimeType };
        const parsed = parseCanonicalName(file.name, rules);
        if (!supportedMime.has(file.mimeType) || (!parsed.ok && parsed.field === 'ext' && parsed.reason.startsWith('지원'))) {
          result.push({ ...row, status: 'unsupported', reason: '지원하지 않는 형식입니다 (JPG·PNG·WebP·PDF만)' }); continue;
        }
        if (!parsed.ok) {
          const candidates = [...new Set([parsed.suggestion, ...suggestRules(file.name, rules)].filter(Boolean))].slice(0, 3).map(ruleRef);
          result.push({ ...row, status: 'invalid', reason: parsed.reason, field: parsed.field, steps: steps(parsed.step), ...(parsed.suggestion ? { suggestion: ruleRef(parsed.suggestion) } : {}), candidates });
          continue;
        }
        const rule = parsed.rule, folder = destinationFolder(rule, parsed), name = canonicalName(parsed);
        Object.assign(row, { rule: ruleRef(rule), canonicalName: name, steps: steps(null) });
        if (name !== file.name.normalize('NFC').trim()) row.renamed = true;
        if (rule.targetType === 'center') { result.push({ ...row, status: 'ready', destination: `센터/${folder}/${name}` }); continue; }
        // Step 1 against the directory: the name and the birth date must both match one person.
        const sameName = directory[rule.targetType].filter(person => squash(person.name) === parsed.personName);
        const match = sameName.filter(person => person.birth === parsed.birth);
        const who = rule.targetType === 'recipient' ? '수급자' : '근로자';
        if (!match.length) {
          const reason = !sameName.length ? `${who} 명부에 없는 이름입니다`
            : sameName.every(person => !person.birth) ? `명부에 ${parsed.personName}의 생년월일이 없습니다. ${rule.targetType === 'staff' ? '직원' : '수급자'} 기초정보에 입력해 주세요`
            : `생년월일이 명부와 다릅니다 (명부: ${sameName.map(person => person.birth || '미입력').join(', ')})`;
          result.push({ ...row, status: 'invalid', field: 'name', reason, steps: { ...steps(null), name: 'error' }, suggestion: ruleRef(rule), candidates: [ruleRef(rule)] });
          continue;
        }
        if (match.length > 1) { result.push({ ...row, status: 'needsPerson', reason: `이름과 생년월일이 같은 ${who}가 ${match.length}명 있습니다. 명부를 확인해 주세요` }); continue; }
        const person = match[0];
        row.person = { id: person.id, type: person.type, name: person.name, birth: person.birth };
        row.destination = `${squash(person.name)}/${folder}/${name}`;
        const found = await personFolder(person);
        if (found.error) { result.push({ ...row, status: 'needsPerson', reason: found.error }); continue; }
        result.push({ ...row, status: 'ready' });
      }
      const seen = new Map();
      for (const file of result) if (file.destination) seen.set(file.destination, (seen.get(file.destination) ?? 0) + 1);
      for (const file of result) { if (file.destination && seen.get(file.destination) > 1) file.duplicate = true; counts[file.status]++; }
      return { configured: true, files: result, counts, people: publicPeople };
    }
  };
}
