import PhoneInput from './PhoneInput';
import { formatPhoneNumberInput } from './lib/phone-input';
import DateInput from './DateInput';
import { AlertTriangle, ArrowLeft, Save, X } from 'lucide-react';
import { type RecipientFormState, dateInputLimits } from './lib/directory-forms';
import type { FormEvent, RefObject } from 'react';
import type { Recipient } from './types';
import type { CopayRecipientRequest } from './lib/copay-recipient';

type RecipientFormPanelProps = {
  closeCreatePanel: () => void;
  copayRecipientOrigin: CopayRecipientRequest | null;
  editingRecipientId: string | null;
  formErrorMessage: string | null;
  formErrorRef: RefObject<HTMLDivElement | null>;
  formState: RecipientFormState;
  handleCreateRecipient: (event?: FormEvent<HTMLFormElement>, saveAsDraft?: boolean) => Promise<void>;
  isSaving: boolean;
  recipients: Recipient[];
  updateFormField: (field: keyof RecipientFormState, value: string) => void;
};

// 수급자 신규 등록·수정 패널.
// Moved out of App.tsx unchanged; App still owns the state and passes it in.
export default function RecipientFormPanel({ closeCreatePanel, copayRecipientOrigin, editingRecipientId, formErrorMessage, formErrorRef, formState, handleCreateRecipient, isSaving, recipients, updateFormField }: RecipientFormPanelProps) {
  return (
        <div className="detail-backdrop" role="presentation" onClick={event=>{if(event.target===event.currentTarget)(closeCreatePanel)();}}>
          <article className="detail-panel" aria-label={editingRecipientId ? "수급자 정보 수정" : "수급자 등록"}>
            <div className="detail-header">
              <button type="button" className="back-button" onClick={closeCreatePanel}>
                <ArrowLeft size={17} />
                목록으로
              </button>
              <button type="button" className="icon-button" onClick={closeCreatePanel}>
                <X size={20} />
                <span className="sr-only">닫기</span>
              </button>
            </div>

            <form className="recipient-form" noValidate onSubmit={handleCreateRecipient}>
              <div className="form-heading">
                <span className="eyebrow">{editingRecipientId ? "Edit recipient" : "New recipient"}</span>
                <h2>{editingRecipientId ? "수급자 정보 수정" : "수급자 등록"}</h2>
              </div>
              {copayRecipientOrigin && <p className="condition-review">{copayRecipientOrigin.month} 종합현황 · {copayRecipientOrigin.name} · 본인부담율 {copayRecipientOrigin.rate}에서 이동했습니다. 이름·등급·인정번호 등 원본에 있는 정보만 가져오며, 없는 항목과 감경 구분은 직접 확인해 주세요. 저장하면 이 종합현황 행과 연결합니다.</p>}

              {recipients.find((recipient) => recipient.id === editingRecipientId)?.isDraft && (
                <p className="condition-review">정보 입력 중인 수급자입니다. 입력한 내용 임시 저장으로 나누어 저장할 수 있으며, 필수 정보를 채운 뒤 상세 정보 등록 완료를 눌러 주세요.</p>
              )}


              <section className="form-section" aria-labelledby="basic-form-title">
                <h3 id="basic-form-title">기본 정보</h3>
                <div className="form-grid">
                  <label>
                    <span>수급자 이름</span>
                    <input
                      value={formState.name}
                      onChange={(event) => updateFormField("name", event.target.value)}
                      required
                    />
                  </label>
                  <label>
                    <span>업무식별명</span>
                    <input
                      value={formState.operationalName}
                      onChange={(event) => updateFormField("operationalName", event.target.value)}
                      placeholder="정성춘/3/함평군/파킨슨"
                    />
                  </label>
                  <label>
                    <span>생년월일</span>
                    <DateInput
                      {...dateInputLimits}
                      value={formState.birthDate}
                      onChange={(event) => updateFormField("birthDate", event.target.value)}
                      required />
                  </label>
                  <label>
                    <span>장기요양인정번호</span>
                    <input
                      value={formState.longTermCareNumber}
                      onChange={(event) =>
                        updateFormField("longTermCareNumber", event.target.value)
                      }
                      required
                    />
                  </label>
                  <label>
                    <span>장기요양등급</span>
                    <select
                      value={formState.careGrade}
                      onChange={(event) => updateFormField("careGrade", event.target.value)}
                      required
                    >
                      <option value="">등급 선택 / 미등록</option>
                      <option>1등급</option>
                      <option>2등급</option>
                      <option>3등급</option>
                      <option>4등급</option>
                      <option>5등급</option>
                      <option>인지지원등급</option>
                    </select>
                  </label>
                  <label>
                    <span>수급자 연락처</span>
                    <PhoneInput
                      value={formState.phone}
                      onChange={(event) =>
                        updateFormField("phone", formatPhoneNumberInput(event.target.value))
                      }
                    />
                  </label>
                  <label className="wide-field">
                    <span>수급자 주소</span>
                    <input
                      value={formState.address}
                      onChange={(event) => updateFormField("address", event.target.value)}
                      required
                    />
                  </label>
                </div>
              </section>

              <section className="form-section" aria-labelledby="representative-form-title">
                <h3 id="representative-form-title">대표 연락자</h3>
                <div className="form-grid">
                  <label>
                    <span>이름</span>
                    <input
                      value={formState.representativeName}
                      onChange={(event) =>
                        updateFormField("representativeName", event.target.value)
                      }
                      required
                    />
                  </label>
                  <label>
                    <span>관계</span>
                    <input
                      value={formState.representativeRelation}
                      onChange={(event) =>
                        updateFormField("representativeRelation", event.target.value)
                      }
                      required
                    />
                  </label>
                  <label>
                    <span>연락처</span>
                    <PhoneInput
                      value={formState.representativePhone}
                      onChange={(event) =>
                        updateFormField(
                          "representativePhone",
                          formatPhoneNumberInput(event.target.value)
                        )
                      }
                      required
                    />
                  </label>
                </div>
              </section>

              <section className="form-section" aria-labelledby="contract-form-title">
                <h3 id="contract-form-title">장기요양이용계약</h3>
                <div className="form-grid">
                  <label>
                    <span>서비스 구분</span>
                    <select value={formState.serviceType} onChange={(event) => updateFormField("serviceType", event.target.value as RecipientFormState["serviceType"])}>
                      <option>방문</option>
                      <option>가족</option>
                    </select>
                  </label>
                  <label>
                    <span>감경여부</span>
                    <select value={formState.reductionType} onChange={(event) => updateFormField("reductionType", event.target.value as RecipientFormState["reductionType"])}>
                      <option>일반</option>
                      <option>감경</option>
                      <option>기초</option>
                    </select>
                  </label>
                  <p className="wide-field condition-review">병력·건강 메모와 구인조건은 수급자 상세의 ‘계획 작성·변경’에서 수정합니다. 적용일과 사유를 함께 남겨 이전 내용을 보관합니다.</p>
                  <label className="wide-field">
                    <span>수급자 관련 지인</span>
                    <textarea value={formState.relatedPeople} onChange={(event) => updateFormField("relatedPeople", event.target.value)} placeholder="예: 홍길동(이웃) 010-0000-0000" />
                  </label>
                  <label>
                    <span>장기요양이용계약 시작일</span>
                    <DateInput
                      {...dateInputLimits}
                      value={formState.serviceStartDate}
                      onChange={(event) => updateFormField("serviceStartDate", event.target.value)}
                      required />
                  </label>
                  <label>
                    <span>장기요양이용계약 만료일</span>
                    <DateInput
                      {...dateInputLimits}
                      value={formState.serviceEndDate}
                      onChange={(event) => updateFormField("serviceEndDate", event.target.value)}
                      required />
                  </label>
                </div>
              </section>

              {formErrorMessage && <div ref={formErrorRef} tabIndex={-1} className="form-error" role="alert"><AlertTriangle size={18} />{formErrorMessage}</div>}
              <div className="form-actions">
                <button type="button" className="secondary-button" onClick={closeCreatePanel}>
                  취소
                </button>
                {(!editingRecipientId || recipients.find((recipient) => recipient.id === editingRecipientId)?.isDraft) && (
                  <button type="button" className="secondary-button" disabled={isSaving}
                    onClick={() => void handleCreateRecipient(undefined, true)}><Save size={16} /> 입력한 내용 임시 저장</button>
                )}
                <button type="submit" className="primary-button" disabled={isSaving}>
                  <Save size={18} />
                  {isSaving ? "저장 중" : recipients.find((recipient) => recipient.id === editingRecipientId)?.isDraft ? "상세 정보 등록 완료" : editingRecipientId ? "수정 저장" : "저장"}
                </button>
              </div>
            </form>
          </article>
        </div>
  );
}
