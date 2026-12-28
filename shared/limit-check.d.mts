import type {ResolvedRates} from './care-rates.mjs';
export type LimitEntry = { date?: string; start: string; end: string; worker?: string; kind?: string };
export type LimitStatus = { amount: number | null; limit: number | null; over: boolean | null; partialAmount?: number; ratio: number | null; notes: string[] };
export function isVisitCare(kind: unknown): boolean;
export function planAmount(entries: LimitEntry[], rates: Pick<ResolvedRates, 'visit'>): { amount: number; visits: number; under30: number; invalid: number; family: number; unknownBands: number[] };
export function limitStatus(input: { grade: unknown; entries: LimitEntry[]; year: number | string; rates: ResolvedRates }): LimitStatus;
