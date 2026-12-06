// Form state, validation lists and formatting helpers for the recipient and employment contract directories.
import { createEmptyWorkCondition, type EmploymentConditionFormTerm } from '../EmploymentConditionsEditor';
import { getEmploymentContractStatus, formatEmploymentPeriod } from './employment-contracts';
import { type ContractRestoreType, type EmploymentContract, type Recipient } from '../types';

export type RecipientFormState = {
  name: string;
  operationalName: string;
  birthDate: string;
  longTermCareNumber: string;
  careGrade: string;
  phone: string;
  address: string;
  representativeName: string;
  representativeRelation: string;
  representativePhone: string;
  serviceType: "방문" | "가족";
  reductionType: "일반" | "감경" | "기초";
  relatedPeople: string;
  serviceStartDate: string;
  serviceEndDate: string;
  contractRegisteredDate: string;
  contractExpiredDate: string;
};

export const emptyRecipientForm: RecipientFormState = {
  name: "",
  operationalName: "",
  birthDate: "",
  longTermCareNumber: "",
  careGrade: "3등급",
  phone: "",
  address: "",
  representativeName: "",
  representativeRelation: "",
  representativePhone: "",
  serviceType: "방문",
  reductionType: "일반",
  relatedPeople: "",
  serviceStartDate: "",
  serviceEndDate: "",
  contractRegisteredDate: "",
  contractExpiredDate: ""
};

export type RestoreFormState = {
  restoreType: ContractRestoreType;
  documentsConfirmed: boolean;
  serviceStartDate: string;
  serviceEndDate: string;
  contractRegisteredDate: string;
  contractExpiredDate: string;
  memo: string;
};

export type EmploymentContractFormState = {
  contractStartDate: string;
  contractEndDate: string;
  workerName: string;
  residentRegistrationNumber: string;
  workerPhone: string;
  primaryBank: string;
  bankAccountNumber: string;
  monthlyTravelAllowance: string;
  terms: EmploymentContractTermFormState[];
};

export type EmploymentContractTermFormState = EmploymentConditionFormTerm;

