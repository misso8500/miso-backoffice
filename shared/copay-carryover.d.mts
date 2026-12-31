export type CopayRow = { name: string; grade: string; rate?: string; usage?: number; copay?: number; extra?: number | null; recipientId?: string | null };
export type CarryField = { field: 'copay' | 'grade' | 'rate' | 'usage' | 'extra'; before: number | string | null; after: number | string | null };
export type Change = { key: string; name: string; kind: 'changed' | 'new' | 'gone'; fields: CarryField[] };
export function copayIdentity(row: Pick<CopayRow, 'name' | 'grade' | 'recipientId'>): string;
export function carryover(previous: CopayRow[], current: CopayRow[]): Change[];
export function copayTotals(rows: CopayRow[]): CopayRow[];
