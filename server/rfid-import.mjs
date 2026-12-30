import {matchMonth} from './rfid-assignment.mjs';
import { createHash } from 'node:crypto';
import { compareTransfers, mergeSources, normalizeTransfers } from '../shared/rfid-import.mjs';
import { workError } from './work-tasks.mjs';

function checkMonth(month) {
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) throw workError(400,'조회 월을 확인해 주세요.');
}

const SOURCES=['worker','realtime'];
async function latestSource(q,month,source) {
  const {rows:[row]}=await q(`SELECT version,file_name,payload,updated_at FROM work_rfid_sources
    WHERE month=$1 AND source=$2 ORDER BY version DESC LIMIT 1`,[month,source]);
  return row ?? null;
}
async function loadSources(q,month) {
  const sources={};
  for(const source of SOURCES){
    const row=await latestSource(q,month,source);
    if(row)sources[source]={fileName:row.file_name,updatedAt:row.updated_at,count:JSON.parse(row.payload).length};
  }
  return sources;
}

async function load(q,month,version) {
  const {rows:[record]} = await q(
    `SELECT version,updated_at,payload,
       (SELECT through_time FROM work_rfid_coverage c WHERE c.month=i.month AND c.version=i.version) AS through_time
     FROM work_rfid_imports i WHERE month=$1` +
    (version ? ' AND version=$2' : '') + ' ORDER BY version DESC LIMIT 1',
    version ? [month,version] : [month]);
  if (!record && version) throw workError(404,'해당 등록 이력이 없습니다.');
  return {through:record?.through_time??'',version:record?.version ?? 0, updatedAt:record?.updated_at ?? null, rows:record ? JSON.parse(record.payload) : [], sources:await loadSources(q,month)};
}

