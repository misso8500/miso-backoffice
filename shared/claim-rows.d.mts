export type Claim = {number:string;name:string;worker:string;date:string;count:number;minutes:number|null};
export function claimRows(month:string,rows:unknown[]):Claim[];
