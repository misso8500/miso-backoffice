export type RfidSettings = { totalDays: number | null; totalHours: number | null; pattern: 'weekdays' | 'monSat' | 'custom'; dates: string[]; notes: string };
export type RfidRecord = { checked: boolean; note: string; updatedAt?: string; updatedBy?: string; tags?: Omit<import('./rfid-review.mjs').Snapshot,'file'>[] };
export type RfidDocument = { reviews?:import("./rfid-review.mjs").Review[]; version: number; settings: RfidSettings; records: Record<string, RfidRecord> };
export type RfidRecipient = { schedule?:import("./service-calendar.mjs").ScheduleEntry[]; careNumber?:string; id: string; name: string; identityLabel: string; careGrade?: string; reductionType?: string; serviceStartDate: string; serviceEndDate: string; selected: boolean; enabled: boolean; document: RfidDocument };
export function emptyRfidSettings(): RfidSettings;
export function rfidMonthDates(month: string): string[];
export function rfidScheduled(date: string, settings: RfidSettings, recipient: {serviceStartDate: string; serviceEndDate: string}): boolean;
