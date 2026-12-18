import {useState} from 'react';
import { formatPhoneNumberInput } from './lib/phone-input';
import DateInput from './DateInput';
import EmploymentConditionsEditor from './EmploymentConditionsEditor';
import { formatEmploymentPeriod } from './lib/employment-contracts';
import { AlertTriangle, Save, X } from 'lucide-react';
import { formatResidentNumberInput, formatBankAccountNumberInput, deriveBirthDateFromResidentNumber, calculateAgeFromBirthDate, limitDateYear, dateInputLimits } from './lib/directory-forms';
import type { Dispatch, FormEvent, SetStateAction } from 'react';
import type { EmploymentContract, EmploymentWorkCondition, Recipient } from './types';
import type { StaffProfile } from './lib/staff-directory';
import type { EmploymentContractFormState, EmploymentContractTermFormState } from './lib/directory-forms';

type EmploymentContractFormPanelProps = {
  embedded?: boolean;
  addEmploymentTerm: () => void;
  closeEmploymentCreatePanel: () => void;
  employmentFormErrorMessage: string | null;
  employmentFormState: EmploymentContractFormState;
  employmentRenewalSource: EmploymentContract | null;
  handleCreateEmploymentContract: (event?: FormEvent<HTMLFormElement>, saveAsDraft?: boolean) => Promise<void>;
  includeWorkConditions: boolean;
  isEditingEmploymentContract: boolean;
  isEmploymentSaving: boolean;
  recipients: Recipient[];
  removeEmploymentTerm: (termId: string) => void;
  serviceConditionMode: boolean;
  setIncludeWorkConditions: Dispatch<SetStateAction<boolean>>;
  setShowContractIdentity: Dispatch<SetStateAction<boolean>>;
  showContractIdentity: boolean;
  staffContractSource: StaffProfile | null;
  updateEmploymentCondition: (id: string, patch: Partial<EmploymentWorkCondition>) => void;
  updateEmploymentFormField: (field: keyof EmploymentContractFormState, value: string) => void;
  updateEmploymentTermField: (termId: string, field: keyof Omit<EmploymentContractTermFormState, 'id' | 'condition'>, value: string) => void;
};