export function createTransferStore(transaction) {
  return {
    transferMonth(month,version,matching=false) {
      checkMonth(month);
      if (version !== null && version !== undefined && !/^[1-9]\d{0,8}$/.test(version)) throw workError(400,'등록 회차를 확인해 주세요.');
      return transaction(async q=>{
        const batch=await load(q,month,version);
        batch.replacements=(await q(`SELECT version,recipient_number,file_name,before_count,after_count,updated_by,updated_at
          FROM work_rfid_recipient_replacements WHERE month=$1 ORDER BY version DESC`,[month])).rows
          .map(r=>({version:r.version,number:r.recipient_number,fileName:r.file_name,before:r.before_count,after:r.after_count,updatedBy:r.updated_by,updatedAt:r.updated_at}));
        if(matching&&!version)batch.matching=await matchMonth(q,month,batch);
        return batch;
      });
    },
    confirmTransferCoverage(month,body,current) {
      checkMonth(month);
      const {through,version,previous}=body;
      const now=new Date(Date.now()+9*3600000).toISOString().slice(0,16);
      if(typeof through!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(through)||
          through.slice(0,7)!==month||through>now||!Number.isFinite(Date.parse(through+'Z'))||
          new Date(through+'Z').toISOString().slice(0,16)!==through)
        throw workError(400,'조회 월 안에서 현재까지의 자료 기준 시각을 확인해 주세요.');
      return transaction(async q=>{
        const latest=await load(q,month);
        if(!latest.version||latest.version!==version||latest.through!==previous)
          throw workError(409,'전송자료 또는 기준 시각이 변경되었습니다. 새로고침해 주세요.');
        const result=await q(`INSERT INTO work_rfid_coverage(month,version,through_time,updated_by,updated_at)
          VALUES($1,$2,$3,$4,$5) ON CONFLICT(month,version) DO UPDATE SET
          through_time=excluded.through_time,updated_by=excluded.updated_by,updated_at=excluded.updated_at
          WHERE work_rfid_coverage.through_time=$6 RETURNING through_time`,
          [month,version,through,current.me.id,new Date().toISOString(),previous]);
        if(!result.rows.length)throw workError(409,'기준 시각이 변경되었습니다. 새로고침해 주세요.');
        return {through};
      });
    },
    async replaceRecipientTransfers(month,body,current) {
      checkMonth(month);
      const number=body.number;
      if(typeof number!=='string'||!/^L\d{10}$/.test(number))throw workError(400,'인정번호를 확인해 주세요.');
      const fileName=typeof body.fileName==='string'?body.fileName.slice(0,200):'';
      let rows=[];
      if(Array.isArray(body.rows)&&body.rows.length===0)rows=[];
      else {
        try { rows = normalizeTransfers(body.rows,month); }
        catch (error) { throw workError(400,error.message); }
      }
      if(rows.some(row=>row.number!==number))throw workError(400,'다른 수급자 행이 있습니다.');
      return transaction(async q => {
        const latest = await load(q,month);
        if (body.version !== latest.version) throw workError(409,'등록 내역이 변경됐습니다. 새로고침 후 다시 확인해 주세요.');
        const kept = latest.rows.filter(row=>row.number!==number);
        const merged = [...kept,...rows].sort((a,b)=>a.start.localeCompare(b.start));
        if (merged.length > 10000) throw workError(400,'한 달에 10,000건까지 등록할 수 있습니다.');
        const before = latest.rows.length-kept.length;
        const key = list => JSON.stringify(list.map(row=>JSON.stringify(row)).sort());
        if (key(merged)===key(latest.rows)) return {version:latest.version,updatedAt:latest.updatedAt,rows:latest.rows,replaced:{number,before,after:before}};
        const version = latest.version+1, updatedAt = new Date().toISOString();
        // Unique per replacement so restoring an earlier state is not mistaken for a repeated upload.
        const hash = createHash('sha256').update(key(merged)+':recipient:'+number+':'+version).digest('hex');
        const result = await q(`INSERT INTO work_rfid_imports(month,version,payload,source_hash,updated_by,updated_at)
          VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING version`,
          [month,version,JSON.stringify(merged),hash,current.me.id,updatedAt]);
        if (!result.rows.length) throw workError(409,'이미 반영했던 자료이거나 다른 사용자가 등록했습니다. 최신 자료를 확인해 주세요.');
        await q(`INSERT INTO work_rfid_recipient_replacements(month,version,recipient_number,file_name,before_count,after_count,updated_by,updated_at)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[month,version,number,fileName,before,rows.length,current.me.id,updatedAt]);
        const batch={version,updatedAt,rows:merged};
        await matchMonth(q,month,batch,current);
        return {...batch,replaced:{number,before,after:rows.length}};
      });
    },
    saveTransfers(month,body,current) {
      checkMonth(month);
      let rows;
      try { rows = normalizeTransfers(body.rows,month); }
      catch (error) { throw workError(400,error.message); }
      if(body.source!==undefined&&body.source!==null){
        if(!SOURCES.includes(body.source))throw workError(400,'전송자료 종류를 확인해 주세요.');
        const source=body.source;
        const fileName=typeof body.fileName==='string'?body.fileName.slice(0,200):'';
        return transaction(async q => {
          const latest = await load(q,month);
          if (body.version !== latest.version) throw workError(409,'등록 내역이 변경됐습니다. 새로고침 후 다시 확인해 주세요.');
          const prior={};
          for(const name of SOURCES)prior[name]=await latestSource(q,month,name);
          const raw=name=>name===source?rows:(prior[name]?JSON.parse(prior[name].payload):null);
          const merged=mergeSources(raw('worker'),raw('realtime'));
          if (merged.length > 10000) throw workError(400,'한 달에 10,000건까지 등록할 수 있습니다.');
          const key = list => JSON.stringify(list.map(row=>JSON.stringify(row)).sort());
          if (prior[source]&&key(JSON.parse(prior[source].payload))===key(rows)) return {...latest,replacedRecipientsDropped:0};
          if (latest.version && key(merged)===key(latest.rows)) {
            // Merged result is unchanged, but this source's raw must still be recorded for later merges.
            await q(`INSERT INTO work_rfid_sources(month,version,source,file_name,payload,updated_by,updated_at)
              VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(month,version,source) DO UPDATE SET
              file_name=excluded.file_name,payload=excluded.payload,updated_by=excluded.updated_by,updated_at=excluded.updated_at`,
              [month,latest.version,source,fileName,JSON.stringify(rows),current.me.id,new Date().toISOString()]);
            return {...latest,sources:await loadSources(q,month),replacedRecipientsDropped:0};
          }
          const version = latest.version+1, updatedAt = new Date().toISOString();
          const hash = createHash('sha256').update(key(merged)+':source:'+source+':'+version).digest('hex');
          const result = await q(`INSERT INTO work_rfid_imports(month,version,payload,source_hash,updated_by,updated_at)
            VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING version`,
            [month,version,JSON.stringify(merged),hash,current.me.id,updatedAt]);
          if (!result.rows.length) throw workError(409,'이미 반영했던 자료이거나 다른 사용자가 등록했습니다. 최신 자료를 확인해 주세요.');
          await q(`INSERT INTO work_rfid_sources(month,version,source,file_name,payload,updated_by,updated_at)
            VALUES($1,$2,$3,$4,$5,$6,$7)`,[month,version,source,fileName,JSON.stringify(rows),current.me.id,updatedAt]);
          const since=Math.max(0,...SOURCES.map(name=>prior[name]?.version??0));
          const {rows:[dropped]}=await q(`SELECT COUNT(*) AS n FROM work_rfid_recipient_replacements WHERE month=$1 AND version>$2`,[month,since]);
          const batch={version,updatedAt,rows:merged,sources:await loadSources(q,month)};
          const matching=await matchMonth(q,month,batch,current);
          return {...batch,addedAssignments:matching.added,staleAssignments:matching.stale.length,replacedRecipientsDropped:Number(dropped.n)};
        });
      }
      const hash = createHash('sha256').update(JSON.stringify(rows.map(row=>JSON.stringify(row)).sort())).digest('hex');
      return transaction(async q => {
        const latest = await load(q,month);
        if (body.version !== latest.version) throw workError(409,'등록 내역이 변경됐습니다. 새로고침 후 다시 확인해 주세요.');
        const diff = compareTransfers(latest.rows,rows);
        if (!diff.added.length && !diff.replacements.length) return latest;
        if (diff.removed.length && body.confirmChanges !== true) throw workError(409,'정정 전후 기록을 확인해 주세요.');
        if (diff.merged.length > 10000) throw workError(400,'한 달에 10,000건까지 등록할 수 있습니다.');
        const version = latest.version+1, updatedAt = new Date().toISOString();
        const result = await q(`INSERT INTO work_rfid_imports(month,version,payload,source_hash,updated_by,updated_at)
          VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING version`,
          [month,version,JSON.stringify(diff.merged),hash,current.me.id,updatedAt]);
        if (!result.rows.length) throw workError(409,'이미 반영했던 자료이거나 다른 사용자가 등록했습니다. 최신 자료를 확인해 주세요.');
        const batch={version,updatedAt,rows:diff.merged};
        const matching=await matchMonth(q,month,batch,current);
        return {...batch,addedAssignments:matching.added,staleAssignments:matching.stale.length};
      });
    }
  };
}
