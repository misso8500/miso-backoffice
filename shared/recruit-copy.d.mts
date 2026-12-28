export type RecruitProfile = { days: string; hours: string; wage: number | null; transport: string; requirements: string; contact: string; note: string };
export type RecruitFacts = { region: string; ageBand: string; grade: string; days: string; hours: string; wage: number | null; transport: string; requirements: string; contact: string; note: string };
export function regionOf(address: string): string;
export function recruitFacts(recipient: { address?: string; birthDate?: string; careGrade?: string }, profile: Partial<RecruitProfile> | null, today: string): RecruitFacts;
export const GOYONG24_FIELDS: [string, (f: RecruitFacts) => string][];
export function goyong24Fields(facts: RecruitFacts): { label: string; value: string }[];
export function daangnText(facts: RecruitFacts): string;
export function hiredAfter(copyDays: string[], transfers: { start: string; worker: string }[]): { worker: string; firstDate: string } | null;
export function recruitRunStart(copyDays: string[]): string | null;
