import {setServiceMonth} from './lib/service-month';
import {useDirectoryReturn} from './lib/use-directory-dialog';
import DirectorySearch from './DirectorySearch';
import RecipientOwners,{socialWorkers} from './RecipientOwners';
import {recipientLabels} from '../shared/recipient-labels.mjs';
import {MonthNavigation,type MonthJump} from './lib/month-jump';
import { directoryCache, directoryFreshnessMs } from './lib/work-cache';
import { loadStaffProfiles, saveStaffProfile, staffDirectoryEntries, type StaffProfile } from './lib/staff-directory';
import {recurrenceToday} from '../shared/work-recurrence.mjs';
import {getRecipientStatus,servicePriority,renewalLabel} from '../shared/recipient-directory.mjs';
import {formatPhoneNumberInput} from './lib/phone-input';
import {compareRecipients,loadRecipientSort,saveRecipientSort,recipientSortFields,type RecipientSortField} from './lib/recipient-sort';
import RecipientBasicInfoEditor from './RecipientBasicInfoEditor';
import RecipientOverviewPanel from './RecipientOverviewPanel';
import './RecipientDirectory.css';
import WorkOperationStatus from './WorkOperationStatus';
import './NavigationTabs.css';
import PageHeading from './PageHeading';
import ScreenGuide from './ScreenGuide';
import LocationBar from './LocationBar';
import { isViewId, navGroups, viewTitles, type NavGroup, type ViewId } from './lib/navigation';
import { useViewHistory, viewFromSearch } from './lib/view-history';
import { loadInboxSummary } from './lib/inbox';
import CopayRecipientPicker from './CopayRecipientPicker';
import { copayRecipientPrefill, type CopayRecipientRequest } from './lib/copay-recipient';
import {summarizePlan} from './lib/recipient-plan-summary';
import './dev-sidebar.css';
import './dev-workspace.css';
import SidebarGroup, { TopNavigationContext } from './SidebarGroup';
import MobileTabBar from './MobileTabBar';
import './TopNavigation.css';
import RecipientPlanPanel from "./RecipientPlanPanel";
import RecipientList, { type RecipientView } from "./RecipientList";
import QuickRegister from './QuickRegister';
import { dateInputError } from "./lib/date-input";
import DateInput from "./DateInput";
import BasicEntryGrid from "./BasicEntryGrid";
import EmploymentConditionsDetails from "./EmploymentConditionsDetails";
import { createEmptyWorkCondition } from "./EmploymentConditionsEditor";
import type { AuthUser } from "./auth";
import EmploymentContractAttachments from "./EmploymentContractAttachments";
import { getMatchingSummary, getEmploymentContractStatus, getEmploymentCurrentYear, getWorkerKey, groupEmploymentContracts, compareEmploymentContracts, formatEmploymentPeriod, isValidEmploymentPeriod } from "./lib/employment-contracts";
import RecipientDocuments from "./RecipientDocuments";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useRef,
  lazy,
  Suspense,
  type SetStateAction,
  type FormEvent
} from "react";
import {
  AlertTriangle,
  Briefcase,
  ChevronRight,
  Database,
  PanelLeft,
  PanelTop,
  Calculator,
  GraduationCap,
  ListChecks,
  ListOrdered,
  Table2,
  ClipboardCheck,
  Palette,
  Landmark,
  Printer,
  StickyNote,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  FileX2,
  Link2,
  Car,
  Trash2,
  UserRound,
  Users,
  Wallet,
  X,
  BookOpen,
  Inbox as InboxIcon,
} from "lucide-react";
import {
  createEmploymentContract,
  createRecipient,
  deleteRecipient,
  loadEmploymentContracts,
  loadBackofficeState,
  directoryChangedEvent,
  loadRecipients,
  requestJson,
  restoreRecipient,
  terminateContract,
  updateEmploymentContract,
  updateRecipient,
} from "./storage";
import type {
  BackofficeUser,
  EmploymentContract,
  EmploymentContractInput,
  EmploymentWorkCondition,
  Recipient,
  RecipientInput
} from "./types";
import ConfirmDialog from './ConfirmDialog';
import RecipientFormPanel from './RecipientFormPanel';
import EmploymentContractFormPanel from './EmploymentContractFormPanel';
import { type RecipientFormState, emptyRecipientForm, type RestoreFormState, type EmploymentContractFormState, type EmploymentContractTermFormState, createEmptyEmploymentTerm, emptyEmploymentContractForm, requiredFormFields, requiredEmploymentContractFields, createRecipientId, createEmploymentContractId, formatResidentNumberInput, formatBankAccountNumberInput, maskResidentNumber, deriveBirthDateFromResidentNumber, getEmploymentBirthDate, formatEmploymentAge, employmentContractDetailSections, formatCurrency, isRecipientEnabled, type RecipientStatus, limitDateYear, dateInputLimits } from './lib/directory-forms';

// Screens load on first visit so the first page only downloads what it shows.
const StaffDirectory = lazy(() => import('./StaffDirectory'));
const StaffServiceConnections = lazy(() => import('./StaffServiceConnections'));
const CarePlanImport = lazy(() => import('./CarePlanImport'));
const StaffCounseling = lazy(() => import('./StaffCounseling'));
const SignLedger = lazy(() => import('./SignLedger'));
const UserManual = lazy(() => import('./UserManual'));
const OperationsDashboard = lazy(() => import('./OperationsDashboard'));
const DocumentRegister = lazy(() => import('./DocumentRegister'));
const DevelopmentTickets = lazy(() => import('./DevelopmentTickets'));
const UserChecklist = lazy(() => import('./UserChecklist'));
const DesignGallery = lazy(() => import('./DesignGallery'));
const PayrollReconcile = lazy(() => import('./PayrollReconcile'));
const ClaimPrep = lazy(() => import('./ClaimPrep'));
const CareSettings = lazy(() => import('./CareSettings'));
const MemoSort = lazy(() => import('./MemoSort'));
const EvaluationAnalysis = lazy(() => import('./EvaluationAnalysis'));
const InstitutionResources = lazy(() => import('./InstitutionResources'));
const RecipientImport = lazy(() => import('./RecipientImport'));
const ProspectManagement = lazy(() => import('./ProspectManagement'));
const WorkVisits = lazy(() => import('./WorkVisits'));
const WorkRfid = lazy(() => import('./WorkRfid'));
const RfidCompareView = lazy(() => import('./RfidCompareView'));
const TodayDashboard=lazy(()=>import('./TodayDashboard'));
const TodayBoard=lazy(()=>import('./TodayBoard'));
const WorkHub = lazy(() => import('./WorkHub'));
const Inbox = lazy(() => import('./Inbox'));
const RecipientServiceMonth = lazy(() => import('./RecipientServiceMonth'));
const Payroll = lazy(() => import('./Payroll'));
const StaffTraining = lazy(() => import('./StaffTraining'));
const RecipientPeriodicChecks = lazy(() => import('./RecipientPeriodicChecks'));
const CopayManagement = lazy(() => import('./CopayManagement'));
const StaffRecords = lazy(() => import('./StaffRecords'));
const StaffYearRoster = lazy(() => import('./StaffYearRoster'));
const RecipientStatus = lazy(() => import('./RecipientStatus'));

const viewIcons: Record<ViewId, typeof ClipboardCheck> = {
  work: ClipboardCheck, signLedger: ClipboardCheck, inbox: InboxIcon, recipientServices: ClipboardCheck, staffServiceConnections: Link2, visits: Car, rfid: ClipboardCheck, rfidLegacy: ClipboardCheck, copay: Wallet,
  recipients: Users, quickRegister: ClipboardCheck, prospects: Users, periodicChecks: ClipboardCheck, recipientStatus: Table2,
  staffDirectory: Users, employmentContracts: Briefcase, records: ClipboardCheck, staffCounseling: ClipboardCheck, training: GraduationCap, staffYearRoster: ListChecks, payroll: Calculator,
  institution: Briefcase, evaluation: ListChecks, operationsDashboard: ListChecks, documentRegister: ListChecks, userManual: BookOpen, developmentTickets: ListOrdered, userChecklist: ClipboardCheck, designGallery: Palette, payrollReconcile: Calculator, claimPrep: Printer, careSettings: Landmark, memoSort: StickyNote,
};