// 근로계약 신규 등록·갱신·수정 패널.
// Switching modes keeps the same form state, including any detailed fields already entered.
export default function EmploymentContractFormPanel({ embedded, addEmploymentTerm, closeEmploymentCreatePanel, employmentFormErrorMessage, employmentFormState, employmentRenewalSource, handleCreateEmploymentContract, includeWorkConditions, isEditingEmploymentContract, isEmploymentSaving, recipients, removeEmploymentTerm, serviceConditionMode, setIncludeWorkConditions, setShowContractIdentity, showContractIdentity, staffContractSource, updateEmploymentCondition, updateEmploymentFormField, updateEmploymentTermField }: EmploymentContractFormPanelProps) {
  const [simple,setSimple]=useState(Boolean(embedded&&!employmentRenewalSource));
  return (
        <div className="detail-backdrop directory-side-backdrop" role="presentation" onClick={event=>{if(event.target===event.currentTarget)(closeEmploymentCreatePanel)();}}>
          <article className="recipient-overview-dialog directory-side-panel" aria-label={isEditingEmploymentContract ? "근로계약 수정" : employmentRenewalSource ? "추가/갱신계약 작성" : "근로계약 등록"}>
            <header className="recipient-overview-header">
              <div><small>{serviceConditionMode ? "서비스 매칭" : "근로계약서"}</small>
                <h2>{isEditingEmploymentContract ? "근로계약 수정" : employmentRenewalSource ? "추가/갱신계약 작성" : "근로계약 등록"}</h2></div>
              <button type="button" className="icon-button" onClick={closeEmploymentCreatePanel} aria-label="닫기"><X size={20} /></button>
            </header>
            <form className="staff-overview-form directory-contract-form" noValidate={simple} onSubmit={event=>void handleCreateEmploymentContract(event,simple)}>
              <div className="recipient-overview-body">
              {embedded&&!employmentRenewalSource&&<div className="contract-mode">
                <button type="button" aria-pressed={simple} onClick={()=>setSimple(true)}>간편 입력</button>
                <button type="button" aria-pressed={!simple} onClick={()=>setSimple(false)}>전체 입력</button>
                <small>{simple?'이름만 필수입니다. 전체 입력에서 작성한 내용도 함께 임시 저장됩니다.':'정식 등록에 필요한 정보와 근무조건을 입력하세요.'}</small>
              </div>}
              {employmentRenewalSource?.isDraft && <p className="condition-review">정보 입력 중인 계약입니다. 임시 저장으로 나누어 보완하고, 필수 정보와 근무 조건을 채운 뒤 상세 정보 등록 완료를 눌러 주세요.</p>}

              {employmentRenewalSource && (
                <p>{employmentRenewalSource.workerName}님의 {formatEmploymentPeriod(employmentRenewalSource)} 계약 정보를 불러왔습니다.
                  {isEditingEmploymentContract ? employmentRenewalSource.isDraft ? "아는 만큼 입력한 뒤 임시 저장할 수 있습니다." : "내용을 수정한 뒤 저장하세요." : "내용을 확인하고 새 계약 기간을 입력하세요."}</p>
              )}

              {employmentFormErrorMessage && (
                <div className="form-error" role="alert">
                  <AlertTriangle size={18} />
                  {employmentFormErrorMessage}
                </div>
              )}

              {serviceConditionMode && <button type="button" className="secondary-button" aria-expanded={showContractIdentity}
                onClick={() => setShowContractIdentity(value => !value)}>{showContractIdentity ? '근로자 정보 접기' : '근로자 정보 보기'}</button>}
              <section className="form-section recipient-overview-card" hidden={serviceConditionMode && !showContractIdentity} aria-labelledby="worker-form-title">
                <h3 id="worker-form-title">근로자 정보</h3>
                <div className="form-grid">
                  <label>
                    <span>근로자 이름</span>
                    <input
                      value={employmentFormState.workerName}
                      onChange={(event) =>
                        updateEmploymentFormField("workerName", event.target.value)
                      }
                      required
                    />
                  </label>
                  <label>
                    <span>연락처{simple?' (선택)':''}</span>
                    <input
                      value={employmentFormState.workerPhone}
                      onChange={(event) =>
                        updateEmploymentFormField(
                          "workerPhone",
                          formatPhoneNumberInput(event.target.value)
                        )
                      }
                      required={!simple}
                    />
                  </label>
                  {!simple&&<>
                  <label className="wide-field">
                    <span>주민번호</span>
                    <input
                      value={employmentFormState.residentRegistrationNumber}
                      onChange={(event) =>
                        updateEmploymentFormField(
                          "residentRegistrationNumber",
                          formatResidentNumberInput(event.target.value)
                        )
                      }
                      required
                    />
                  </label>
                  <div className="computed-field-row">
                    <div>
                      <span>생년월일</span>
                      <strong>
                        {deriveBirthDateFromResidentNumber(
                          employmentFormState.residentRegistrationNumber
                        ) || staffContractSource?.birth || employmentRenewalSource?.workerBirthDate || "자동계산"}
                      </strong>
                    </div>
                    <div>
                      <span>나이</span>
                      <strong>
                        {(() => {
                          const birthDate = deriveBirthDateFromResidentNumber(
                            employmentFormState.residentRegistrationNumber
                          ) || staffContractSource?.birth || employmentRenewalSource?.workerBirthDate;
                          const age = birthDate ? calculateAgeFromBirthDate(birthDate) : null;
                          return age === null ? "자동계산" : `만 ${age}세`;
                        })()}
                      </strong>
                    </div>
                  </div>
                  <label>
                    <span>주거래 은행</span>
                    <input
                      value={employmentFormState.primaryBank}
                      onChange={(event) =>
                        updateEmploymentFormField("primaryBank", event.target.value)
                      }
                      required
                    />
                  </label>
                  <label>
                    <span>계좌번호</span>
                    <input
                      value={employmentFormState.bankAccountNumber}
                      onChange={(event) =>
                        updateEmploymentFormField(
                          "bankAccountNumber",
                          formatBankAccountNumberInput(event.target.value)
                        )
                      }
                      required
                    />
                  </label>
                  </>}
                </div>
              </section>

              <section className="form-section recipient-overview-card" aria-labelledby="employment-period-title">
                <h3 id="employment-period-title">계약 기간{simple?" (선택)":""}</h3>
                <div className="form-grid">
                  <label><span>계약 시작일</span>
                    <DateInput {...dateInputLimits} required={!simple} value={employmentFormState.contractStartDate}
                      onChange={(event) => updateEmploymentFormField("contractStartDate", limitDateYear(event.target.value))} />
                  </label>
                  <label><span>계약 종료일</span>
                    <DateInput {...dateInputLimits} min={employmentFormState.contractStartDate || dateInputLimits.min}
                      required={!simple} value={employmentFormState.contractEndDate}
                      onChange={(event) => updateEmploymentFormField("contractEndDate", limitDateYear(event.target.value))} />
                  </label>
                </div>
                {employmentFormState.contractStartDate && employmentFormState.contractEndDate &&
                  <p>{formatEmploymentPeriod(employmentFormState)}</p>}
              </section>

              {!simple&&<EmploymentConditionsEditor detailed={includeWorkConditions} onEnable={() => setIncludeWorkConditions(true)}
                terms={employmentFormState.terms} recipients={recipients}
                startDate={employmentFormState.contractStartDate} endDate={employmentFormState.contractEndDate}
                monthlyTravelAllowance={employmentFormState.monthlyTravelAllowance}
                onTravelChange={(value) => updateEmploymentFormField("monthlyTravelAllowance", value)}
                onAdd={addEmploymentTerm} onRemove={removeEmploymentTerm}
                onTermChange={updateEmploymentTermField} onConditionChange={updateEmploymentCondition} />}

              </div>
              <div className="form-actions recipient-overview-save-host staff-overview-footer">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={closeEmploymentCreatePanel}
                >
                  취소
                </button>
                {!simple&&(!isEditingEmploymentContract || employmentRenewalSource?.isDraft) && (
                  <button type="button" className="secondary-button" disabled={isEmploymentSaving}
                    onClick={() => void handleCreateEmploymentContract(undefined, true)}><Save size={16} /> 입력한 내용 임시 저장</button>
                )}
                <button type="submit" className="primary-button" disabled={isEmploymentSaving}>
                  <Save size={18} />
                  {isEmploymentSaving ? "저장 중" : simple ? "임시 저장" : employmentRenewalSource?.isDraft ? "상세 정보 등록 완료" : "저장"}
                </button>
              </div>
            </form>
          </article>
        </div>
  );
}
