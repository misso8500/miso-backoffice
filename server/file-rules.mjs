import { randomUUID } from 'node:crypto';
import { createDriveReader, DriveError } from './drive.mjs';
import { resolveDrivePersonFolder } from './drive-person-folders.mjs';
import { recipientNotDeleted } from './recipient-deletions.mjs';
import { defaultTrainingItems } from './staff-training.mjs';
import { workError } from './work-tasks.mjs';
import { canonicalName, destinationFolder, normalizeRule, parseCanonicalName, squash, suggestRules } from '../shared/file-naming.mjs';

// Step 1 of file organizing: naming rules and a read-only check of the Drive inbox folder.
// Nothing here writes to Drive; mapping a file to a person is stored in the app database only.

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
      const topic2 = squash(item.name);
      return { ...base, targetType: 'staff', topic1: '법정의무교육', topic2, formerNames: topic2.startsWith('직장내') ? [topic2.slice(3)] : [],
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
      const { rules, directory, targets, recipientFolders } = await transaction(async q => ({
        rules: await loadRules(q), directory: await people(q),
        targets: new Map((await q('SELECT * FROM work_file_inbox_targets', [])).rows.map(row => [row.file_id, row])),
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
          const same = directory[person.type].filter(other => squash(other.name) === squash(person.name)).length;
          if (person.type === 'recipient' && recipientFolders.has(person.id)) return { id: recipientFolders.get(person.id) };
          if (person.type === 'staff' && person.driveFolderId) return { id: person.driveFolderId };
          if (same > 1) return { error: '같은 이름이 있어 사람 폴더를 이름으로 찾을 수 없습니다. 상세 화면에서 폴더를 직접 연결해 주세요.' };
          try { const id = await findFolder(person.id, person.name, person.type === 'recipient' ? 'RECIPIENT' : 'STAFF', env); return id ? { id } : { error: '사람 폴더를 찾지 못했습니다.' }; }
          catch (error) { return { error: error instanceof DriveError ? error.message : '사람 폴더를 확인하지 못했습니다.' }; }
        })());
        return folderCache.get(key);
      };
      const result = [];
      for (const file of files) {
        const row = { id: file.id, name: file.name, mimeType: file.mimeType };
        const target = targets.get(file.id);
        const mapped = target ? directory[target.target_type]?.find(person => person.id === target.person_id) : null;
        if (target) row.targetVersion = Number(target.version);
        if (mapped) { row.person = { id: mapped.id, type: mapped.type, name: mapped.name }; row.personSource = 'mapped'; }
        const parsed = parseCanonicalName(file.name, rules);
        if (!supportedMime.has(file.mimeType) || (!parsed.ok && parsed.field === 'ext' && parsed.reason.startsWith('지원'))) {
          result.push({ ...row, status: 'unsupported', reason: '지원하지 않는 형식입니다 (JPG·PNG·WebP·PDF만)' }); continue;
        }
        if (!parsed.ok) {
          const candidates = suggestRules(file.name, rules).map(rule => ({ id: rule.id, targetType: rule.targetType, topic1: rule.topic1, topic2: rule.topic2 }));
          result.push({ ...row, status: 'invalid', reason: parsed.reason, field: parsed.field, candidates }); continue;
        }
        const rule = parsed.rule;
        row.rule = { id: rule.id, targetType: rule.targetType, topic1: rule.topic1, topic2: rule.topic2 };
        const folder = destinationFolder(rule, parsed);
        let person = mapped;
        if (rule.targetType === 'center') {
          if (squash(parsed.personName) !== '센터') { result.push({ ...row, status: 'needsPerson', reason: '센터 서류는 이름 칸에 “센터”를 씁니다.' }); continue; }
          const name = canonicalName(parsed, '센터');
          result.push({ ...row, status: 'ready', canonicalName: name, destination: `센터/${folder}/${name}` }); continue;
        }
        if (!person) {
          const same = directory[rule.targetType].filter(other => squash(other.name) === parsed.personName);
          if (same.length === 1) { person = same[0]; row.person = { id: person.id, type: person.type, name: person.name }; row.personSource = 'name'; }
          else {
            const name = canonicalName(parsed);
            result.push({ ...row, status: 'needsPerson', canonicalName: name, destination: `${parsed.personName}/${folder}/${name}`,
              reason: same.length ? `같은 이름이 ${same.length}명 있습니다. 대상을 골라 주세요.` : '명부에 없는 이름입니다. 대상을 골라 주세요.' });
            continue;
          }
        }
        const name = canonicalName(parsed, person.name);
        row.canonicalName = name;
        row.destination = `${squash(person.name)}/${folder}/${name}`;
        if (name !== file.name.normalize('NFC').trim()) row.renamed = true;
        if (person.type !== rule.targetType) { result.push({ ...row, status: 'needsPerson', reason: `대상 종류가 규칙과 다릅니다 (규칙: ${rule.targetType === 'recipient' ? '수급자' : '근로자'}).` }); continue; }
        const found = await personFolder(person);
        if (found.error) { result.push({ ...row, status: 'needsPerson', reason: found.error }); continue; }
        result.push({ ...row, status: 'ready' });
      }
      const seen = new Map();
      for (const file of result) if (file.destination) seen.set(file.destination, (seen.get(file.destination) ?? 0) + 1);
      for (const file of result) { if (file.destination && seen.get(file.destination) > 1) file.duplicate = true; counts[file.status]++; }
      return { configured: true, files: result, counts, people: publicPeople };
    },

    async saveInboxTarget(fileId, body, current) {
      if (!['recipient', 'staff'].includes(body?.targetType) || typeof body.personId !== 'string' || !body.personId || body.personId.length > 100) throw workError(400, '대상 종류와 사람을 확인해 주세요.');
      if (!Number.isInteger(body.version) || body.version < 0) throw workError(400, '조회 버전을 확인해 주세요.');
      const files = await inboxFiles();
      if (!files) throw workError(503, '미분류 폴더가 설정되지 않았습니다.');
      if (!files.some(file => file.id === fileId)) throw workError(404, '미분류 폴더에 없는 파일입니다. 다시 검사해 주세요.');
      return transaction(async q => {
        const directory = await people(q);
        if (!directory[body.targetType].some(person => person.id === body.personId)) throw workError(404, '명부에서 대상을 찾을 수 없습니다.');
        const old = (await q(`SELECT * FROM work_file_inbox_targets WHERE file_id=$1${q.forUpdate ?? ''}`, [fileId])).rows[0];
        if (Number(old?.version ?? 0) !== body.version) throw workError(409, '다른 사람이 먼저 대상을 바꿨습니다. 최신 대상을 확인한 뒤 다시 골라 주세요.');
        const now = new Date().toISOString();
        const saved = old
          ? (await q('UPDATE work_file_inbox_targets SET target_type=$1,person_id=$2,version=version+1,updated_by=$3,updated_at=$4 WHERE file_id=$5 AND version=$6 RETURNING *', [body.targetType, body.personId, current.me.id, now, fileId, body.version])).rows[0]
          : (await q('INSERT INTO work_file_inbox_targets(file_id,target_type,person_id,version,updated_by,updated_at) VALUES($1,$2,$3,1,$4,$5) ON CONFLICT(file_id) DO NOTHING RETURNING *', [fileId, body.targetType, body.personId, current.me.id, now])).rows[0];
        if (!saved) throw workError(409, '다른 사람이 먼저 대상을 바꿨습니다. 다시 골라 주세요.');
        return { fileId, targetType: saved.target_type, personId: saved.person_id, version: Number(saved.version) };
      });
    },

    removeInboxTarget(fileId, body) {
      if (!Number.isInteger(body?.version) || body.version < 1) throw workError(400, '조회 버전을 확인해 주세요.');
      return transaction(async q => {
        const removed = (await q('DELETE FROM work_file_inbox_targets WHERE file_id=$1 AND version=$2 RETURNING file_id', [fileId, body.version])).rows[0];
        if (!removed) throw workError(409, '다른 사람이 먼저 대상을 바꿨습니다. 다시 검사해 주세요.');
        return { fileId, removed: true };
      });
    }
  };
}
