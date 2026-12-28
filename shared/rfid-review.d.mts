export type Snapshot={from:number;to:number;start:number|null;end:number|null;worker:string;kind:string;line:number;file:string;edited?:boolean}
export type Review={before:Snapshot;reason:string;createdAt:string;createdBy:string;completion?:{after:Snapshot;note:string;updatedAt:string;updatedBy:string}}
export function checkRfid(row:Omit<Snapshot,'file'>):string
export function blockingRfid(row:Omit<Snapshot,'file'>&{planned?:boolean}):boolean
export function sameTransfer(a:Omit<Snapshot,'file'>,b:Omit<Snapshot,'file'>):boolean