export const createEmptyEmploymentTerm = (): EmploymentContractTermFormState => {
  const id = `employment-term-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return { id, wageType: "시급", wageAmount: "", nonTaxableMealAllowance: "0",
    nonTaxableVehicleAllowance: "0", otherNonTaxablePay: "0", condition: createEmptyWorkCondition(id) };
};

export const emptyEmploymentContractForm: EmploymentContractFormState = {
  contractStartDate: "",
  contractEndDate: "",
  workerName: "",
  residentRegistrationNumber: "",
  workerPhone: "",
  primaryBank: "",
  bankAccountNumber: "",
  monthlyTravelAllowance: "0",
  terms: [createEmptyEmploymentTerm()]
};

export const requiredFormFields: Array<{ key: keyof RecipientFormState; label: string }> = [
  { key: "name", label: "수급자 이름" },
  { key: "birthDate", label: "생년월일" },
  { key: "longTermCareNumber", label: "장기요양인정번호" },
  { key: "careGrade", label: "장기요양등급" },
  { key: "address", label: "수급자 주소" },
  { key: "representativeName", label: "대표 연락자 이름" },
  { key: "representativeRelation", label: "대표 연락자 관계" },
  { key: "representativePhone", label: "대표 연락자 연락처" },
  { key: "serviceStartDate", label: "장기요양이용계약 시작일" },
  { key: "serviceEndDate", label: "장기요양이용계약 만료일" }
];

export const requiredEmploymentContractFields: Array<{
  key: keyof EmploymentContractFormState;
  label: string;
}> = [
  { key: "contractStartDate", label: "계약 시작일" },
  { key: "contractEndDate", label: "계약 종료일" },
  { key: "workerName", label: "근로자 이름" },
  { key: "residentRegistrationNumber", label: "주민번호" },
  { key: "workerPhone", label: "전화번호" },
  { key: "primaryBank", label: "주거래 은행" },
  { key: "bankAccountNumber", label: "계좌번호" }
];

export const createRecipientId = () => {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `recipient-${Date.now()}`;
};

export const createEmploymentContractId = () => {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `employment-contract-${Date.now()}`;
};

export const formatResidentNumberInput = (value: string) => {
  const digits = value.replace(/\D/g, "").slice(0, 13);

  if (digits.length <= 6) {
    return digits;
  }

  return `${digits.slice(0, 6)}-${digits.slice(6)}`;
};

export const formatBankAccountNumberInput = (value: string) =>
  value.replace(/[^\d-]/g, "").replace(/-{2,}/g, "-").slice(0, 32);

export const maskResidentNumber = (value: string) => {
  const formatted = formatResidentNumberInput(value);
  return formatted.length > 8 ? `${formatted.slice(0, 8)}${"*".repeat(formatted.length - 8)}` : formatted;
};

export const deriveBirthDateFromResidentNumber = (residentRegistrationNumber: string) => {
  const digits = residentRegistrationNumber.replace(/\D/g, "");

  if (digits.length < 7) {
    return null;
  }

  const yearPart = Number(digits.slice(0, 2));
  const monthPart = Number(digits.slice(2, 4));
  const dayPart = Number(digits.slice(4, 6));
  const centuryCode = digits[6];
  const century =
    centuryCode === "9" || centuryCode === "0"
      ? 1800
      : centuryCode === "1" || centuryCode === "2" || centuryCode === "5" || centuryCode === "6"
        ? 1900
        : centuryCode === "3" || centuryCode === "4" || centuryCode === "7" || centuryCode === "8"
          ? 2000
          : null;

  if (!century) {
    return null;
  }

  const birthDate = new Date(century + yearPart, monthPart - 1, dayPart);

  if (
    birthDate.getFullYear() !== century + yearPart ||
    birthDate.getMonth() !== monthPart - 1 ||
    birthDate.getDate() !== dayPart
  ) {
    return null;
  }

  return [
    birthDate.getFullYear(),
    String(birthDate.getMonth() + 1).padStart(2, "0"),
    String(birthDate.getDate()).padStart(2, "0")
  ].join("-");
};

export const calculateAgeFromBirthDate = (birthDate: string) => {
  const parsedBirthDate = new Date(`${birthDate}T00:00:00`);

  if (Number.isNaN(parsedBirthDate.getTime())) {
    return null;
  }

  const today = new Date();
  let age = today.getFullYear() - parsedBirthDate.getFullYear();
  const hasBirthdayPassedThisYear =
    today.getMonth() > parsedBirthDate.getMonth() ||
    (today.getMonth() === parsedBirthDate.getMonth() &&
      today.getDate() >= parsedBirthDate.getDate());

  if (!hasBirthdayPassedThisYear) {
    age -= 1;
  }

  return age >= 0 ? age : null;
};

export const getEmploymentBirthDate = (contract: EmploymentContract) =>
  deriveBirthDateFromResidentNumber(contract.residentRegistrationNumber) ?? contract.workerBirthDate;

export const formatEmploymentAge = (contract: EmploymentContract) => {
  const birthDate = getEmploymentBirthDate(contract);
  const age = calculateAgeFromBirthDate(birthDate);
  return age === null ? undefined : `만 ${age}세`;
};

export const employmentContractDetailSections: Array<{
  title: string;
  fields: Array<{ label: string; value: (contract: EmploymentContract) => string | undefined }>;
}> = [
  {
    title: "개인정보",
    fields: [
      { label: "근로자 이름", value: (contract) => contract.workerName },
      { label: "주민번호", value: (contract) => contract.residentRegistrationNumber },
      { label: "생년월일", value: (contract) => getEmploymentBirthDate(contract) },
      { label: "나이", value: (contract) => formatEmploymentAge(contract) },
      { label: "전화번호", value: (contract) => contract.workerPhone },
      { label: "주거래 은행", value: (contract) => contract.primaryBank },
      { label: "계좌번호", value: (contract) => contract.bankAccountNumber }
    ]
  },
  {
    title: "계약 정보",
    fields: [
      { label: "계약 기간", value: formatEmploymentPeriod },
      {
        label: "계약 조건",
        value: (contract) => formatContractTerms(contract)
      }
    ]
  },
  {
    title: "시스템 정보",
    fields: [
      { label: "유효 상태", value: (contract) => getEmploymentContractStatus(contract).label },
      { label: "메모", value: (contract) => contract.memo },
      { label: "내부 ID", value: (contract) => contract.id },
      { label: "생성일시", value: (contract) => contract.createdAt },
      { label: "수정일시", value: (contract) => contract.updatedAt }
    ]
  }
];

export const formatCurrency = (value: number) => `${value.toLocaleString("ko-KR")}원`;

export const formatContractTerms = (contract: EmploymentContract) => {
  if (contract.isDraft && !contract.wageAmount && !contract.contractTerms.some((term) => term.wageAmount)) return "임금·근무 조건 미입력";
  const terms =
    contract.contractTerms.length > 0
      ? contract.contractTerms
      : [
          {
            wageType: contract.wageType as "월급" | "시급",
            wageAmount: contract.wageAmount,
            nonTaxableMealAllowance: contract.nonTaxableMealAllowance,
            nonTaxableVehicleAllowance: contract.nonTaxableVehicleAllowance,
            otherNonTaxablePay: contract.taxableExtraPay
          }
        ];

  return terms
    .map(
      (term, index) =>
        `${index + 1}. ${term.wageType} ${formatCurrency(term.wageAmount)} · 식대 ${formatCurrency(
          term.nonTaxableMealAllowance
        )} · 차량 ${formatCurrency(term.nonTaxableVehicleAllowance)} · 기타 ${formatCurrency(
          term.otherNonTaxablePay
        )}`
    )
    .join("\n");
};

export const isRecipientEnabled = (recipient: Recipient) => recipient.enabled !== false;

export type RecipientStatus = "정보입력중" | "급여시작" | "급여제공중" | "급여갱신필요" | "계약종료예정" | "계약종료";


export const limitDateYear = (value: string) => {
  const match = value.match(/^(\d{4})\d*(-.*)?$/);
  return match ? `${match[1]}${match[2] ?? ""}` : value;
};

export const dateInputLimits = { min: "1000-01-01", max: "9999-12-31" } as const;
