// 근무자 명단 서류 확인: for each roster row of a year, read the person's Drive folder (read only) and
// judge the four document columns with the shared rules. Folder reads are year-independent, so they are
// kept in memory per 직원 for ttlMs and the cells are computed per requested year from the cached files.
import { createStaffYearRosterStore } from './staff-year-roster.mjs';
import { DriveError } from './drive.mjs';
import { checkDocuments, folderYear } from '../shared/roster-documents.mjs';

const folderUrl = id => `https://drive.google.com/drive/folders/${id}`;
const docFile = ({ id, name, path, mimeType, kind }) => ({ id, name, path, mimeType, kind });
const docCell = cell => ({ ...cell, files: cell.files.map(docFile) });

// Runs fn over items with at most `limit` running at once.
async function pool(items, limit, fn) {
  let next = 0;
  const worker = async () => { while (next < items.length) { const index = next++; await fn(items[index], index); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

function personDocs(entry, year) {
  if (entry.status !== 'ok') return entry.status === 'no-folder' ? { status: 'no-folder' } : { status: 'error', message: entry.message };
  const { folderId, folders, files } = entry;
  const yearFolder = folders
    .filter(folder => folderYear(`${folder.path}${folder.name}/`) === year)
    .sort((a, b) => a.path.split('/').length - b.path.split('/').length)[0];
  const result = checkDocuments(files, year);
  return {
    status: 'ok', folderUrl: folderUrl(folderId), yearFolderUrl: yearFolder ? folderUrl(yearFolder.id) : null, unclassified: result.unclassified,
    certificate: docCell(result.certificate), health: docCell(result.health), criminal: docCell(result.criminal), contract: docCell(result.contract),
  };
}

export function createStaffYearDocumentsStore(transaction, readStaffDocuments, { now = Date.now, ttlMs = 600000, concurrency = 4 } = {}) {
  const roster = createStaffYearRosterStore(transaction);
  const cache = new Map(); // profileId -> { at, entry }
  const inFlight = new Map(); // profileId -> Promise<{ at, entry }>: concurrent requests share one Drive read

  function readShared(id) {
    let promise = inFlight.get(id);
    if (!promise) {
      const at = now();
      promise = read(id).then(entry => {
        // Errors are not kept, so the next look tries the folder again.
        if (entry.status === 'error') cache.delete(id);
        else cache.set(id, { at, entry });
        return { at, entry };
      }).finally(() => inFlight.delete(id));
      inFlight.set(id, promise);
    }
    return promise;
  }

  async function read(profileId) {
    try {
      const tree = await readStaffDocuments(profileId);
      if (!tree?.folderId) return { status: 'no-folder' };
      return { status: 'ok', folderId: tree.folderId, folders: tree.folders ?? [], files: tree.files ?? [] };
    } catch (error) {
      // A profile that disappeared after the roster was read has no folder either.
      if (error?.status === 404 && !(error instanceof DriveError)) return { status: 'no-folder' };
      return { status: 'error', message: error instanceof DriveError ? error.message : '드라이브를 읽지 못했습니다.' };
    }
  }

  return {
    async staffYearDocuments(value, { refresh = false } = {}) {
      const { year, rows } = await roster.staffYearRoster(value);
      const ids = [...new Set(rows.map(row => row.profileId).filter(Boolean))];
      const stale = ids.filter(id => {
        const cached = cache.get(id);
        return refresh || !cached || now() - cached.at >= ttlMs;
      });
      const fresh = new Map();
      await pool(stale, concurrency, async id => { fresh.set(id, await readShared(id)); });
      const people = {};
      let oldest = Infinity;
      for (const row of rows) {
        if (!row.profileId) { people[row.key] = { status: 'no-folder' }; continue; }
        const cached = fresh.get(row.profileId) ?? cache.get(row.profileId);
        oldest = Math.min(oldest, cached.at);
        people[row.key] = personDocs(cached.entry, year);
      }
      return { year, checkedAt: new Date(Number.isFinite(oldest) ? oldest : now()).toISOString(), people };
    },
  };
}
