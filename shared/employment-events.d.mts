export type EmploymentEvent = { name: string; birth: string; kind: 'hire' | 'leave'; date: string };
export const nameKey: (name: string) => string;
export const birthKey: (birth: unknown) => string;
export const personKey: (name: string, birth?: string) => string;
export function employmentEvents(contracts: { name: string; birth?: string; start: string; end?: string | null }[]): EmploymentEvent[];
export function monthEvents(events: EmploymentEvent[], month: string): Map<string, ('hire' | 'leave')[]>;
