export type InboxFilterField = 'subject' | 'sender';
export function filterDescription(filter: { field: InboxFilterField; pattern: string }): string;
export function ruleBadge(description: string | null): string;
export function suggestRule(items: { kind: 'mail' | 'notice'; sender: string; subject: string }[]): { field: InboxFilterField; pattern: string };
