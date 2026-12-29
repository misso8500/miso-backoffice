export const prospectDocumentKinds={application:'장기요양신청서',customerIdentity:'고객 신분증',guardianIdentity:'보호자 신분증',agentIdentity:'대리인 신분증',certificate:'장기요양인정서',carePlanUse:'개인별장기요양이용계획서',contract:'장기요양급여 계약서',privacyConsent:'개인정보 수집·이용 동의서',assessment:'욕구사정·초기 평가지',servicePlan:'급여제공계획서',welfareEquipment:'복지용구 급여확인서',delegation:'위임장'};
export function formatResidentNumber(value){const digits=value.replace(/\D/g,'').slice(0,13);return digits.length<=6?digits:digits.slice(0,6)+'-'+digits.slice(6);}
export function maskResidentNumber(value){return value?value.slice(0,6)+'-*******':'미등록';}
