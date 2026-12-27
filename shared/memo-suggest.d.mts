export type MemoDestination = 'task' | 'journal' | 'rfid' | 'payroll' | 'visitPrep' | 'none';
export type MemoSuggestion = { destination: MemoDestination; date: string | null; names: string[] };
export function suggestMemo(title: string, relatedName: string, today: string): MemoSuggestion;