function App({ authUser, onSignOut }: { authUser: AuthUser; onSignOut: () => Promise<void> }) {
  const [recordsDirty, setRecordsDirty] = useState(false);
  // 받은 연락: unsaved decision input, a save in progress, the menu badge, and the item a digest-mail link or 원래 연락 보기 points at.
  const [inboxDirty,setInboxDirty]=useState(false),[inboxBusy,setInboxBusy]=useState(false),[inboxUnreviewed,setInboxUnreviewed]=useState<number|null>(null);
  const [inboxItemId,setInboxItemId]=useState(()=>viewFromSearch(window.location.search,'recipients')==='inbox'?new URLSearchParams(window.location.search).get('item')||'':'');
  const [serviceDirty,setServiceDirty]=useState(false),[serviceBusy,setServiceBusy]=useState(false);
  const [payrollDirty, setPayrollDirty] = useState(false);
  const [payrollBusy, setPayrollBusy] = useState(false);
  const [trainingDirty,setTrainingDirty]=useState(false),[trainingBusy,setTrainingBusy]=useState(false);
  const [recipientStatusDirty,setRecipientStatusDirty]=useState(false);
  const [registerDirty,setRegisterDirty]=useState(false),[registerBusy,setRegisterBusy]=useState(false);
  const [periodicDirty,setPeriodicDirty]=useState(false),[periodicBusy,setPeriodicBusy]=useState(false);
  // Mounted on first visit and kept (its iframe holds unsaved input). Opening the app at ?view=copay is a first visit too.
  const [copayOpened, setCopayOpened] = useState(() => viewFromSearch(window.location.search, 'recipients') === 'copay');
  const [copayDirty,setCopayDirty]=useState(false),[copayBusy,setCopayBusy]=useState(false);
  const [copayRecipientOrigin,setCopayRecipientOrigin]=useState<CopayRecipientRequest|null>(null);
  const [copayRecipientPicker,setCopayRecipientPicker]=useState<{row:CopayRecipientRequest;recipients:Recipient[]}|null>(null);
  const [copayRecipientRevision,setCopayRecipientRevision]=useState(0);
  const [copayLinkBusy,setCopayLinkBusy]=useState(false),[copayLinkError,setCopayLinkError]=useState('');
  const [copayPendingLink,setCopayPendingLink]=useState<{row:CopayRecipientRequest;recipient:Recipient}|null>(null);
  // The screen comes from ?view= so reload and a shared address open the same screen.
  const manualPosition=useRef({query:'',topic:'monthly'});
  const [ticketOrigin,setTicketOrigin]=useState<string>();
  const [monthJump,setMonthJump]=useState<MonthJump>();
  const [activeView, setActiveViewState] = useState<ViewId>(() => viewFromSearch(window.location.search, 'work'));
  const [showRemaining,setShowRemaining]=useState(false);
  const [expiring,setExpiring]=useState<'수급자'|'직원'>();
  const [balanceRequest,setBalanceRequest]=useState(0);
  // PC only: the menu can move from the sidebar to tabs across the top. Remembered per browser.
  const [navLayout, setNavLayout] = useState<'side' | 'top'>(() => { try { return localStorage.getItem('miso.navLayout') === 'top' ? 'top' : 'side'; } catch { return 'side'; } });
  const [wideScreen, setWideScreen] = useState(() => typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(min-width: 621px)').matches);
  const [openNavGroup, setOpenNavGroup] = useState<string | null>(null);
  // Phones: the group whose screen list is open above the bottom tab bar.
  const [sheetGroup, setSheetGroup] = useState<NavGroup['id'] | null>(null);
  useEffect(() => { if (wideScreen) setSheetGroup(null); }, [wideScreen]);
  const topNavigation = navLayout === 'top' && wideScreen;
  useEffect(() => { try { localStorage.setItem('miso.navLayout', navLayout); } catch { /* private mode */ } setOpenNavGroup(null); }, [navLayout]);
  useEffect(() => {
    if (!window.matchMedia) return;
    const query = window.matchMedia('(min-width: 621px)'), sync = () => setWideScreen(query.matches);
    query.addEventListener('change', sync); return () => query.removeEventListener('change', sync);
  }, []);
  useEffect(() => {
    if (!openNavGroup) return;
    const outside = (event: PointerEvent) => { if (!(event.target as Element).closest?.('.sidebar-group-navigation')) setOpenNavGroup(null); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpenNavGroup(null); };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [openNavGroup]);
  const directoryScroll = useRef<Partial<Record<'recipients' | 'employmentContracts', number>>>({});
  useLayoutEffect(() => {
    if (ticketOrigin && activeView!=='developmentTickets') {
      window.scrollTo({top:0,behavior:'instant'});
    } else if (activeView === 'recipients' || activeView === 'employmentContracts') {
      window.scrollTo({ top: directoryScroll.current[activeView] ?? 0, behavior: 'instant' });
    }
  }, [activeView]);
  const [careBusy,setCareBusy]=useState(false),[careDirty,setCareDirty]=useState(false);
  const [counselingBusy,setCounselingBusy]=useState(false),[counselingDirty,setCounselingDirty]=useState(false);
  const [ledgerBusy,setLedgerBusy]=useState(false),[ledgerDirty,setLedgerDirty]=useState(false);
  const [institutionBusy,setInstitutionBusy]=useState(false),[institutionDirty,setInstitutionDirty]=useState(false);
  const [prospectBusy,setProspectBusy]=useState(false),[prospectDirty,setProspectDirty]=useState(false);
  const [visitsBusy,setVisitsBusy]=useState(false),[visitsDirty,setVisitsDirty]=useState(false),[rfidBusy,setRfidBusy]=useState(false);
  const [recipientHandoff,setRecipientHandoff]=useState<{id:string;name:string}|null>(null);
  // Unsaved input / save in progress inside the open recipient detail dialog (it reports them up).
  const staffCanLeave = useRef<(() => boolean) | null>(null);
  const [recipientDetailDirty,setRecipientDetailDirty]=useState(false),[recipientDetailBusy,setRecipientDetailBusy]=useState(false);
  /** Moves to `next` unless the current screen keeps it (busy or unsaved input declined). true = moved or already there. */
  function setActiveView(next: typeof activeView, focus?:{id:string;name:string}): boolean {
    if(next===activeView&&!focus)return true;
    if(activeView==='staffDirectory' && staffCanLeave.current && !staffCanLeave.current())return false;
    if(isEmploymentCreatePanelOpen && activeView==='employmentContracts'){
      if(isEmploymentSaving||!window.confirm('작성 중인 계약을 저장하지 않고 이동할까요?'))return false;
      closeEmploymentCreatePanel();
    }
    // The detail dialog asks for itself before its own handoffs (`focus`); other moves (menu, back) ask here.
    if(next!==activeView&&isQuickAddOpen){if(!canSwitchRecipient())return false;cancelIntake();}
    if(next!==activeView&&!focus&&selectedRecipientId){if(recipientDetailBusy)return false;if(recipientDetailDirty&&!window.confirm('저장하지 않은 수급자 입력을 닫고 이동할까요?'))return false;}
    if(next!==activeView&&activeView==='records'&&recordsDirty&&!window.confirm('저장하지 않은 근무기록을 닫고 이동할까요?'))return false;
    if(next!==activeView && activeView==='payroll' && (payrollBusy || (payrollDirty && !window.confirm('저장하지 않은 급여 입력을 닫고 이동할까요?')))) return false;
    if(next!==activeView && activeView==='quickRegister' && (registerBusy || (registerDirty && !window.confirm('작성 중인 수급자 정보를 버리고 이동할까요?')))) return false;
    if(next!==activeView&&activeView==='periodicChecks'){if(periodicBusy)return false;if(periodicDirty&&!window.confirm('저장하지 않은 정기 평가 체크를 닫고 이동할까요?'))return false;}
    if(next!==activeView&&activeView==='recipientStatus'&&recipientStatusDirty&&!window.confirm('저장하지 않은 수급자 현황표 변경을 버리고 이동할까요?'))return false;
    if(next!==activeView&&activeView==='training'){if(trainingBusy)return false;if(trainingDirty&&!window.confirm('저장하지 않은 법정의무교육 수료 내역을 닫고 이동할까요?'))return false;}
    if(next!==activeView&&activeView==='signLedger'){if(ledgerBusy)return false;if(ledgerDirty&&!window.confirm('저장하지 않은 확인대장을 닫고 이동할까요?'))return false;}
    if(next!==activeView&&activeView==='staffCounseling'){if(counselingBusy)return false;if(counselingDirty&&!window.confirm('저장하지 않은 직원 상담일지를 닫고 이동할까요?'))return false;}
    if(next!==activeView&&activeView==='careSettings'){if(careBusy)return false;if(careDirty&&!window.confirm('저장하지 않은 수가·공휴일 설정을 닫고 이동할까요?'))return false;}
    if(next!==activeView&&activeView==='institution'){if(institutionBusy)return false;if(institutionDirty&&!window.confirm('저장하지 않은 기관 자료 입력을 닫고 이동할까요?'))return false;}
    if(next!==activeView&&activeView==='prospects'){if(prospectBusy)return false;if(prospectDirty&&!window.confirm('저장하지 않은 잠재고객 입력을 닫고 이동할까요?'))return false;}
    if(next!==activeView&&activeView==='visits'){if(visitsBusy)return false;if(visitsDirty&&!window.confirm('저장하지 않은 라운딩 입력을 닫고 이동할까요?'))return false;}
    if(next!==activeView&&activeView==='inbox'){if(inboxBusy)return false;if(inboxDirty&&!window.confirm('저장하지 않은 확인 입력을 닫고 이동할까요?'))return false;}
    if(next!==activeView&&(activeView==='rfid'||activeView==='rfidLegacy')&&rfidBusy&&!window.confirm('저장하지 않은 RFID 변경을 버리고 이동할까요?'))return false;
    if(next!==activeView&&activeView==='copay'&&copayBusy)return false;
    if(next!==activeView && (activeView==='recipientServices'||activeView==='staffServiceConnections')) {
      if(serviceBusy)return false;
      if(serviceDirty&&!window.confirm('적용하지 않은 체크 변경을 버리고 이동할까요?'))return false;
    }
    if (next !== activeView && (activeView === 'recipients' || activeView === 'employmentContracts')) {
      directoryScroll.current[activeView] = window.scrollY;
    }
    if(next==='copay')setCopayOpened(true);
    setRecipientHandoff(focus??null);
    setOwnerPanel(false);
    setShowRemaining(false);
    setExpiring(undefined);
    setMonthJump(undefined);
    setActiveViewState(next);
    return true;
  }
  useEffect(()=>{
    const warn=(event:BeforeUnloadEvent)=>{if(inboxDirty||inboxBusy||copayDirty||copayBusy||payrollDirty||payrollBusy||trainingDirty||registerDirty||registerBusy||periodicDirty||recipientStatusDirty){event.preventDefault();event.returnValue='';}};
    window.addEventListener('beforeunload',warn);
    return()=>window.removeEventListener('beforeunload',warn);
  },[inboxDirty,inboxBusy,copayDirty,copayBusy,payrollDirty,payrollBusy,trainingDirty,registerDirty,registerBusy,periodicDirty,recipientStatusDirty]);
  // The menu badge: read at start and whenever the window comes back, so a collection done meanwhile shows up.
  useEffect(()=>{
    let active=true;
    const refresh=()=>{void loadInboxSummary().then(value=>{if(active)setInboxUnreviewed(value.unreviewed);}).catch(()=>{});};
    const visible=()=>{if(document.visibilityState==='visible')refresh();};
    refresh();window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',visible);
    return()=>{active=false;window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',visible);};
  },[]);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [selectedRecipientId, setSelectedRecipientId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [showEnabledOnly, setShowEnabledOnly] = useState(true);
  const [selectedStatus, setSelectedStatus] = useState<RecipientStatus | "전체">("전체");
  const [selectedAssignedUserId, setSelectedAssignedUserId] = useState("all");
  const [planEditingRequested, setPlanEditingRequested] = useState(false);
  const [recipientAttention,setRecipientAttention]=useState<'all'|'renewal'|'unassigned'|'draft'>('all');
  const [fullDirectory,setFullDirectory] = useState(false);
  const [recipientView, setRecipientView] = useState<RecipientView>("basic");
  const [recipientSort,setRecipientSort]=useState(loadRecipientSort);
  useEffect(()=>saveRecipientSort(recipientSort),[recipientSort]);
  const [isRecipientGridOpen, setIsRecipientGridOpen] = useState(false);
  const [isCarePlanImportOpen,setIsCarePlanImportOpen]=useState(false);
  const [isRecipientImportOpen,setIsRecipientImportOpen]=useState(false);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [hasRecipients, setHasRecipients] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notification, setNotification] = useState<{ id: number; message: string } | null>(null);
  const [assigningRecipientIds, setAssigningRecipientIds] = useState<string[]>([]);
  const [assignmentErrors, setAssignmentErrors] = useState<Record<string, string>>({});
  const [ownerPanel,setOwnerPanel]=useState(false);
  const [legacyUsers,setBackofficeUsers]=useState<BackofficeUser[]>([]);
  const backofficeUsers=useMemo(()=>[...socialWorkers,...legacyUsers.filter(u=>!socialWorkers.some(w=>w.id===u.id))],[legacyUsers]);
  const [isCreatePanelOpen, setIsCreatePanelOpen] = useState(false);
  const [editingRecipientId, setEditingRecipientId] = useState<string | null>(null);
  const [formState, setFormState] = useState<RecipientFormState>(emptyRecipientForm);
  const formErrorRef = useRef<HTMLDivElement>(null);
  const [formErrorMessage, setFormErrorMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [recipientToDeactivate, setRecipientToDeactivate] = useState<Recipient | null>(null);
  const [deactivateErrorMessage, setDeactivateErrorMessage] = useState<string | null>(null);
  const [isDeactivating, setIsDeactivating] = useState(false);
  const [recipientToTerminate, setRecipientToTerminate] = useState<Recipient | null>(null);
  const [terminationExpiredDate, setTerminationExpiredDate] = useState("");
  const [terminationErrorMessage, setTerminationErrorMessage] = useState<string | null>(null);
  const [isTerminating, setIsTerminating] = useState(false);
  const [recipientToRestore, setRecipientToRestore] = useState<Recipient | null>(null);
  const [restoreFormState, setRestoreFormState] = useState<RestoreFormState | null>(null);
  const [restoreErrorMessage, setRestoreErrorMessage] = useState<string | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [employmentContracts, setEmploymentContracts] = useState<EmploymentContract[]>([]);
  const [selectedEmploymentContractId, setSelectedEmploymentContractId] = useState<string | null>(
    null
  );
  const [isEmploymentGridOpen, setIsEmploymentGridOpen] = useState(false);
  const [employmentRegistrationFilter, setEmploymentRegistrationFilter] = useState("all");
  const [employmentSearchQuery, setEmploymentSearchQuery] = useState("");
  const [visibleResidentNumberIds, setVisibleResidentNumberIds] = useState<Set<string>>(
    () => new Set()
  );
  const [expandedEmploymentWorkerIds, setExpandedEmploymentWorkerIds] = useState<Set<string>>(() => new Set());
  const [showEnabledEmploymentOnly, setShowEnabledEmploymentOnly] = useState(true);
  const [employmentCurrentYear, setEmploymentCurrentYear] = useState(getEmploymentCurrentYear);
  useEffect(() => {
    const timer = window.setInterval(() => setEmploymentCurrentYear(getEmploymentCurrentYear()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const [isEmploymentLoading, setIsEmploymentLoading] = useState(true);
  const [hasEmploymentContracts, setHasEmploymentContracts] = useState(false);
  const [employmentErrorMessage, setEmploymentErrorMessage] = useState<string | null>(null);
  const [isEmploymentCreatePanelOpen, setIsEmploymentCreatePanelOpen] = useState(false);
  const [fullContracts,setFullContracts]=useState(false);
  function cancelContractEditor(){
    if(isEmploymentSaving || !window.confirm('작성 중인 계약을 저장하지 않고 닫을까요?'))return;
    closeEmploymentCreatePanel();
  }
  const [includeWorkConditions, setIncludeWorkConditions] = useState(true);
  const [isEditingEmploymentContract, setIsEditingEmploymentContract] = useState(false);
  const [employmentRenewalSource, setEmploymentRenewalSource] = useState<EmploymentContract | null>(null);
  const [employmentFormState, setEmploymentFormState] =
    useState<EmploymentContractFormState>(emptyEmploymentContractForm);
  const [employmentFormErrorMessage, setEmploymentFormErrorMessage] = useState<string | null>(
    null
  );
  const [isEmploymentSaving, setIsEmploymentSaving] = useState(false);
  const [employmentContractToDeactivate, setEmploymentContractToDeactivate] =
    useState<EmploymentContract | null>(null);
  const [employmentDeactivateErrorMessage, setEmploymentDeactivateErrorMessage] = useState<
    string | null
  >(null);
  const [isEmploymentDeactivating, setIsEmploymentDeactivating] = useState(false);

  const showNotification = useCallback((message: string) => {
    setNotification({ id: Date.now(), message });
  }, []);

  const recipientLoadGeneration=useRef(0);
  const recipientRequest = useRef(0);
  const recipientsReadAt = useRef<number | null>(null);
  const employmentReadAt = useRef<number | null>(null);
  const employmentRequest = useRef(0);
  const employmentLoadGeneration = useRef(0);
  const invalidateDirectory = useCallback((type: 'recipient' | 'worker') => {
    if (type === 'recipient') {
      if (recipientsReadAt.current !== null) recipientsReadAt.current = -Infinity;
      recipientLoadGeneration.current++;
      recipientRequest.current = 0;
      setIsLoading(false);
    } else {
      if (employmentReadAt.current !== null) employmentReadAt.current = -Infinity;
      employmentLoadGeneration.current++;
      employmentRequest.current = 0;
      setIsEmploymentLoading(false);
    }
  }, []);

  useEffect(() => {
    const changed = (event: Event) => {
      const type = (event as CustomEvent<'recipient' | 'worker'>).detail;
      invalidateDirectory(type);
      if (type === 'recipient') invalidateDirectory('worker');
    };
    window.addEventListener(directoryChangedEvent, changed);
    return () => window.removeEventListener(directoryChangedEvent, changed);
  }, [invalidateDirectory]);

  function updateRecipientList(update: SetStateAction<Recipient[]>) {
    if (recipientRequest.current) invalidateDirectory('recipient');
    setRecipients(update);
  }

  function updateEmploymentList(update: SetStateAction<EmploymentContract[]>) {
    if (employmentRequest.current) invalidateDirectory('worker');
    setEmploymentContracts(update);
  }

  const fetchRecipients = useCallback(async (reload = true) => {
    const generation=++recipientLoadGeneration.current;
    recipientRequest.current = generation;
    setIsLoading(true);

    try {
      const loadedRecipients = await loadRecipients(true, reload);
      if(generation!==recipientLoadGeneration.current)return;
      setRecipients(loadedRecipients);
      recipientsReadAt.current = directoryCache.readAt('/api/recipients') ?? -Infinity;
      setHasRecipients(true);
      setErrorMessage(null);
    } catch (error) {
      if(generation===recipientLoadGeneration.current)setErrorMessage(error instanceof Error ? error.message : "수급자 정보를 불러오지 못했습니다.");
    } finally {
      if (recipientRequest.current === generation) {
        recipientRequest.current = 0;
        setIsLoading(false);
      }
    }
  }, []);

  const fetchEmploymentContracts = useCallback(async (reload = true) => {
    const generation = ++employmentLoadGeneration.current;
    employmentRequest.current = generation;
    setIsEmploymentLoading(true);

    try {
      const loadedContracts = await loadEmploymentContracts(true, reload);
      if (generation !== employmentLoadGeneration.current) return;
      setEmploymentContracts(loadedContracts);
      employmentReadAt.current = directoryCache.readAt('/api/employment-contracts') ?? -Infinity;
      setHasEmploymentContracts(true);
      setEmploymentErrorMessage(null);
    } catch (error) {
      if (generation !== employmentLoadGeneration.current) return;
      setEmploymentErrorMessage(
        error instanceof Error ? error.message : "근로계약 정보를 불러오지 못했습니다."
      );
    } finally {
      if (employmentRequest.current === generation) {
        employmentRequest.current = 0;
        setIsEmploymentLoading(false);
      }
    }
  }, []);

  const fetchBackofficeState = useCallback(async () => {
    try {
      const state = await loadBackofficeState();
      setBackofficeUsers(state.users);

    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "담당자 정보를 불러오지 못했습니다.");
    }
  }, []);

  useEffect(() => {
    if ((activeView === 'recipients' || activeView === 'quickRegister') && !legacyUsers.length) void fetchBackofficeState();
  }, [activeView, legacyUsers.length, fetchBackofficeState]);

  useEffect(() => {
    if (['employmentContracts','staffDirectory','staffServiceConnections'].includes(activeView) && !employmentRequest.current &&
      Date.now() - (employmentReadAt.current ?? -Infinity) >= directoryFreshnessMs) void fetchEmploymentContracts(false);
  }, [activeView, fetchEmploymentContracts]);

  useEffect(() => {
    if ((activeView === 'recipients' || activeView === 'quickRegister' || activeView === 'staffServiceConnections' || activeView === 'periodicChecks') && !recipientRequest.current &&
      Date.now() - (recipientsReadAt.current ?? -Infinity) >= directoryFreshnessMs) void fetchRecipients(false);
  }, [activeView, fetchRecipients]);

  useEffect(() => {
    if (!notification) return;

    const timeoutId = window.setTimeout(() => setNotification(null), 3200);
    return () => window.clearTimeout(timeoutId);
  }, [notification]);

  useEffect(() => {
    if (formErrorMessage) { formErrorRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); formErrorRef.current?.focus(); }
  }, [formErrorMessage]);
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]') || isRecipientGridOpen || isEmploymentGridOpen) return;
      if (recipientToRestore) { setRecipientToRestore(null); return; }
      if (recipientToTerminate) { setRecipientToTerminate(null); return; }
      if (employmentContractToDeactivate) { setEmploymentContractToDeactivate(null); return; }
      if (recipientToDeactivate) { setRecipientToDeactivate(null); return; }
      if (isCreatePanelOpen) { closeCreatePanel(); return; }
      if (isEmploymentCreatePanelOpen) { cancelContractEditor(); return; }
      if (selectedEmploymentContractId) { setSelectedEmploymentContractId(null); return; }
      setSelectedRecipientId(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [recipientToRestore,recipientToTerminate,employmentContractToDeactivate,recipientToDeactivate,isCreatePanelOpen,isEmploymentCreatePanelOpen,isEmploymentSaving,selectedEmploymentContractId,isRecipientGridOpen,isEmploymentGridOpen]);

  const currentMonth=recurrenceToday().slice(0,7);
  const [scheduled,setScheduled]=useState<Set<string>>();
  const [scheduleError,setScheduleError]=useState(false);
  const [scheduleRetry,setScheduleRetry]=useState(0);
  const [prioritize,setPrioritize]=useState(true);
  const [serviceFilter,setServiceFilter]=useState('all');
  useEffect(()=>{
    if(activeView!=='recipients')return;
    let active=true;
    setScheduled(undefined);setScheduleError(false);
    requestJson<string[]>('/api/work/scheduled-recipients?month='+currentMonth,{cache:'no-store'})
      .then(ids=>{if(active)setScheduled(new Set(ids));})
      .catch(()=>{if(active){setScheduleError(true);setServiceFilter('all');}});
    return ()=>{active=false;};
  },[activeView,currentMonth,scheduleRetry]);
  const labels=useMemo(()=>recipientLabels(recipients),[recipients]);
  const recipientReturn = useDirectoryReturn(searchQuery, JSON.stringify([
    activeView,fullDirectory,recipientView,selectedStatus,selectedAssignedUserId,showEnabledOnly,recipientAttention,serviceFilter
  ]));
  const filteredRecipients = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();

    return [...recipients]
      .filter((recipient) => {
        if (showEnabledOnly && !isRecipientEnabled(recipient)) {
          return false;
        }

        if(serviceFilter==='planned'&&scheduled&&!scheduled.has(recipient.id))return false;
        if(serviceFilter==='paused'&&!recipient.servicePaused)return false;
        if(recipientAttention==='renewal'&&!['급여갱신필요','계약종료예정'].includes(getRecipientStatus(recipient)))return false;
        if(recipientAttention==='unassigned'&&recipient.assignedBackofficeUserId)return false;
        if(recipientAttention==='draft'&&!recipient.isDraft)return false;
        if (selectedStatus !== "전체" && getRecipientStatus(recipient) !== selectedStatus) {
          return false;
        }

        if (selectedAssignedUserId !== "all" && (selectedAssignedUserId === "none" ? Boolean(recipient.assignedBackofficeUserId) : recipient.assignedBackofficeUserId !== selectedAssignedUserId)) {
          return false;
        }

        if (!query || recipientReturn.editedId===recipient.id) {
          return true;
        }

        return [
          recipient.name,
          labels.get(recipient.id),
          recipient.longTermCareNumber,
          recipient.careGrade,
          recipient.medicalHistory,
          recipient.familyNotes,
          recipient.hospitalNotes,
          recipient.servicePlanNotes,
          recipient.caregiverRequirements,
          recipient.address,
          recipient.phone,
          recipient.representativeName,
          recipient.representativeRelation,
          recipient.representativePhone
        ]
          .filter(Boolean)
          .join(" ")
          .toLocaleLowerCase()
          .includes(query);
      })
      .sort((a,b)=>(prioritize?servicePriority(a,!!scheduled?.has(a.id))-servicePriority(b,!!scheduled?.has(b.id)):0)
        ||compareRecipients(a,b,recipientSort));
  }, [recipients, searchQuery, selectedStatus, selectedAssignedUserId, showEnabledOnly,recipientAttention,recipientSort,scheduled,prioritize,serviceFilter,labels,recipientReturn.editedId]);

  const selectedRecipient =
    recipients.find((recipient) => recipient.id === selectedRecipientId) ?? null;


  const enabledRecipientCount = recipients.filter((recipient) => isRecipientEnabled(recipient)).length;
  const renewalCount = recipients.filter((recipient) =>
    ["급여갱신필요", "계약종료예정"].includes(getRecipientStatus(recipient))
  ).length;
  const filteredEmploymentContracts = useMemo(() => {
    const query = employmentSearchQuery.trim().toLocaleLowerCase();

    return [...employmentContracts]
      .filter((contract) => {
        if (employmentRegistrationFilter === "draft" && !contract.isDraft) return false;
        if (employmentRegistrationFilter === "complete" && contract.isDraft) return false;
        if (showEnabledEmploymentOnly && !getEmploymentContractStatus(contract, employmentCurrentYear).valid) {
          return false;
        }

        if (!query) {
          return true;
        }

        return [
          contract.workerName,
          contract.workerPhone,
          contract.residentRegistrationNumber,
          contract.primaryBank,
          contract.bankAccountNumber,
          ...contract.contractTerms.map(
            (term) => `${term.wageType} ${term.wageAmount} ${term.nonTaxableMealAllowance}`
          )
        ]
          .filter(Boolean)
          .join(" ")
          .toLocaleLowerCase()
          .includes(query);
      })
      .sort(compareEmploymentContracts);
  }, [employmentContracts, employmentSearchQuery, showEnabledEmploymentOnly, employmentCurrentYear, employmentRegistrationFilter]);
  const employmentWorkerGroups = useMemo(() => {
    const matchingIds = new Set(filteredEmploymentContracts.map((contract) => contract.id));
    return groupEmploymentContracts(employmentContracts.filter((contract) =>
      (employmentRegistrationFilter !== "draft" || contract.isDraft) &&
      (employmentRegistrationFilter !== "complete" || !contract.isDraft) &&
      (!showEnabledEmploymentOnly || getEmploymentContractStatus(contract, employmentCurrentYear).valid)
    )).filter((contracts) => contracts.some((contract) => matchingIds.has(contract.id)));
  }, [employmentContracts, filteredEmploymentContracts, showEnabledEmploymentOnly, employmentCurrentYear, employmentRegistrationFilter]);
  const selectedEmploymentContract =
    employmentContracts.find((contract) => contract.id === selectedEmploymentContractId) ?? null;
  const selectedWorkerHistory = selectedEmploymentContract
    ? employmentContracts.filter((contract) => getWorkerKey(contract) === getWorkerKey(selectedEmploymentContract)).sort(compareEmploymentContracts)
    : [];
  const enabledEmploymentContractCount = employmentContracts.filter(
    (contract) => getEmploymentContractStatus(contract, employmentCurrentYear).valid
  ).length;

  const updateFormField = (field: keyof RecipientFormState, value: string) => {
    const dateFields: Array<keyof RecipientFormState> = ["birthDate", "serviceStartDate", "serviceEndDate", "contractRegisteredDate", "contractExpiredDate"];
    setFormState((current) => ({ ...current, [field]: dateFields.includes(field) ? limitDateYear(value) : value }));
    setFormErrorMessage(null);
  };

  const updateEmploymentFormField = (field: keyof EmploymentContractFormState, value: string) => {
    setEmploymentFormState((current) => ({ ...current, [field]: value }));
    setEmploymentFormErrorMessage(null);
  };

  const updateEmploymentTermField = (
    termId: string,
    field: keyof Omit<EmploymentContractTermFormState, "id" | "condition">,
    value: string
  ) => {
    setEmploymentFormState((current) => {
      const terms = current.terms.map((term) =>
        term.id === termId ? { ...term, [field]: value, condition: { ...term.condition, documentStatus: "needs_confirmation" as const } } : term
      );

      return { ...current, terms };
    });
    setEmploymentFormErrorMessage(null);
  };

  const updateEmploymentCondition = (id: string, patch: Partial<EmploymentWorkCondition>) => {
    setEmploymentFormState((current) => ({ ...current, terms: current.terms.map((term) =>
      term.id === id ? { ...term, condition: { ...term.condition, ...patch, documentStatus: patch.documentStatus ?? "needs_confirmation" } } : term) }));
    setEmploymentFormErrorMessage(null);
  };

  const addEmploymentTerm = () => {
    setEmploymentFormState((current) => ({
      ...current,
      terms: [...current.terms, createEmptyEmploymentTerm()]
    }));
    setEmploymentFormErrorMessage(null);
  };

  const removeEmploymentTerm = (termId: string) => {
    setEmploymentFormState((current) => ({
      ...current,
      terms:
        current.terms.length > 1
          ? current.terms.filter((term) => term.id !== termId)
          : current.terms
    }));
    setEmploymentFormErrorMessage(null);
  };

  const closeCreatePanel = () => {
    setCopayRecipientOrigin(null);
    setIsCreatePanelOpen(false);
    setEditingRecipientId(null);
    setFormState(emptyRecipientForm);
    setFormErrorMessage(null);
  };

  const openRecipientEditPanel = (recipient: Recipient) => {
    setFormState({
      name: recipient.name,
      operationalName: recipient.operationalName ?? "",
      birthDate: recipient.birthDate,
      longTermCareNumber: recipient.longTermCareNumber,
      careGrade: recipient.careGrade,
      phone: recipient.phone ?? "",
      address: recipient.address,
      representativeName: recipient.representativeName,
      representativeRelation: recipient.representativeRelation,
      representativePhone: recipient.representativePhone,
      serviceType: recipient.serviceType ?? "방문",
      reductionType: recipient.reductionType ?? "일반",
      relatedPeople: recipient.relatedPeople ?? "",
      serviceStartDate: recipient.serviceStartDate,
      serviceEndDate: recipient.serviceEndDate,
      contractRegisteredDate: recipient.serviceStartDate,
      contractExpiredDate: recipient.serviceEndDate
    });
    setEditingRecipientId(recipient.id);
    setSelectedRecipientId(null);
    setFormErrorMessage(null);
    setIsCreatePanelOpen(true);
  };

  function beginCopayRecipientRegistration(row: CopayRecipientRequest) {
    setCopayRecipientPicker(null); setCopayLinkError(''); setCopayRecipientOrigin(row);
    setActiveView('recipients'); setSelectedRecipientId(null); setSelectedStatus('전체'); setIsQuickAddOpen(false);
    setEditingRecipientId(null); setFormState({...emptyRecipientForm,...copayRecipientPrefill(row)}); setFormErrorMessage(null); setIsCreatePanelOpen(true);
  }
  async function openCopayRecipient(row: CopayRecipientRequest) {
    if(copayLinkBusy)return;
    setCopayLinkBusy(true); setCopayLinkError('');
    try {
      const people=await loadRecipients(false, true); setRecipients(people);
      const linked=people.find(p=>p.id===row.recipientId);
      if(linked){
        setActiveView('recipients'); setIsQuickAddOpen(false); setSelectedStatus('전체');
        setSelectedRecipientId(linked.id);setIsCreatePanelOpen(false);
      } else {
        const normalize=(v:string)=>v.replace(/\s/g,'');
        const candidates=people.filter(p=>Boolean(row.code&&p.longTermCareNumber===row.code)||normalize(p.name)===normalize(row.name));
        if(candidates.length)setCopayRecipientPicker({row,recipients:people});
        else beginCopayRecipientRegistration(row);
      }
    }catch(e){setCopayLinkError(e instanceof Error?e.message:'수급자 정보를 불러오지 못했습니다.');}
    finally{setCopayLinkBusy(false);}
  }
  async function connectCopayRecipient(row: CopayRecipientRequest, recipient: Recipient, refreshVersion=false) {
    let version=row.version;
    if(refreshVersion){
      const latest=await requestJson<{version:number;rows:{id:number;name:string;grade:string;code?:string;sourceCode?:string;recipientId:string|null}[]}>(`/api/work/copay?month=${row.month}`);
      const source=latest.rows.find(r=>r.id===row.id);
      if(!source||source.name!==row.name||source.grade!==row.grade||(source.sourceCode??source.code??'')!==row.code)throw new Error('종합현황 원본 행이 변경되었습니다. 종합현황에서 해당 수급자를 다시 선택해 주세요.');
      version=latest.version;
    }
    const linked=await requestJson<{version:number}>(`/api/work/copay?month=${row.month}`,{method:'PUT',body:JSON.stringify({version,link:{id:row.id,recipientId:recipient.id}})});
    setCopayPendingLink(null); setCopayLinkError(''); setCopayRecipientRevision(n=>n+1);
    return linked.version;
  }
  async function chooseCopayRecipient(recipient:Recipient){
    if(!copayRecipientPicker||copayLinkBusy)return;
    setCopayLinkBusy(true);setCopayLinkError('');
    try {
      await connectCopayRecipient(copayRecipientPicker.row,recipient,true);
      setCopayRecipientPicker(null);
      setActiveView('recipients');setSelectedStatus('전체');
      setSelectedRecipientId(recipient.id);
      showNotification('종합현황을 수급자 기초정보와 연결했습니다.');
    }catch(e){setCopayLinkError(e instanceof Error?e.message:'수급자를 연결하지 못했습니다.');}
    finally{setCopayLinkBusy(false);}
  }
  async function retryCopayRecipientLink(){
    if(!copayPendingLink||copayLinkBusy)return;
    setCopayLinkBusy(true);setCopayLinkError('');
    try{await connectCopayRecipient(copayPendingLink.row,copayPendingLink.recipient,true);showNotification('종합현황 연결을 완료했습니다.');}
    catch(e){setCopayLinkError(e instanceof Error?e.message:'연결하지 못했습니다.');}
    finally{setCopayLinkBusy(false);}
  }

  const [staffContractSource, setStaffContractSource] = useState<StaffProfile | null>(null);
  const [serviceConditionMode, setServiceConditionMode] = useState(false);
  const [showContractIdentity, setShowContractIdentity] = useState(false);
  const [staffDirectoryRefresh, setStaffDirectoryRefresh] = useState(0);

  const [contractStaffProfiles, setContractStaffProfiles] = useState<StaffProfile[]>([]);
  const [contractStaffError, setContractStaffError] = useState('');
  const reloadContractStaff = useCallback(async (signal?: AbortSignal) => {
    setContractStaffError('');
    try {
      const { profiles } = await loadStaffProfiles();
      if (!signal?.aborted) setContractStaffProfiles(profiles);
    } catch {
      if (!signal?.aborted) setContractStaffError('직원 기초정보를 불러오지 못했습니다.');
    }
  }, []);
  const showContractStaff = activeView === 'employmentContracts' || Boolean(selectedEmploymentContractId);
  useEffect(() => {
    if (!showContractStaff) return;
    const controller = new AbortController();
    void reloadContractStaff(controller.signal);
    return () => controller.abort();
  }, [activeView, showContractStaff, staffDirectoryRefresh, reloadContractStaff]);
  const contractStaffEntries = useMemo(() => staffDirectoryEntries(contractStaffProfiles, employmentContracts),
    [contractStaffProfiles, employmentContracts]);
  const selectedContractProfile = contractStaffEntries.find(entry =>
    entry.contracts.some(contract => contract.id === selectedEmploymentContractId))?.profile;
  const contractStaffQuery = employmentSearchQuery.trim().toLowerCase();
  const staffAwaitingContracts = contractStaffEntries.flatMap(({ profile, contracts }) =>
    profile && !contracts.length && [profile.name, profile.phone, profile.job].some(value =>
      value.toLowerCase().includes(contractStaffQuery)) ? [profile] : []);

  function openStaffContract(profile: StaffProfile, contract?: EmploymentContract) {
    if (contract) {
      openEmploymentRenewalPanel(contract);
      setEmploymentFormState(current => ({ ...current, workerName: profile.name, workerPhone: profile.phone || current.workerPhone }));
    } else {
      setSelectedEmploymentContractId(null);
      setIsEditingEmploymentContract(false);
      setIncludeWorkConditions(true);
      setEmploymentRenewalSource(null);
      setEmploymentFormState({
        ...emptyEmploymentContractForm, workerName: profile.name, workerPhone: profile.phone, terms: [createEmptyEmploymentTerm()]
      });
      setEmploymentFormErrorMessage(null);
      setIsEmploymentCreatePanelOpen(true);
    }
    setStaffContractSource(profile);
  }

  const openEmploymentRenewalPanel = (contract: EmploymentContract, editing = false) => {
    setIsEditingEmploymentContract(editing);
    setShowContractIdentity(!contract.workerPhone || !contract.primaryBank || !contract.bankAccountNumber || !deriveBirthDateFromResidentNumber(contract.residentRegistrationNumber));
    setIncludeWorkConditions(!editing || Boolean(contract.isDraft) || Boolean(contract.workConditions));
    const terms = contract.contractTerms.length ? contract.contractTerms : [{
      wageType: contract.wageType === "시급" ? "시급" as const : "월급" as const,
      wageAmount: contract.wageAmount,
      nonTaxableMealAllowance: contract.nonTaxableMealAllowance,
      nonTaxableVehicleAllowance: contract.nonTaxableVehicleAllowance,
      otherNonTaxablePay: contract.taxableExtraPay
    }];
    setEmploymentFormState({
      workerName: contract.workerName,
      residentRegistrationNumber: contract.residentRegistrationNumber,
      workerPhone: contract.workerPhone ?? "",
      primaryBank: contract.primaryBank,
      bankAccountNumber: contract.bankAccountNumber,
      contractStartDate: editing ? contract.contractStartDate : "",
      contractEndDate: editing ? contract.contractEndDate ?? "" : "",
      monthlyTravelAllowance: String(contract.workConditions?.monthlyTravelAllowance ?? 0),
      terms: terms.map((term) => {
        const id = editing && term.id ? term.id : createEmptyEmploymentTerm().id;
        const previous = contract.workConditions?.conditions.find((condition) => condition.termId === term.id);
        return ({
        id,
        condition: { ...(previous ?? createEmptyWorkCondition(id)), termId: id,
          ...(!editing ? { effectiveStartDate: "", effectiveEndDate: "", statusDate: "", matchingStatus: "pending" as const, documentStatus: "needs_confirmation" as const, changeReason: "" } : {}) },
        wageType: term.wageType,
        wageAmount: contract.isDraft && !term.wageAmount ? "" : String(term.wageAmount),
        nonTaxableMealAllowance: String(term.nonTaxableMealAllowance),
        nonTaxableVehicleAllowance: String(term.nonTaxableVehicleAllowance),
        otherNonTaxablePay: String(term.otherNonTaxablePay)
      }); })
    });
    setEmploymentRenewalSource(contract);
    setEmploymentFormErrorMessage(null);
    setSelectedEmploymentContractId(null);
    setIsEmploymentCreatePanelOpen(true);
  };

  const closeEmploymentCreatePanel = () => {
    setStaffContractSource(null);
    setServiceConditionMode(false);
    setShowContractIdentity(false);
    setIncludeWorkConditions(true);
    setIsEditingEmploymentContract(false);
    setEmploymentRenewalSource(null);
    setIsEmploymentCreatePanelOpen(false);
    setEmploymentFormState(emptyEmploymentContractForm);
    setEmploymentFormErrorMessage(null);
  };

  const handleCreateRecipient = async (event?: FormEvent<HTMLFormElement>, saveAsDraft = false) => {
    event?.preventDefault();

    const missingField = (saveAsDraft ? requiredFormFields.filter(({ key }) => key === "name") : requiredFormFields).find(({ key }) => !formState[key].trim());

    if (missingField) {
      setFormErrorMessage(`${missingField.label}을(를) 입력하세요.`);
      return;
    }

    if (formState.serviceStartDate && formState.serviceEndDate && formState.serviceStartDate > formState.serviceEndDate) {
      setFormErrorMessage("장기요양이용계약 시작일은 만료일보다 늦을 수 없습니다.");
      return;
    }

    for (const key of ['birthDate','serviceStartDate','serviceEndDate'] as const) {
      const message = dateInputError(formState[key], !saveAsDraft);
      if (message) { setFormErrorMessage(`${requiredFormFields.find(f=>f.key===key)?.label}: ${message}`); return; }
    }
    const recipientBeingEdited = recipients.find((recipient) => recipient.id === editingRecipientId);
    const recipientToSave: RecipientInput = {
      isDraft: saveAsDraft,
      id: recipientBeingEdited?.id ?? createRecipientId(),
      name: formState.name.trim(),
      operationalName: formState.operationalName.trim(),
      assignedBackofficeUserId: recipientBeingEdited?.assignedBackofficeUserId,
      birthDate: formState.birthDate,
      longTermCareNumber: formState.longTermCareNumber.trim(),
      careGrade: formState.careGrade.trim(),
      ...(formState.phone.trim()
        ? { phone: formatPhoneNumberInput(formState.phone.trim()) }
        : {}),
      address: formState.address.trim(),
      representativeName: formState.representativeName.trim(),
      representativeRelation: formState.representativeRelation.trim(),
      representativePhone: formatPhoneNumberInput(formState.representativePhone.trim()),
      serviceType: formState.serviceType,
      reductionType: formState.reductionType,
      relatedPeople: formState.relatedPeople.trim(),
      serviceStartDate: formState.serviceStartDate,
      serviceEndDate: formState.serviceEndDate,
      contractRegisteredDate: formState.serviceStartDate,
      contractExpiredDate: formState.serviceEndDate,
      enabled: recipientBeingEdited?.enabled ?? true
    };

    setIsSaving(true);

    try {
      const savedRecipient = recipientBeingEdited
        ? await updateRecipient(recipientToSave)
        : await createRecipient(recipientToSave);
      updateRecipientList((current) => recipientBeingEdited
        ? current.map((recipient) => recipient.id === savedRecipient.id ? savedRecipient : recipient)
        : [...current, savedRecipient]);
      if (recipientBeingEdited?.isDraft && !savedRecipient.isDraft) setSelectedStatus("전체");
      if(isQuickAddOpen){setIsQuickAddOpen(false);setSearchQuery("");setSelectedStatus("전체");setSelectedAssignedUserId("all");setRecipientAttention("all");setShowEnabledOnly(true);}
      setSelectedRecipientId(savedRecipient.id);
      if(copayRecipientOrigin){
        try{await connectCopayRecipient(copayRecipientOrigin,savedRecipient);}
        catch(e){setCopayPendingLink({row:copayRecipientOrigin,recipient:savedRecipient});setCopayLinkError(`수급자 정보는 저장했습니다. 종합현황 연결은 다시 시도해 주세요. ${e instanceof Error?e.message:''}`);}
      }
      setCopayRecipientRevision(n=>n+1);
      showNotification(
        recipientBeingEdited
          ? "수급자 정보를 저장하였습니다."
          : saveAsDraft ? "임시 저장했습니다. 기초정보를 이어서 입력하세요." : "수급자 추가가 완료되었습니다"
      );
      closeCreatePanel();
      setErrorMessage(null);
    } catch (error) {
      setFormErrorMessage(
        error instanceof Error ? error.message : "수급자 정보를 저장하지 못했습니다."
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleAssignedBackofficeUserUpdate = async (recipient: Recipient, userId: string) => {
    if (assigningRecipientIds.includes(recipient.id) || (recipient.assignedBackofficeUserId ?? "") === userId) return;
    setAssigningRecipientIds((current) => [...current, recipient.id]);
    setAssignmentErrors((current) => ({ ...current, [recipient.id]: "" }));
    try {
      await requestJson('/api/work/recipient-owners',{method:'PUT',body:JSON.stringify({date:recurrenceToday(),
        changes:[{id:recipient.id,previous:recipient.assignedBackofficeUserId??'',owner:userId,updatedAt:recipient.updatedAt}]})});
      await fetchRecipients();
      const user = backofficeUsers.find((item) => item.id === userId);
      showNotification(userId
        ? `${recipient.name}님의 담당 사회복지사를 ${user?.name ?? "선택한 사용자"}(으)로 배정했습니다.`
        : `${recipient.name}님의 담당 사회복지사 배정을 해제했습니다.`);
    } catch (error) {
      setAssignmentErrors((current) => ({
        ...current,
        [recipient.id]: error instanceof Error ? error.message : "담당 사회복지사를 저장하지 못했습니다."
      }));
    } finally {
      setAssigningRecipientIds((current) => current.filter((id) => id !== recipient.id));
    }
  };

  const handleCreateEmploymentContract = async (event?: FormEvent<HTMLFormElement>, saveAsDraft = false) => {
    event?.preventDefault();

    const missingField = (saveAsDraft ? requiredEmploymentContractFields.filter(({ key }) => key === "workerName") : requiredEmploymentContractFields).find(({ key }) => {
      const value = employmentFormState[key];
      return typeof value !== "string" || !value.trim();
    });

    if (missingField) {
      setEmploymentFormErrorMessage(`${missingField.label}을(를) 입력하세요.`);
      return;
    }

    if ((!saveAsDraft || (employmentFormState.contractStartDate && employmentFormState.contractEndDate)) && !isValidEmploymentPeriod(employmentFormState.contractStartDate, employmentFormState.contractEndDate)) {
      setEmploymentFormErrorMessage("계약 기간을 확인하세요. 종료일은 시작일보다 빠를 수 없습니다.");
      return;
    }

    const derivedWorkerBirthDate = deriveBirthDateFromResidentNumber(
      employmentFormState.residentRegistrationNumber
    );

    if (!derivedWorkerBirthDate && (!saveAsDraft || employmentFormState.residentRegistrationNumber.trim())) {
      setEmploymentFormErrorMessage("주민번호 앞 7자리를 확인하세요.");
      return;
    }

    const contractTerms = employmentFormState.terms.map((term) => ({
      id: term.id,
      wageType: term.wageType,
      wageAmount: Number(term.wageAmount),
      nonTaxableMealAllowance: Number(term.nonTaxableMealAllowance || 0),
      nonTaxableVehicleAllowance: Number(term.nonTaxableVehicleAllowance || 0),
      otherNonTaxablePay: Number(term.otherNonTaxablePay || 0)
    }));

    const invalidTermIndex = contractTerms.findIndex(
      (term) =>
        !Number.isFinite(term.wageAmount) ||
        (saveAsDraft ? term.wageAmount < 0 : term.wageAmount <= 0) ||
        [term.nonTaxableMealAllowance, term.nonTaxableVehicleAllowance, term.otherNonTaxablePay].some(
          (value) => !Number.isFinite(value) || value < 0
        )
    );

    if (invalidTermIndex >= 0) {
      setEmploymentFormErrorMessage(
        `${invalidTermIndex + 1}번째 계약 조건의 금액을 확인하세요.`
      );
      return;
    }

    const firstTerm = contractTerms[0];

    const newContract: EmploymentContractInput = {
      isDraft: saveAsDraft,
      ...(isEditingEmploymentContract && employmentRenewalSource ? { updatedAt: employmentRenewalSource.updatedAt } : {}),
      id: isEditingEmploymentContract && employmentRenewalSource ? employmentRenewalSource.id : createEmploymentContractId(),
      workerName: employmentFormState.workerName.trim(),
      workerBirthDate: derivedWorkerBirthDate || staffContractSource?.birth || employmentRenewalSource?.workerBirthDate || "",
      residentRegistrationNumber: formatResidentNumberInput(
        employmentFormState.residentRegistrationNumber.trim()
      ),
      ...(employmentFormState.workerPhone.trim()
        ? { workerPhone: formatPhoneNumberInput(employmentFormState.workerPhone.trim()) }
        : {}),
      primaryBank: employmentFormState.primaryBank.trim(),
      bankAccountNumber: formatBankAccountNumberInput(employmentFormState.bankAccountNumber.trim()),
      workerAddress: employmentRenewalSource?.workerAddress ?? "미입력",
      jobTitle: staffContractSource?.job || employmentRenewalSource?.jobTitle || "근로자",
      employmentType: employmentRenewalSource?.employmentType ?? "근로계약 묶음",
      workplaceType: employmentRenewalSource?.workplaceType ?? "office",
      workplace: employmentRenewalSource?.workplace ?? "미입력",
      recipientAssignments: employmentRenewalSource?.recipientAssignments ?? [],
      contractStartDate: employmentFormState.contractStartDate,
      contractEndDate: employmentFormState.contractEndDate,
      workDays: includeWorkConditions ? employmentFormState.terms[0].condition.workDays : employmentRenewalSource?.workDays || "미입력",
      workStartTime: includeWorkConditions ? employmentFormState.terms[0].condition.workStartTime : employmentRenewalSource?.workStartTime || "09:00",
      workEndTime: includeWorkConditions ? employmentFormState.terms[0].condition.workEndTime : employmentRenewalSource?.workEndTime || "18:00",
      breakMinutes: includeWorkConditions ? employmentFormState.terms[0].condition.breakMinutes : employmentRenewalSource?.breakMinutes ?? 0,
      wageType: firstTerm.wageType,
      wageAmount: firstTerm.wageAmount,
      nonTaxableVehicleAllowance: firstTerm.nonTaxableVehicleAllowance,
      nonTaxableMealAllowance: firstTerm.nonTaxableMealAllowance,
      taxableExtraPay: firstTerm.otherNonTaxablePay,
      paymentDate: employmentRenewalSource?.paymentDate ?? "미입력",
      insuranceStatus: employmentRenewalSource?.insuranceStatus ?? "별도 관리",
      insuranceSnapshots: isEditingEmploymentContract ? employmentRenewalSource?.insuranceSnapshots ?? []
        : (employmentRenewalSource?.insuranceSnapshots ?? []).map((snapshot) => ({ ...snapshot, id: undefined })),
      allowanceMemo: employmentRenewalSource?.allowanceMemo,
      memo: employmentRenewalSource?.memo,
      contractTerms,
      ...(includeWorkConditions ? { workConditions: {
        monthlyTravelAllowance: Number(employmentFormState.monthlyTravelAllowance || 0),
        conditions: employmentFormState.terms.map((term) => ({ ...term.condition, termId: term.id,
          effectiveStartDate: term.condition.effectiveStartDate || employmentFormState.contractStartDate,
          effectiveEndDate: term.condition.effectiveEndDate || employmentFormState.contractEndDate
        })),
        history: []
      } } : {}),
      enabled: isEditingEmploymentContract ? employmentRenewalSource?.enabled ?? true : true
    };

    setIsEmploymentSaving(true);

    try {
      const createdContract = isEditingEmploymentContract
        ? await updateEmploymentContract(newContract)
        : await createEmploymentContract(newContract);
      updateEmploymentList((current) => isEditingEmploymentContract
        ? current.map((contract) => contract.id === createdContract.id ? createdContract : contract)
        : [...current, createdContract]);
      if (!isEditingEmploymentContract && staffContractSource && !staffContractSource.anchorContractId) {
        try {
          const linked = await saveStaffProfile({ ...staffContractSource, anchorContractId: createdContract.id });
          setContractStaffProfiles(current => [...current.filter(profile => profile.id !== linked.id), linked]);
          setStaffDirectoryRefresh(value => value + 1);
        } catch {
          showNotification('근로계약은 저장했습니다. 직원 기초정보의 근로계약 탭에서 연결해 주세요.');
        }
      }
      if (saveAsDraft) { setShowEnabledEmploymentOnly(false); setEmploymentRegistrationFilter("draft"); }
      else if (employmentRenewalSource?.isDraft || !isEditingEmploymentContract) { setEmploymentRegistrationFilter("all"); setShowEnabledEmploymentOnly(false); }
      setEmploymentSearchQuery("");
      setSelectedEmploymentContractId(createdContract.id);
      closeEmploymentCreatePanel();
      setEmploymentErrorMessage(null);
    } catch (error) {
      if (error instanceof Error && error.message.includes("다른 사용자가")) void fetchEmploymentContracts();
      setEmploymentFormErrorMessage(
        error instanceof Error ? error.message : "근로계약 정보를 저장하지 못했습니다."
      );
    } finally {
      setIsEmploymentSaving(false);
    }
  };

  const handleDeactivateRecipient = async () => {
    if (!recipientToDeactivate) {
      return;
    }

    setIsDeactivating(true);
    setDeactivateErrorMessage(null);

    try {
      await deleteRecipient(recipientToDeactivate.id);
      if(copayPendingLink?.recipient.id===recipientToDeactivate.id){setCopayPendingLink(null);setCopayLinkError('');}
      updateRecipientList((current) =>
        current.filter((recipient) => recipient.id !== recipientToDeactivate.id)
      );
      setSelectedRecipientId(null);
      setCopayRecipientRevision(n=>n+1);
      setRecipientToDeactivate(null);
      showNotification("수급자 정보를 삭제하였습니다.");
      setErrorMessage(null);
    } catch (error) {
      setDeactivateErrorMessage(
        error instanceof Error ? error.message : "수급자 정보를 삭제하지 못했습니다."
      );
    } finally {
      setIsDeactivating(false);
    }
  };

  const handleDeactivateEmploymentContract = async () => {
    if (!employmentContractToDeactivate) {
      return;
    }

    setIsEmploymentDeactivating(true);
    setEmploymentDeactivateErrorMessage(null);

    try {
      const updatedContract = await updateEmploymentContract({
        ...employmentContractToDeactivate,
        enabled: false
      });

      updateEmploymentList((current) =>
        current.map((contract) =>
          contract.id === updatedContract.id ? updatedContract : contract
        )
      );
      setSelectedEmploymentContractId(updatedContract.id);
      setEmploymentContractToDeactivate(null);
      setEmploymentErrorMessage(null);
    } catch (error) {
      setEmploymentDeactivateErrorMessage(
        error instanceof Error ? error.message : "근로계약을 비활성화하지 못했습니다."
      );
    } finally {
      setIsEmploymentDeactivating(false);
    }
  };

  const openTerminateDialog = (recipient: Recipient) => {
    setRecipientToTerminate(recipient);
    setTerminationExpiredDate(recipient.serviceEndDate);
    setTerminationErrorMessage(null);
  };

  const closeTerminateDialog = () => {
    setRecipientToTerminate(null);
    setTerminationExpiredDate("");
    setTerminationErrorMessage(null);
  };

  const handleTerminateContract = async () => {
    if (!recipientToTerminate) {
      return;
    }

    if (!terminationExpiredDate) {
      setTerminationErrorMessage("장기요양이용계약 만료일을 입력하세요.");
      return;
    }

    if (terminationExpiredDate < recipientToTerminate.serviceStartDate) {
      setTerminationErrorMessage("장기요양이용계약 만료일은 시작일보다 빠를 수 없습니다.");
      return;
    }

    setIsTerminating(true);
    setTerminationErrorMessage(null);

    try {
      const updatedRecipient = await terminateContract(recipientToTerminate.id, {
        contractExpiredDate: terminationExpiredDate
      });

      updateRecipientList((current) =>
        current.map((recipient) =>
          recipient.id === updatedRecipient.id ? updatedRecipient : recipient
        )
      );
      setSelectedRecipientId(updatedRecipient.id);
      closeTerminateDialog();
      showNotification("수급자 정보를 저장하였습니다.");
      setErrorMessage(null);
    } catch (error) {
      setTerminationErrorMessage(
        error instanceof Error ? error.message : "계약해지 정보를 저장하지 못했습니다."
      );
    } finally {
      setIsTerminating(false);
    }
  };

  const openRestoreDialog = (recipient: Recipient) => {
    setRecipientToRestore(recipient);
    setRestoreFormState({
      restoreType: "paused_return",
      documentsConfirmed: false,
      serviceStartDate: recipient.serviceStartDate,
      serviceEndDate: recipient.serviceEndDate,
      contractRegisteredDate: recipient.contractRegisteredDate,
      contractExpiredDate: recipient.contractExpiredDate,
      memo: ""
    });
    setRestoreErrorMessage(null);
  };

  const closeRestoreDialog = () => {
    setRecipientToRestore(null);
    setRestoreFormState(null);
    setRestoreErrorMessage(null);
  };

  const updateRestoreField = <Key extends keyof RestoreFormState>(
    field: Key,
    value: RestoreFormState[Key]
  ) => {
    const nextValue =
      typeof value === "string" && ["serviceStartDate", "serviceEndDate"].includes(field)
        ? limitDateYear(value)
        : value;
    setRestoreFormState((current) => (current ? { ...current, [field]: nextValue } : current));
    setRestoreErrorMessage(null);
  };

  const handleRestoreRecipient = async () => {
    if (!recipientToRestore || !restoreFormState) {
      return;
    }

    if (!restoreFormState.documentsConfirmed) {
      setRestoreErrorMessage("장기요양급여 제공 내용을 확인해야 합니다.");
      return;
    }

    if (restoreFormState.restoreType === "recontracted") {
      const requiredDates = [
        restoreFormState.serviceStartDate,
        restoreFormState.serviceEndDate
      ];

      if (requiredDates.some((value) => !value)) {
        setRestoreErrorMessage("재계약 날짜 정보를 모두 입력하세요.");
        return;
      }

      if (restoreFormState.serviceStartDate > restoreFormState.serviceEndDate) {
        setRestoreErrorMessage("장기요양이용계약 시작일은 만료일보다 늦을 수 없습니다.");
        return;
      }
    }

    setIsRestoring(true);
    setRestoreErrorMessage(null);

    try {
      const updatedRecipient = await restoreRecipient(recipientToRestore.id, {
        restoreType: restoreFormState.restoreType,
        documentsConfirmed: restoreFormState.documentsConfirmed,
        ...(restoreFormState.restoreType === "recontracted"
          ? {
              serviceStartDate: restoreFormState.serviceStartDate,
              serviceEndDate: restoreFormState.serviceEndDate,
              contractRegisteredDate: restoreFormState.serviceStartDate,
              contractExpiredDate: restoreFormState.serviceEndDate
            }
          : {}),
        memo: restoreFormState.memo.trim() || undefined
      });

      updateRecipientList((current) =>
        current.map((recipient) =>
          recipient.id === updatedRecipient.id ? updatedRecipient : recipient
        )
      );
      setSelectedRecipientId(updatedRecipient.id);
      closeRestoreDialog();
      showNotification("수급자 정보를 저장하였습니다.");
      setErrorMessage(null);
    } catch (error) {
      setRestoreErrorMessage(
        error instanceof Error ? error.message : "계약복구 정보를 저장하지 못했습니다."
      );
    } finally {
      setIsRestoring(false);
    }
  };

  const renderEmploymentContractRow = (contract: EmploymentContract, isLatest: boolean) => {
    const status = getEmploymentContractStatus(contract, employmentCurrentYear);
    const matching = getMatchingSummary(contract);
    const numberVisible = visibleResidentNumberIds.has(contract.id);
    return <div className="recipient-directory-row">
      <button type="button" className="recipient-directory-open" aria-label={`${contract.workerName} 근로계약 상세 보기`}
        onClick={() => setSelectedEmploymentContractId(contract.id)} />
      <span className="recipient-directory-identity"><strong>{contract.workerName}<em>{isLatest ? "최신 계약" : "이전 계약"}</em></strong>
        <small>{contract.workerPhone ?? "전화번호 미등록"}</small></span>
      <span><strong>{formatEmploymentPeriod(contract)}</strong>
        {!contract.isDraft && <small>{matching.label}</small>}
        <em className={`recipient-directory-status${contract.isDraft ? " is-draft" : ""}`}>{status.label}</em></span>
      <span><strong>{(numberVisible ? contract.residentRegistrationNumber : maskResidentNumber(contract.residentRegistrationNumber)) || "미등록"}</strong>
        <span className="recipient-address-copy"><button type="button" disabled={!contract.residentRegistrationNumber}
          aria-label={`${contract.workerName} 주민번호 ${numberVisible ? "숨기기" : "표기"}`} aria-pressed={numberVisible}
          onClick={() => setVisibleResidentNumberIds(previous => {
            const next = new Set(previous);
            if (next.has(contract.id)) next.delete(contract.id); else next.add(contract.id);
            return next;
          })}>{numberVisible ? "숨기기" : "표기"}</button></span></span>
      <span><strong>{contract.isDraft && !(contract.contractTerms[0]?.wageAmount ?? contract.wageAmount) ? "약정 미입력" : formatCurrency(contract.contractTerms[0]?.wageAmount ?? contract.wageAmount)}</strong>
        <small>{contract.isDraft ? "상세 입력 필요" : `${contract.contractTerms[0]?.wageType ?? contract.wageType} · 조건 ${contract.contractTerms.length || 1}개`}</small></span>
      <ChevronRight size={16} />
    </div>;
  };

  /**
   * The single way to open a screen from navigation (sidebar, top tabs, phone tab bar, back).
   * Lets the screen guards in setActiveView decide (unsaved input, busy saves), then closes what belonged to the previous screen. Returns false when the move was blocked.
   */
  function goTo(view: ViewId): boolean {
    if (!setActiveView(view)) return false;
    if (activeView==='developmentTickets') setTicketOrigin(undefined);
    if (view !== 'inbox') setInboxItemId('');
    const clearRecipient = () => setSelectedRecipientId(null), clearContract = () => setSelectedEmploymentContractId(null);
    const closeRecipientCreate = () => setIsCreatePanelOpen(false), closeContractCreate = () => setIsEmploymentCreatePanelOpen(false);
    switch (view) {
      case 'staffServiceConnections': case 'staffDirectory': break;
      case 'recipients': clearContract(); closeContractCreate(); break;
      case 'periodicChecks': case 'training': case 'staffYearRoster': case 'recipientStatus': clearRecipient(); break;
      case 'employmentContracts': clearRecipient(); closeRecipientCreate(); break;
      case 'work': clearRecipient(); clearContract(); closeRecipientCreate(); closeContractCreate(); setIsQuickAddOpen(false); break;
      default: clearRecipient(); clearContract(); closeRecipientCreate(); closeContractCreate();
    }
    return true;
  }
  /** Opens 받은 연락, at one item when given (digest links and 원래 연락 보기). */
  function openInbox(id?: string) {
    if (activeView === 'inbox' && inboxDirty && !window.confirm('저장하지 않은 확인 입력을 닫고 이동할까요?')) return;
    if (!goTo('inbox')) return;
    setInboxDirty(false);
    setInboxItemId(id ?? '');
  }
  const closeSheet = useCallback(() => setSheetGroup(null), []);
  useViewHistory({ view: activeView, sheet: sheetGroup, go: goTo, closeSheet });

  const intakeDirty = isQuickAddOpen && Boolean(formState.name || formState.birthDate || formState.longTermCareNumber);
  useEffect(()=>{
    if(!intakeDirty)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[intakeDirty]);
  const splitDirectory = !fullDirectory && activeView === 'recipients' && recipientView === 'basic';
  function canSwitchRecipient() {
    if (recipientDetailBusy || isSaving) return false;
    const pending = recipientDetailDirty || intakeDirty;
    return !pending || window.confirm('저장하지 않은 입력을 버리고 이동할까요?');
  }
  function cancelIntake() {
    setIsQuickAddOpen(false);
    closeCreatePanel();
  }
  const recipientPanel = selectedRecipient && <RecipientOverviewPanel identityLabel={labels.get(selectedRecipient.id)} embedded={splitDirectory} key={selectedRecipient.id} recipient={selectedRecipient} users={backofficeUsers} status={getRecipientStatus(selectedRecipient)} initialSection={recipientView==='plan'||planEditingRequested?'plan':'basic'}
        onClose={()=>{
          setSelectedRecipientId(null);
          if(splitDirectory)recipientReturn.returnToRow(selectedRecipient.id);
        }} onSectionChange={()=>setPlanEditingRequested(false)}
        onNavigate={view=>{setActiveView(view,{id:selectedRecipient.id,name:selectedRecipient.name});setSelectedRecipientId(null);}}
        busy={isSaving||assigningRecipientIds.includes(selectedRecipient.id)} onDirty={setRecipientDetailDirty} onBusy={setRecipientDetailBusy}
        renderProfile={(onDirty,onBusy,footerTarget)=><RecipientBasicInfoEditor compact={splitDirectory} recipient={selectedRecipient} users={backofficeUsers} footerTarget={footerTarget} onDirty={onDirty} onBusy={onBusy} onSaved={saved=>{
          if(splitDirectory)recipientReturn.retainContact(saved.id,selectedRecipient.phone,saved.phone);
          updateRecipientList(current=>current.map(person=>person.id===saved.id?saved:person));
        }}/>}
        renderPlan={(onDirty,onBusy)=><RecipientPlanPanel key={`plan-${selectedRecipient.id}`} recipientId={selectedRecipient.id} initiallyEditing={planEditingRequested} onDirty={onDirty} onBusy={onBusy} onSaved={state=>{updateRecipientList(current=>current.map(r=>r.id===selectedRecipient.id?{...r,...(state.current?.notes??state.legacyNotes),planSummary:summarizePlan(state)}:r));showNotification('수급자 계획을 저장했습니다.');}}/>}
        renderDocuments={(onDirty,onBusy)=><RecipientDocuments key={selectedRecipient.id} recipientId={selectedRecipient.id} recipientName={selectedRecipient.name} onDirty={onDirty} onBusy={onBusy}/>}
        managementActions={[...(isRecipientEnabled(selectedRecipient)?[{label:'계약해지',className:'warning-button',disabled:Boolean(selectedRecipient.isDraft),onClick:()=>{setSelectedRecipientId(null);openTerminateDialog(selectedRecipient);}},{label:'수급자 삭제',className:'danger-button',onClick:()=>{setRecipientToDeactivate(selectedRecipient);setDeactivateErrorMessage(null);setSelectedRecipientId(null);}}]:[{label:'계약복구',className:'restore-button',onClick:()=>{setSelectedRecipientId(null);openRestoreDialog(selectedRecipient);}}])]}/>;

  const contractSplit = activeView==='employmentContracts' && !fullContracts;
  const contractWorkspace=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!contractSplit||(!isEmploymentCreatePanelOpen&&!selectedEmploymentContractId))return;
    const article=contractWorkspace.current?.querySelector('article');
    article?.scrollIntoView({block:'nearest'});
    article?.querySelector('.recipient-overview-body')?.scrollTo({top:0});
  },[contractSplit,isEmploymentCreatePanelOpen,selectedEmploymentContractId]);
  useEffect(()=>{
    if(!isEmploymentCreatePanelOpen)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[isEmploymentCreatePanelOpen]);
  const contractDetail = selectedEmploymentContract && (
        <div className="detail-backdrop directory-side-backdrop" role="presentation" onClick={event => {
          if (event.target === event.currentTarget) setSelectedEmploymentContractId(null);
        }}>
          <article className="recipient-overview-dialog directory-side-panel"
            aria-label={`${selectedEmploymentContract.workerName} 근로계약 상세 정보`}>
            <header className="recipient-overview-header">
              <div><small>근로계약서</small><h2>{selectedEmploymentContract.workerName}</h2></div>
              <button type="button" className="icon-button" aria-label="닫기" onClick={() => setSelectedEmploymentContractId(null)}><X size={20} /></button>
            </header>
            <div className="recipient-overview-meta">
              <span>{getEmploymentBirthDate(selectedEmploymentContract) || "생년월일 미등록"} · {formatEmploymentAge(selectedEmploymentContract) ?? "나이 미계산"}</span>
              <span>{selectedEmploymentContract.workerPhone ?? "전화번호 미등록"}</span>
              <em className="recipient-directory-status">{getEmploymentContractStatus(selectedEmploymentContract, employmentCurrentYear).label}</em>
            </div>
            <div className="recipient-overview-body">
              <section className="recipient-overview-card">
                <div className="recipient-overview-card-heading"><h3>계약 요약</h3></div>
                <dl className="recipient-overview-facts">
                  <div><dt>계약 기간</dt><dd>{formatEmploymentPeriod(selectedEmploymentContract)}</dd></div>
                  <div><dt>대표 금액</dt><dd>{selectedEmploymentContract.isDraft && !(selectedEmploymentContract.contractTerms[0]?.wageAmount ?? selectedEmploymentContract.wageAmount)
                    ? "약정 미입력" : formatCurrency(selectedEmploymentContract.contractTerms[0]?.wageAmount ?? selectedEmploymentContract.wageAmount)}</dd></div>
                </dl>
              <div className="detail-actions">
                <button type="button" className="secondary-button"
                  onClick={() => openEmploymentRenewalPanel(selectedEmploymentContract, true)}>
                  <Pencil size={17} />
                  {selectedEmploymentContract.isDraft ? "상세 정보 입력" : "계약 수정"}
                </button>
                <button type="button" className="primary-button"
                  disabled={Boolean(selectedEmploymentContract.isDraft)}
                  title={selectedEmploymentContract.isDraft ? "상세 정보 등록 후 갱신할 수 있습니다." : undefined}
                  onClick={() => selectedContractProfile ? openStaffContract(selectedContractProfile, selectedEmploymentContract) : openEmploymentRenewalPanel(selectedEmploymentContract)}>
                  <Plus size={17} />
                  추가/갱신계약
                </button>
                {selectedEmploymentContract.enabled && (
                  <button
                    type="button"
                    className="danger-button"
                    onClick={() => {
                      setEmploymentContractToDeactivate(selectedEmploymentContract);
                      setEmploymentDeactivateErrorMessage(null);
                    }}
                  >
                    <Trash2 size={17} />
                    계약 삭제
                  </button>
                )}
              </div>
              </section>

            {selectedContractProfile && <section className="recipient-overview-card">
              <h3>직원 기초정보</h3>
              <dl className="recipient-overview-facts">
                {[
                  ['이름', selectedContractProfile.name], ['생년월일', selectedContractProfile.birth],
                  ['연락처', selectedContractProfile.phone], ['직종', selectedContractProfile.job],
                  ['재직 상태', selectedContractProfile.status], ['입사일', selectedContractProfile.start],
                  ['퇴사일', selectedContractProfile.end], ['희망이음 직원번호', selectedContractProfile.hopeStaffNumber]
                ].filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
              </dl>
            </section>}

            <section className="employment-history recipient-overview-card" aria-label="근로자 계약 이력">
              <h3>계약 이력 ({selectedWorkerHistory.length}건)</h3>
              {selectedWorkerHistory.map((history, index) => (
                <button type="button" className="employment-history-item" key={history.id}
                  aria-pressed={history.id === selectedEmploymentContract.id}
                  onClick={() => setSelectedEmploymentContractId(history.id)}>
                  <span>{formatEmploymentPeriod(history)}</span>
                  <span>{index === 0 ? "최신 계약" : "이전 계약"} · {getEmploymentContractStatus(history, employmentCurrentYear).label}</span>
                  <span>{history.id === selectedEmploymentContract.id ? "선택됨" : "상세 보기"}</span>
                </button>
              ))}
            </section>

            <section className="recipient-overview-card">
              <EmploymentConditionsDetails contract={selectedEmploymentContract} recipients={recipients} />
            </section>
            <details className="recipient-overview-reference">
              <summary>근로계약 관련 서류</summary>
              <EmploymentContractAttachments key={selectedEmploymentContract.id} />
            </details>
            {employmentContractDetailSections.map((section) => (
                <details className="recipient-overview-reference" key={section.title}>
                  <summary>{section.title}</summary>
                  <dl className="recipient-overview-facts">
                    {section.fields.map((field) => (
                      <div key={field.label}>
                        <dt>{field.label}</dt>
                        <dd>{field.value(selectedEmploymentContract) || "미등록"}</dd>
                      </div>
                  ))}
                  </dl>
                </details>
              ))}
            </div>
          </article>
        </div>
      );
  const contractEditor = isEmploymentCreatePanelOpen && <EmploymentContractFormPanel embedded={contractSplit} addEmploymentTerm={addEmploymentTerm} closeEmploymentCreatePanel={cancelContractEditor} employmentFormErrorMessage={employmentFormErrorMessage} employmentFormState={employmentFormState} employmentRenewalSource={employmentRenewalSource} handleCreateEmploymentContract={handleCreateEmploymentContract} includeWorkConditions={includeWorkConditions} isEditingEmploymentContract={isEditingEmploymentContract} isEmploymentSaving={isEmploymentSaving} recipients={recipients} removeEmploymentTerm={removeEmploymentTerm} serviceConditionMode={serviceConditionMode} setIncludeWorkConditions={setIncludeWorkConditions} setShowContractIdentity={setShowContractIdentity} showContractIdentity={showContractIdentity} staffContractSource={staffContractSource} updateEmploymentCondition={updateEmploymentCondition} updateEmploymentFormField={updateEmploymentFormField} updateEmploymentTermField={updateEmploymentTermField} />;

  return (
    <div className={`app-shell sidebar-preview${topNavigation ? ' nav-top' : ''}`}>
      {notification && (
        <div key={notification.id} className="top-notification" role="status" aria-live="polite">
          <ClipboardCheck size={19} aria-hidden="true" />
          <span>{notification.message}</span>
        </div>
      )}
      <header className="app-header">
        <div className="brand">
            <div className="sidebar-identity">
              <strong>miso</strong>
              <span>센터 운영 백오피스</span>
            </div>
        </div>
        <div className="header-actions">
          <div className="google-account">
            <UserRound size={17} aria-hidden="true" />
            <span><strong>{authUser.name}</strong><small>{authUser.email}</small></span>
            <button type="button" className="secondary-button" onClick={() => void onSignOut()}>로그아웃</button>
          </div>
          <TopNavigationContext.Provider value={topNavigation ? { openGroup: openNavGroup, setOpenGroup: setOpenNavGroup } : null}>
          <nav className="view-tabs sidebar-group-navigation" aria-label="관리 메뉴">
            {navGroups.map(group =>
              <SidebarGroup key={group.id} title={group.title} active={group.views.includes(activeView)}>
                {group.views.map(view => { const Icon = viewIcons[view]; return (
                  <button key={view} type="button" className={activeView === view ? 'is-active' : ''}
                    aria-current={activeView === view ? 'page' : undefined} onClick={() => goTo(view)}>
                    <Icon size={16} aria-hidden="true" />{viewTitles[view]}{view === 'inbox' && inboxUnreviewed ? <span className="nav-badge">미확인 {inboxUnreviewed}</span> : null}
                  </button>); })}
              </SidebarGroup>)}
          </nav>
          </TopNavigationContext.Provider>
          <button type="button" className="nav-layout-toggle" aria-pressed={navLayout === 'top'} title={navLayout === 'top' ? '메뉴를 왼쪽 사이드바로 보기' : '메뉴를 위쪽 탭으로 보기'}
            onClick={() => setNavLayout(value => value === 'top' ? 'side' : 'top')}>
            {navLayout === 'top' ? <PanelLeft size={16} aria-hidden="true" /> : <PanelTop size={16} aria-hidden="true" />}<span>{navLayout === 'top' ? '사이드바로 보기' : '상단 탭으로 보기'}</span>
          </button>
          <div className="runtime-badge">
            <Database size={16} />
            Supabase Postgres
          </div>
        </div>
      </header>
      {import.meta.env.DEV && <div className="development-indicator" role="note" aria-label="개발 환경">DEV · 개발 환경</div>}

      <main className="main-content">
        {ticketOrigin && activeView!=='developmentTickets' && <div className="ticket-return">
          <button className="secondary-button" onClick={()=>goTo('developmentTickets')}>← {ticketOrigin} 돌아가기</button>
          <button className="secondary-button" onClick={()=>setTicketOrigin(undefined)}>바로가기 닫기</button>
        </div>}
        <Suspense fallback={<p role="status" className="screen-loading">화면을 불러오는 중입니다.</p>}>
        <MonthNavigation.Provider value={{jump:monthJump,go:jump=>{
          const view=['저장 대장 미반영','근무시간','청구 대조'].includes(jump.target)?'payroll':jump.target==='배정 미연결'?'staffServiceConnections':'rfid';
          if(goTo(view)){setServiceMonth(jump.month);setMonthJump(jump);}
        }}}>
        <WorkOperationStatus/>
        {activeView !== 'work' && activeView !== 'records' && <LocationBar view={activeView}/>}
        {copayLinkBusy && <p className="copay-link-status" role="status">수급자 기초정보를 확인하고 있습니다.</p>}
        {(copayLinkError || copayPendingLink) && !copayRecipientPicker && <div className="error-banner" role="alert">{copayLinkError || '수급자 정보는 저장되었습니다. 종합현황 연결을 확인하고 있습니다.'}{copayPendingLink ? <button type="button" className="secondary-button" disabled={copayLinkBusy} onClick={()=>void retryCopayRecipientLink()}>종합현황 연결 다시 시도</button> : <button type="button" className="secondary-button" disabled={copayLinkBusy} onClick={()=>setCopayLinkError('')}>알림 닫기</button>}</div>}
        {copayOpened && <section className="copay-management-panel" hidden={activeView!=="copay"}><ScreenGuide view="copay"/><Suspense fallback={<p role="status" className="screen-loading">화면을 불러오는 중입니다.</p>}><CopayManagement key={balanceRequest} balanceOnly={balanceRequest>0} onDirty={setCopayDirty} onBusy={setCopayBusy} onRecipient={row=>void openCopayRecipient(row)} recipientRevision={copayRecipientRevision} active={activeView==='copay'}/></Suspense></section>}
        {activeView === "quickRegister" ? <QuickRegister recipients={recipients} users={socialWorkers}
          loading={isLoading} loadError={errorMessage} reload={()=>void fetchRecipients(false)}
          onDirty={setRegisterDirty} onBusy={setRegisterBusy}
          onSaved={(saved,another)=>{
            updateRecipientList(list=>[...list.filter(item=>item.id!==saved.id),saved]);
            showNotification(saved.name+(saved.isDraft?' 님을 임시저장했습니다.':' 님을 등록했습니다.'));
            if(!another){setSelectedStatus('전체');setIsQuickAddOpen(false);goTo('recipients');}
          }}/> : activeView === "staffDirectory" ? <StaffDirectory leaveGuard={staffCanLeave} key={staffDirectoryRefresh} contracts={employmentContracts}
          loading={isEmploymentLoading} error={employmentErrorMessage} onReload={() => void fetchEmploymentContracts()}
          onOpenContract={contract => setSelectedEmploymentContractId(contract.id)} onCreateContract={openStaffContract} /> :
        activeView === "staffServiceConnections" ? <StaffServiceConnections key={recipientHandoff?.id ?? 'all'} initialRecipient={recipientHandoff ?? undefined} contracts={employmentContracts} recipients={recipients}
          loading={isEmploymentLoading||isLoading} error={employmentErrorMessage||errorMessage}
          onDirty={setServiceDirty} onBusy={setServiceBusy} onManageStaff={() => setActiveView('staffDirectory')}
          onReload={() => {void fetchEmploymentContracts();void fetchRecipients();}} onEdit={contract => {
            setServiceConditionMode(!contract.isDraft); openEmploymentRenewalPanel(contract,true);
          }} /> : activeView === "payroll" ? <Payroll onDirty={setPayrollDirty} onBusy={setPayrollBusy}/> : activeView === "training" ? <StaffTraining onDirty={setTrainingDirty} onBusy={setTrainingBusy}/> : activeView === "recipientStatus" ? <RecipientStatus onDirty={setRecipientStatusDirty} onOpenMatching={() => goTo('staffServiceConnections')} onOpenServices={() => goTo('recipientServices')}/> : activeView === "staffYearRoster" ? <StaffYearRoster onOpenStaffDirectory={() => goTo('staffDirectory')}/> : activeView === "periodicChecks" ? <RecipientPeriodicChecks recipients={recipients} onDirty={setPeriodicDirty} onBusy={setPeriodicBusy}/> : activeView === "staffCounseling" ? <StaffCounseling onDirty={setCounselingDirty} onBusy={setCounselingBusy}/> : activeView === "operationsDashboard" ? <OperationsDashboard/> : activeView === "documentRegister" ? <DocumentRegister expiring={expiring}/> : activeView === "userManual" ? <UserManual position={manualPosition} navigate={goTo}/> : activeView === "userChecklist" ? <UserChecklist key={authUser.id} userId={authUser.id}/> : activeView === "careSettings" ? <CareSettings onDirty={setCareDirty} onBusy={setCareBusy}/> : activeView === "designGallery" ? <DesignGallery userId={authUser.id} navigate={goTo}/> : activeView === "payrollReconcile" ? <PayrollReconcile/> : activeView === "claimPrep" ? <ClaimPrep navigate={goTo}/> : activeView === "signLedger" ? <SignLedger onDirty={setLedgerDirty} onBusy={setLedgerBusy}/> : activeView === "memoSort" ? <MemoSort authUser={authUser} navigate={goTo}/> : activeView === "developmentTickets" ? <DevelopmentTickets key={authUser.id} userId={authUser.id} origin={ticketOrigin} navigate={(view,id)=>{
            if(goTo(view))setTicketOrigin(id);
          }}/> : activeView === "evaluation" ? <EvaluationAnalysis/> : activeView === "institution" ? <InstitutionResources onDirty={setInstitutionDirty} onBusy={setInstitutionBusy}/> : activeView === "prospects" ? <ProspectManagement key={recipientHandoff?.id||'all'} initialProspectId={recipientHandoff?.id} onNavigate={view=>{if(isViewId(view))goTo(view);}} onDirty={setProspectDirty} onBusy={setProspectBusy} onRecipientsChanged={()=>void fetchRecipients(true)}/> : activeView === "visits" ? <section className="work-hub"><WorkVisits showRemaining={showRemaining} key={recipientHandoff?.id||'all'} initialRecipient={recipientHandoff??undefined} onBusy={setVisitsBusy} onDirty={setVisitsDirty}/></section> : activeView === "rfid" ? <section className="work-hub"><RfidCompareView onBusy={setRfidBusy} userId={authUser.id} navigate={goTo}/></section> : activeView === "rfidLegacy" ? <section className="work-hub"><WorkRfid onBusy={setRfidBusy} userId={authUser.id} onOpenManual={() => goTo('userManual')} navigate={goTo}/></section> : activeView === "copay" ? null : activeView === "recipientServices" ? <RecipientServiceMonth key={recipientHandoff?.id||'all'} initialRecipient={recipientHandoff??undefined} onDirty={setServiceDirty} onBusy={setServiceBusy}/> : activeView === "records" ? <StaffRecords onDirty={setRecordsDirty} userId={authUser.id} onOpenManual={() => goTo('userManual')}/> : activeView === "work" ? <WorkHub onOpenInbox={openInbox} onOpenMemoSort={() => goTo('memoSort')}>
            <TodayBoard navigate={(view,ref) => { if(ref){if(setActiveView(view,{id:ref,name:''}))setSelectedRecipientId(null);}else goTo(view); }}/>
            <TodayDashboard copayDirty={copayDirty||copayBusy} open={(dest,month)=>{
              if(dest==='직원'||dest==='수급자'){
                if(goTo('documentRegister'))setExpiring(dest);
              }else if(goTo(dest)){
                if(dest==='copay'&&(copayDirty||copayBusy))return;
                setServiceMonth(month);
                if(dest==='visits')setShowRemaining(true);
                if(dest==='copay')setBalanceRequest(n=>n+1);
              }
            }}/>
          </WorkHub> : activeView === "inbox" ? <Inbox key={inboxItemId || 'list'} initialItemId={inboxItemId || undefined} onOpenBoard={() => goTo('work')} onDirty={setInboxDirty} onBusy={setInboxBusy} onSummary={setInboxUnreviewed}/> : activeView === "recipients" ? (
          <section className="recipient-directory-workspace">
        <PageHeading guide="recipients" title={viewTitles.recipients}>
          <div className="heading-actions">
            <button type="button" className="secondary-button" disabled={recipientDetailDirty||recipientDetailBusy||isQuickAddOpen} onClick={()=>setOwnerPanel(true)}>담당자 관리</button>
            <button type="button" className="secondary-button" onClick={()=>setIsRecipientImportOpen(true)}>엑셀로 등록·업데이트</button><button type="button" className="secondary-button" onClick={()=>setIsCarePlanImportOpen(true)}>롱텀케어 계획 가져오기</button>
            <button type="button" className="secondary-button" onClick={() => setIsRecipientGridOpen(true)}>
              <Plus size={18} /> 표로 여러 명 입력
            </button>

            <button
              type="button"
              className="primary-button"
              onClick={() => {
                if (isQuickAddOpen || !canSwitchRecipient()) return;
                setSelectedRecipientId(null);
                setFullDirectory(false);
                setRecipientView("basic");
                closeCreatePanel();
                setFormState({...emptyRecipientForm,careGrade:""});
                setIsQuickAddOpen(true);
              }}
            >
              <Plus size={18} />
              수급자 추가
            </button>

          </div>
        </PageHeading>
        {ownerPanel&&<RecipientOwners users={backofficeUsers} close={()=>setOwnerPanel(false)} refresh={()=>fetchRecipients()}/>}
        <div className="recipient-directory-summary">{([{key:'all',label:'등록 명부',count:enabledRecipientCount},{key:'renewal',label:'기간 확인 필요',count:renewalCount},{key:'unassigned',label:'담당 미배정',count:recipients.filter(r=>isRecipientEnabled(r)&&!r.assignedBackofficeUserId).length},{key:'draft',label:'정보 보완 필요',count:recipients.filter(r=>r.isDraft).length}] as const).map(item=><button type="button" key={item.key} aria-pressed={recipientAttention===item.key&&(item.key!=='all'||serviceFilter==='all'&&selectedStatus==='전체'&&selectedAssignedUserId==='all'&&showEnabledOnly&&!searchQuery.trim())} onClick={()=>{setSearchQuery('');setServiceFilter('all');setRecipientAttention(item.key);setSelectedStatus('전체');setSelectedAssignedUserId('all');setShowEnabledOnly(item.key!=='draft');}}><span>{item.label}</span><strong>{item.count}<small>명</small></strong></button>)}</div>
        <nav className="app-navigation-tabs recipient-directory-tabs" aria-label="수급자 보기">{([['basic','기본·연락처'],['validity','기간·갱신'],['plan','돌봄·계획']] as const).map(([value,label])=><button type="button" key={value} aria-current={recipientView===value?'page':undefined} onClick={()=>{if(value===recipientView||!canSwitchRecipient())return; if(isQuickAddOpen)cancelIntake(); setSelectedRecipientId(null);setRecipientView(value);}}>{label}</button>)}</nav>

        {errorMessage && (
          <div className="error-banner" role="alert">
            <AlertTriangle size={20} />
            <div>
              <strong>{hasRecipients ? "최신 정보를 불러오지 못했습니다." : "API 서버 연결을 확인하세요."}</strong>
              <p>{errorMessage}</p>
            </div>
            <button type="button" className="icon-button" onClick={() => {setScheduleRetry(n=>n+1);void fetchRecipients();}}>
              <RefreshCw size={18} />
              <span className="sr-only">다시 시도</span>
            </button>
          </div>
        )}

                <section aria-labelledby="recipient-list-title">
          <div className="list-toolbar">
            <div>
              <h2 id="recipient-list-title">수급자 목록</h2>
              {recipientView==='basic'&&<button type="button" className="secondary-button" onClick={()=>{
                if(!canSwitchRecipient())return;
                if(isQuickAddOpen)cancelIntake();
                setSelectedRecipientId(null);
                setFullDirectory(!fullDirectory);
              }}>{fullDirectory?'분할 보기':'명단 전체 보기'}</button>}
              {recipientView==='plan'&&<span>수급자를 선택하면 현재 제공계획과 다음 작성 일정을 확인할 수 있습니다.</span>}
            </div>
            <div className="toolbar-controls">
              <select className="filter-select" aria-label="담당 사회복지사 필터" value={selectedAssignedUserId} onChange={(event) => {setSelectedAssignedUserId(event.target.value);setRecipientAttention('all');}}>
                <option value="all">담당자 전체</option><option value="none">담당 미배정</option>
                {backofficeUsers.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
              </select>
              <select className="filter-select" aria-label="계약 상태 필터" value={selectedStatus} onChange={(event) => {setSelectedStatus(event.target.value as RecipientStatus | "전체");setRecipientAttention('all');}}>
                {(["전체", "정보입력중", "급여시작", "급여제공중", "급여갱신필요", "계약종료예정", "계약종료"] as const).map((status) => <option key={status} value={status}>{status === "전체" ? "상태 전체" : status === "정보입력중" ? "정보 입력 중" : status}</option>)}
              </select>

              <label className="valid-toggle">
                <input
                  type="checkbox"
                  checked={showEnabledOnly}
                  onChange={(event) => setShowEnabledOnly(event.target.checked)}
                />
                <span>활성 명부만</span>
              </label>
              <select className="filter-select" aria-label="서비스 일정 필터" value={serviceFilter} onChange={e=>setServiceFilter(e.target.value)}>
                <option value="all">서비스 전체</option>
                <option value="planned" disabled={!scheduled}>{Number(currentMonth.slice(5))}월 일정 등록</option>
                <option value="paused">일시정지</option>
              </select>
              <DirectorySearch label="수급자 검색" placeholder="이름·연락처·주소·보호자 검색"
                value={searchQuery} onChange={setSearchQuery} clearFilters={() => {
                  setSelectedAssignedUserId('all');
                  setSelectedStatus('전체');
                  setShowEnabledOnly(false);
                  setServiceFilter('all');
                  setRecipientAttention('all');
                }}/>
            </div>
            {scheduleError&&<button type="button" onClick={()=>setScheduleRetry(n=>n+1)}>일정 조회 실패 · 다시 조회</button>}
            <details className="recipient-sort-settings">
              <summary>목록 정렬 · {prioritize&&'이달 일정 우선 · '}
                {recipientSortFields.find(option=>option.value===recipientSort.field)?.label}
                {recipientSort.direction==='asc'?' 오름차순':' 내림차순'}
              </summary>
              <div className="recipient-directory-sort" role="group" aria-label="수급자 목록 정렬">
                <label><input type="checkbox" checked={prioritize} onChange={e=>setPrioritize(e.target.checked)}/>이달 일정 우선</label>
                <label>정렬 기준<select className="filter-select" aria-label="수급자 정렬 기준"  value={recipientSort.field} onChange={event=>setRecipientSort(current=>({...current,field:event.target.value as RecipientSortField}))}>
                  {recipientSortFields.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
                </select></label>
                <div className="recipient-directory-sort-direction" role="group" aria-label="정렬 방향">
                  <button type="button" aria-pressed={recipientSort.direction==='asc'} onClick={()=>setRecipientSort(current=>({...current,direction:'asc'}))}>↑ 오름차순</button>
                  <button type="button" aria-pressed={recipientSort.direction==='desc'} onClick={()=>setRecipientSort(current=>({...current,direction:'desc'}))}>↓ 내림차순</button>
                </div>
                <span>미입력 항목은 마지막에 표시합니다.</span>
              </div>
            </details>
          </div>

          {splitDirectory ? (
            <div className="recipient-split directory-master-detail">
              <aside ref={recipientReturn.list} aria-label="수급자 선택">
                <strong>수급자 {filteredRecipients.length}명</strong>
                {filteredRecipients.length===0 && <p>{isLoading?'불러오는 중입니다.':'표시할 수급자가 없습니다.'}</p>}
                {filteredRecipients.map(person=>(
                  <button key={person.id} data-directory-id={person.id} type="button" aria-pressed={selectedRecipientId===person.id}
                    disabled={recipientDetailBusy||isSaving}
                    onClick={()=>{
                      if(selectedRecipientId===person.id||!canSwitchRecipient())return;
                      if(isQuickAddOpen)cancelIntake();
                      setPlanEditingRequested(false);
                      setSelectedRecipientId(person.id);
                    }}>
                    <strong>{person.name}</strong><span>{person.careGrade}</span>
                    {person.servicePaused&&<small>일시정지</small>}
                    {scheduled?.has(person.id)&&<small>이달 일정 등록</small>}
                    {renewalLabel(getRecipientStatus(person))&&<small>{renewalLabel(getRecipientStatus(person))}</small>}
                    <small>{[person.birthDate,labels.get(person.id)].filter(Boolean).join(' · ')}</small>
                    <small>{person.phone||person.representativePhone||'연락처 미등록'}</small>
                    {person.id===recipientReturn.editedId && <small>연락처 수정됨 · 이전 번호로 검색</small>}
                    {person.isDraft && <span>정보 보완 필요</span>}
                    {!isRecipientEnabled(person)&&<span>비활성</span>}
                  </button>
                ))}
              </aside>
              {isQuickAddOpen && (
          <form className="quick-add-card" onSubmit={event=>void handleCreateRecipient(event,true)}>
            <div className="quick-add-heading">
              <div><strong>수급자 추가</strong><span>이름만으로 시작할 수 있습니다. 저장 후 이곳에서 나머지 정보를 입력하세요.</span></div>
              <button type="button" className="icon-button" aria-label="추가 취소" disabled={isSaving} onClick={()=>{if(canSwitchRecipient())cancelIntake();}}><X size={18} /></button>
            </div>
            <div className="quick-add-grid">
              <label><span>이름</span><input value={formState.name} onChange={(event) => updateFormField("name", event.target.value)} required autoFocus /></label>
              <label><span>생년월일</span><DateInput {...dateInputLimits} value={formState.birthDate} onChange={(event) => updateFormField("birthDate", event.target.value)} /></label>
              <label><span>장기요양인정번호</span><input placeholder="L1234567890" value={formState.longTermCareNumber} onChange={(event) => updateFormField("longTermCareNumber", event.target.value)} /></label>
            </div>
            {formErrorMessage && <p className="quick-error">{formErrorMessage}</p>}
            <div className="quick-add-actions">
              <button className="primary-button" disabled={isSaving}><Save size={17} />{isSaving ? "저장 중" : "임시 저장 후 계속"}</button>
            </div>
          </form>
        )}
              {recipientPanel}
              {!isQuickAddOpen&&!selectedRecipient&&<div className="recipient-prompt"><Users size={32}/><strong>수급자를 선택하세요</strong>연락처와 계약 정보를 확인하고 수정할 수 있습니다.</div>}
            </div>
          ) : !hasRecipients && (isLoading || errorMessage) ? (
            isLoading ? <p role="status">수급자 목록을 불러오는 중입니다.</p> : null
          ) : filteredRecipients.length === 0 ? (
            <div className="empty-state">
              <Users size={30} />
              <p>{searchQuery ? "검색 결과가 없습니다." : "표시할 수급자가 없습니다."}</p>
            </div>
          ) : (
            <RecipientList labels={labels} scheduled={scheduled} recipients={filteredRecipients} view={recipientView} users={backofficeUsers} status={getRecipientStatus}
              open={r=>{setPlanEditingRequested(false);setSelectedRecipientId(r.id);}} edit={r=>{if(recipientView==='plan'){setPlanEditingRequested(true);setSelectedRecipientId(r.id);}else openRecipientEditPanel(r);}}
              remove={r=>{setRecipientToDeactivate(r);setDeactivateErrorMessage(null);}}
              assign={(r,id)=>void handleAssignedBackofficeUserUpdate(r,id)} assigning={assigningRecipientIds} errors={assignmentErrors} />
          )}
        </section>
          </section>
        ) : (
          <section className="recipient-directory-workspace">
            <PageHeading guide="employmentContracts" title={viewTitles.employmentContracts} description="근로자의 계약 기간, 근무시간, 임금과 보험 정보를 기록하고 확인합니다.">
              <div className="heading-actions">
                <button type="button" className="secondary-button" disabled={isEmploymentCreatePanelOpen} onClick={() => setIsEmploymentGridOpen(true)}>
                  <Plus size={18} /> 표로 여러 명 입력
                </button>


                <button
                  type="button"
                  className="primary-button" disabled={isEmploymentCreatePanelOpen}
                  onClick={() => {
                    setFullContracts(false);
                    setSelectedEmploymentContractId(null);
                    setIsEditingEmploymentContract(false);
                    setEmploymentRenewalSource(null);
                    setEmploymentFormState({ ...emptyEmploymentContractForm, terms: [createEmptyEmploymentTerm()] });
                    setEmploymentFormErrorMessage(null);
                    setIncludeWorkConditions(true);
                    setIsEmploymentCreatePanelOpen(true);
                  }}
                >
                  <Plus size={18} />
                  근로계약 등록
                </button>
              </div>
            </PageHeading>

            {employmentErrorMessage && (
              <div className="error-banner" role="alert">
                <AlertTriangle size={20} />
                <div>
                  <strong>{hasEmploymentContracts ? "최신 정보를 불러오지 못했습니다." : "API 서버 연결을 확인하세요."}</strong>
                  <p>{employmentErrorMessage}</p>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => void fetchEmploymentContracts()}
                >
                  <RefreshCw size={18} />
                  <span className="sr-only">다시 시도</span>
                </button>
              </div>
            )}

            {contractStaffError && <div className="error-banner" role="alert">{contractStaffError}
              <button type="button" className="secondary-button" onClick={() => void reloadContractStaff()}>다시 불러오기</button>
            </div>}
            {fullContracts && staffAwaitingContracts.length > 0 && <section className="recipient-overview-card">
              <h2>근로계약 미등록 직원</h2>
              {staffAwaitingContracts.map(profile => <div className="staff-contract-row" key={profile.id}>
                <span><strong>{profile.name}</strong>{[profile.job, profile.birth, profile.phone].filter(Boolean).map(value => ` · ${value}`).join('')}</span>
                <button type="button" className="secondary-button" onClick={() => openStaffContract(profile)}>근로계약 작성</button>
              </div>)}
            </section>}
            <section aria-labelledby="employment-contract-list-title">
              <div className="list-toolbar">
                <div>
                  <h2 id="employment-contract-list-title">근로계약 목록</h2>
                  <button type="button" className="secondary-button" disabled={isEmploymentCreatePanelOpen}
                    onClick={()=>{setSelectedEmploymentContractId(null);setFullContracts(!fullContracts);}}>
                    {fullContracts?'분할 보기':'명단 전체 보기'}
                  </button>
                  <span>{employmentCurrentYear}년 유효 계약 {enabledEmploymentContractCount}건 · 계약 시작일 최신순</span>
                </div>
                <div className="toolbar-controls">
                  <select className="filter-select" aria-label="근로계약 등록 상태" value={employmentRegistrationFilter}
                    onChange={(event) => { setEmploymentRegistrationFilter(event.target.value); if (event.target.value === "draft") setShowEnabledEmploymentOnly(false); }}>
                    <option value="all">등록 상태 전체</option><option value="draft">정보 입력 중</option><option value="complete">등록 완료</option>
                  </select>
                  <label className="valid-toggle">
                    <input
                      type="checkbox"
                      checked={showEnabledEmploymentOnly}
                      onChange={(event) => setShowEnabledEmploymentOnly(event.target.checked)}
                    />
                    <span>올해 유효 계약만</span>
                  </label>
                  <label className="search-box">
                    <Search size={18} />
                    <input
                      type="search"
                      value={employmentSearchQuery}
                      onChange={(event) => setEmploymentSearchQuery(event.target.value)}
                      placeholder="이름, 주민번호, 전화번호 검색"
                    />
                  </label>
                </div>
              </div>

              {contractSplit ? <div ref={contractWorkspace} className="recipient-split contract-split">
                <aside aria-label="근로자 선택">
                  {staffAwaitingContracts.length>0&&<strong>계약 미등록 · {staffAwaitingContracts.length}명</strong>}
                  {staffAwaitingContracts.map(profile=><button type="button" key={profile.id} disabled={isEmploymentCreatePanelOpen}
                    onClick={()=>openStaffContract(profile)}>
                    <strong>{profile.name}</strong><span>계약 작성</span><small>{[profile.job,profile.birth,profile.phone].filter(Boolean).join(' · ')}</small>
                  </button>)}
                  <strong>근로계약 · {employmentWorkerGroups.length}명</strong>
                  {employmentWorkerGroups.length===0&&<p>{isEmploymentLoading?'불러오는 중입니다.':'표시할 계약이 없습니다.'}</p>}
                  {employmentWorkerGroups.map(group=>{
                    const contract=group.find(item=>item.id===selectedEmploymentContractId)??group[0];
                    return <button type="button" key={contract.id} disabled={isEmploymentCreatePanelOpen}
                      aria-pressed={selectedEmploymentContractId===contract.id}
                      onClick={()=>setSelectedEmploymentContractId(contract.id)}>
                      <strong>{contract.workerName}</strong><span>{contract.isDraft?'입력 중':getEmploymentContractStatus(contract,employmentCurrentYear).label}</span>
                      <small>{contract.workerPhone||getEmploymentBirthDate(contract)||'연락처 미등록'}</small>
                      <small>{contract.contractStartDate||'시작일 미입력'} ~ {contract.contractEndDate||'종료일 미입력'}</small>
                    </button>;
                  })}
                </aside>
                {contractEditor}
                {contractDetail}
                {!isEmploymentCreatePanelOpen&&!selectedEmploymentContract&&<div className="recipient-prompt">
                  <Briefcase size={32}/><strong>근로자를 선택하세요</strong>계약을 확인하거나 미등록 직원의 계약을 작성할 수 있습니다.
                </div>}
              </div> : !hasEmploymentContracts && (isEmploymentLoading || employmentErrorMessage) ? (
                isEmploymentLoading ? <p role="status">근로계약 목록을 불러오는 중입니다.</p> : null
              ) : filteredEmploymentContracts.length === 0 ? (
                <div className="empty-state">
                  <Briefcase size={30} />
                  <p>{employmentSearchQuery ? "검색 결과가 없습니다." : "표시할 근로계약이 없습니다."}</p>
                </div>
              ) : (
                <div className="recipient-directory-list">
                  <div className="recipient-directory-columns" aria-hidden="true">
                    <span>근로자 · 연락처</span><span>계약 기간 · 상태</span><span>주민번호</span><span>대표 금액</span><span />
                  </div>
                  <ul className="directory-contract-groups">
                    {employmentWorkerGroups.map((contracts) => {
                      const contract = contracts[0];
                      const workerKey = getWorkerKey(contract);
                      const expanded = expandedEmploymentWorkerIds.has(workerKey);
                      return (
                      <li key={workerKey} className={`employment-worker-group ${expanded ? "is-expanded" : ""}`}>
                        {renderEmploymentContractRow(contract, true)}
                        {contracts.length > 1 && (
                          <div className="employment-list-history">
                            <button type="button" className="secondary-button"
                              aria-expanded={expanded} aria-controls={`employment-history-${contract.id}`}
                              onClick={() => setExpandedEmploymentWorkerIds((previous) => {
                                const next = new Set(previous);
                                if (next.has(workerKey)) next.delete(workerKey); else next.add(workerKey);
                                return next;
                              })}>
                              계약 {contracts.length}건 · {expanded ? "이전 계약 접기" : "이전 계약 펼치기"}
                            </button>
                            <div id={`employment-history-${contract.id}`} hidden={!expanded}>
                              {contracts.slice(1).map((history) => (
                                <div key={history.id}>{renderEmploymentContractRow(history, false)}</div>
                              ))}
                            </div>
                          </div>
                        )}
                      </li>
                    ); })}
                  </ul>
                </div>
              )}
            </section>
          </section>
        )}
        </MonthNavigation.Provider>
        </Suspense>
      </main>
      {!wideScreen && <MobileTabBar active={activeView} sheetGroup={sheetGroup} onOpenSheet={setSheetGroup} onGo={goTo} badges={inboxUnreviewed ? { inbox: `미확인 ${inboxUnreviewed}` } : undefined}
        account={{ name: authUser.name, email: authUser.email, onSignOut: () => void onSignOut() }} />}

      {isEmploymentGridOpen && <BasicEntryGrid mode="employment" existingContracts={employmentContracts}
        onClose={() => setIsEmploymentGridOpen(false)} onContractsSaved={(saved) => {
          updateEmploymentList((current) => [...current.filter((contract) => !saved.some((item) => item.id === contract.id)), ...saved]);
          setIsEmploymentGridOpen(false); if (!setActiveView("employmentContracts")) return; setEmploymentSearchQuery("");
          setShowEnabledEmploymentOnly(false); setEmploymentRegistrationFilter("draft");
          showNotification(`${saved.length}건의 기본 정보를 저장했습니다. 이름을 눌러 상세 정보를 보완해 주세요.`);
        }} />}

      {isCarePlanImportOpen&&<Suspense fallback={null}><CarePlanImport onClose={()=>setIsCarePlanImportOpen(false)} onApplied={()=>{setRecipientAttention('all');setSelectedStatus('전체');setSearchQuery('');setSelectedAssignedUserId('all');setShowEnabledOnly(false);void fetchRecipients();}} onFollowup={()=>{setIsCarePlanImportOpen(false);setIsRecipientImportOpen(true);}} onView={()=>{setIsCarePlanImportOpen(false);setRecipientView('plan');}}/></Suspense>}
      {isRecipientImportOpen&&<Suspense fallback={null}><RecipientImport onClose={()=>setIsRecipientImportOpen(false)} onApplied={result=>{setIsRecipientImportOpen(false);setRecipientAttention('all');setSelectedStatus('전체');setSearchQuery('');setSelectedAssignedUserId('all');setShowEnabledOnly(false);void fetchRecipients();showNotification(`신규 ${result.created}명 등록 · ${result.updated}명 업데이트를 완료했습니다.`);}}/></Suspense>}

      {isRecipientGridOpen && <BasicEntryGrid existing={recipients}
        onClose={() => setIsRecipientGridOpen(false)} onSaved={(saved) => {
          updateRecipientList((current) => [...current.filter((recipient) => !saved.some((item) => item.id === recipient.id)), ...saved]);
          setIsRecipientGridOpen(false);
          if (!setActiveView("recipients")) return; setRecipientAttention('all');setSelectedStatus("정보입력중"); setShowEnabledOnly(true);
          setSearchQuery(""); setSelectedAssignedUserId("all");
          showNotification(`${saved.length}명의 기본 정보를 저장했습니다. 이름을 눌러 상세 정보를 보완해 주세요.`);
        }} />}

      {!splitDirectory && recipientPanel}

      {!contractSplit && contractDetail}

      {copayRecipientPicker && <CopayRecipientPicker row={copayRecipientPicker.row} recipients={copayRecipientPicker.recipients} busy={copayLinkBusy} error={copayLinkError} onChoose={recipient=>void chooseCopayRecipient(recipient)} onCreate={()=>beginCopayRecipientRegistration(copayRecipientPicker.row)} onClose={()=>{if(!copayLinkBusy){setCopayRecipientPicker(null);setCopayLinkError('');}}}/>}
      {isCreatePanelOpen && <RecipientFormPanel closeCreatePanel={closeCreatePanel} copayRecipientOrigin={copayRecipientOrigin} editingRecipientId={editingRecipientId} formErrorMessage={formErrorMessage} formErrorRef={formErrorRef} formState={formState} handleCreateRecipient={handleCreateRecipient} isSaving={isSaving} recipients={recipients} updateFormField={updateFormField} />}

      {!contractSplit && contractEditor}

      {recipientToDeactivate && <ConfirmDialog id="deactivate" title="수급자 정보 삭제"
        description={<>{recipientToDeactivate.name} 수급자 정보를 삭제하시겠습니까? 삭제하면 수급자 명부와 서비스 대상 목록에서 제외됩니다. 기존 계약·청구·수납 이력은 보존됩니다.</>}
        icon={<AlertTriangle size={24} />} error={deactivateErrorMessage} busy={isDeactivating}
        cancelLabel="NO" confirmLabel="YES" busyLabel="삭제 중" confirmClassName="danger-button" confirmIcon={<Trash2 size={17} />}
        onCancel={() => setRecipientToDeactivate(null)} onConfirm={() => void handleDeactivateRecipient()} />}

      {employmentContractToDeactivate && <ConfirmDialog id="employment-deactivate" title="근로계약을 삭제 처리할까요?"
        description={<>{employmentContractToDeactivate.workerName} 근로계약은 실제로 삭제되지 않고 비활성화 상태로 표시됩니다.</>}
        icon={<AlertTriangle size={24} />} error={employmentDeactivateErrorMessage} busy={isEmploymentDeactivating}
        confirmLabel="확인" busyLabel="처리 중" confirmClassName="danger-button" confirmIcon={<Trash2 size={17} />}
        onCancel={() => setEmploymentContractToDeactivate(null)} onConfirm={() => void handleDeactivateEmploymentContract()} />}

      {recipientToTerminate && <ConfirmDialog id="terminate" title="계약해지 처리"
        description={<>{recipientToTerminate.name} 수급자의 장기요양이용계약 만료일을 기록하고 비활성화합니다.</>}
        icon={<FileX2 size={24} />} iconClassName="warning-icon" error={terminationErrorMessage} busy={isTerminating}
        confirmLabel="확인" busyLabel="처리 중" confirmClassName="warning-button" confirmIcon={<FileX2 size={17} />}
        onCancel={closeTerminateDialog} onConfirm={() => void handleTerminateContract()}>
            <label className="alert-field">
              <span>장기요양이용계약 만료일</span>
              <DateInput
                {...dateInputLimits}
                value={terminationExpiredDate}
                min={recipientToTerminate.serviceStartDate}
                onChange={(event) => {
                  setTerminationExpiredDate(limitDateYear(event.target.value));
                  setTerminationErrorMessage(null);
                }} />
            </label>
      </ConfirmDialog>}

      {recipientToRestore && restoreFormState && <ConfirmDialog id="restore" title="계약복구" className="restore-dialog"
        description={<>{recipientToRestore.name} 수급자의 복구 상황을 선택하고 급여 제공 내용을 확인합니다.</>}
        icon={<RotateCcw size={24} />} iconClassName="restore-icon" error={restoreErrorMessage} busy={isRestoring}
        confirmLabel="복구" busyLabel="복구 중" confirmClassName="restore-button" confirmIcon={<RotateCcw size={17} />}
        onCancel={closeRestoreDialog} onConfirm={() => void handleRestoreRecipient()}>
            <div className="restore-options" role="radiogroup" aria-label="계약복구 유형">
              <label>
                <input
                  type="radio"
                  name="restoreType"
                  checked={restoreFormState.restoreType === "paused_return"}
                  onChange={() => updateRestoreField("restoreType", "paused_return")}
                />
                <span>
                  <strong>일시정지 후 복귀</strong>
                  <small>인정서류 변경 없이 기존 급여 제공 내용으로 복구합니다.</small>
                </span>
              </label>
              <label>
                <input
                  type="radio"
                  name="restoreType"
                  checked={restoreFormState.restoreType === "recontracted"}
                  onChange={() => updateRestoreField("restoreType", "recontracted")}
                />
                <span>
                  <strong>해지 후 재계약</strong>
                  <small>인정서류와 급여 제공 기간을 다시 확인합니다.</small>
                </span>
              </label>
            </div>

            {restoreFormState.restoreType === "recontracted" && (
              <div className="restore-date-grid">
                <label className="alert-field">
                  <span>장기요양이용계약 시작일</span>
                  <DateInput
                    {...dateInputLimits}
                    value={restoreFormState.serviceStartDate}
                    onChange={(event) =>
                      updateRestoreField("serviceStartDate", event.target.value)
                    } />
                </label>
                <label className="alert-field">
                  <span>장기요양이용계약 만료일</span>
                  <DateInput
                    {...dateInputLimits}
                    value={restoreFormState.serviceEndDate}
                    onChange={(event) => updateRestoreField("serviceEndDate", event.target.value)} />
                </label>
              </div>
            )}

            <label className="check-row">
              <input
                type="checkbox"
                checked={restoreFormState.documentsConfirmed}
                onChange={(event) =>
                  updateRestoreField("documentsConfirmed", event.target.checked)
                }
              />
              <span>
                <ClipboardCheck size={17} />
                장기요양급여 인정서류와 제공 내용을 확인했습니다.
              </span>
            </label>

            <label className="alert-field">
              <span>메모</span>
              <input
                value={restoreFormState.memo}
                onChange={(event) => updateRestoreField("memo", event.target.value)}
                placeholder="복구 사유나 확인 내용을 입력"
              />
            </label>
      </ConfirmDialog>}
    </div>
  );
}

export default App;
