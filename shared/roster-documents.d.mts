export type DocFile = { id: string; name: string; path: string; mimeType: string; kind: string };
export type DocCell = { ok: boolean; label: string; files: DocFile[]; unassigned: number; counts?: Record<'criminal' | 'disabilityAbuse' | 'elderAbuse', number> };
export type DocumentsResult = { certificate: DocCell; health: DocCell; criminal: DocCell; contract: DocCell; unclassified: number };
export function rosterStatus(row: { start: string; end: string }, year: number): '재직중' | '입사';
export function jobLabel(job: string): string;
export function folderYear(path: string): number | null;
export function checkDocuments(files: DocFile[], year: number): DocumentsResult;
export function documentsComplete(result: DocumentsResult): boolean;
