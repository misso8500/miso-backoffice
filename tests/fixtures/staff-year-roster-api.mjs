// API entry for UI tests that need 직원 Drive folders: a fake reader replaces Google Drive.
// Usage: node tests/fixtures/staff-year-roster-api.mjs <folders.json>
// folders.json: { [직원 이름]: { folderId, folderName, folders: [{id,name,path}], files: [{id,name,path,mimeType}] } }
// Each folder read prints "DRIVE_TREE <이름>" so the test can count reads.
import { readFileSync } from 'node:fs';
import { workStoreOptions } from '../../server/work-store-options.mjs';

const folders = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');

workStoreOptions.staffDriveReader = async profile => {
  const folder = folders[profile.name];
  if (!folder) return null;
  return {
    async tree() {
      process.stdout.write(`DRIVE_TREE ${profile.name}\n`);
      return { folderId: folder.folderId, folderName: folder.folderName, folders: folder.folders, files: folder.files.map(file => ({ ...file, size: '10' })) };
    },
    async file(fileId) {
      const file = folder.files.find(item => item.id === fileId);
      if (!file) throw Object.assign(new Error('파일을 찾을 수 없습니다.'), { status: 404 });
      return { mimeType: file.mimeType, bytes: file.mimeType === 'application/pdf' ? pdf : png };
    },
  };
};

await import('../../server/api.mjs');
