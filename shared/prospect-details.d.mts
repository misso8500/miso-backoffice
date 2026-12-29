export type ProspectDocumentKind='application'|'customerIdentity'|'guardianIdentity'|'agentIdentity'|'certificate'|'carePlanUse'|'contract'|'privacyConsent'|'assessment'|'servicePlan';
export const prospectDocumentKinds:Record<ProspectDocumentKind,string>;
export function formatResidentNumber(value:string):string;
export function maskResidentNumber(value:string):string;
