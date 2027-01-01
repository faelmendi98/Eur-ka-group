/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect */
"use client";

import {
  Fragment,
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { boardDropPosition } from "./board-drag";
import {
  groupAssignedTasksByProject,
  isParticipantTask,
} from "./participant-tasks";
import { isPendingPlatformUser } from "./admin-users";
import LandingPage from "./landing-page";
import GuiEditor from "./gui-editor";
import { GuiCopy, GuiCopyProvider } from "./gui-copy";
import { isApplicationEntry } from "./site-entry";
import DocumentPreview from "./document-preview";
import CommissionSettings from "./commission-settings";

const EMAIL_PATTERN =
  /^[a-zA-Z0-9_%+-]+(?:\.[a-zA-Z0-9_%+-]+)*@[a-zA-Z0-9]+(?:[a-zA-Z0-9-]*[a-zA-Z0-9])?(?:\.[a-zA-Z0-9]+(?:[a-zA-Z0-9-]*[a-zA-Z0-9])?)*\.[a-zA-Z]{2,}$/;
type EmailAvailability =
  | "idle"
  | "checking"
  | "available"
  | "taken"
  | "invalid";
async function checkEmailAvailability(
  email: string,
): Promise<"available" | "taken"> {
  const response = await fetch(
    `/api/v1/auth/email-availability?email=${encodeURIComponent(email.trim())}`,
    { cache: "no-store" },
  );
  const result = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(result.error || "Vérification de l’adresse indisponible.");
  return result.available === false ? "taken" : "available";
}

const navByRole: Record<string, string[][]> = {
  "Admin Eurêka": [
    ["Accueil", "⌂"],
    ["Projets", "◇"],
    ["Mes tâches", "✓"],
    ["Ma boîte à outils", "▦"],
    ["Métiers", "◇"],
    ["Utilisateurs", "♙"],
    ["Finance", "€"],
  ],
  "Admin métier": [
    ["Accueil", "⌂"],
    ["Projets", "◇"],
    ["Mes tâches", "✓"],
    ["Ma boîte à outils", "▦"],
    ["Demandes de devis", "₣"],
    ["Facturation", "CHF"],
    ["Freelances", "♙"],
    ["Mandataires", "♜"],
    ["Partage freelance", "▤"],
    ["Partage Mandataire", "▤"],
    ["Demandes d’adhésion", "＋"],
    ["Paramètres métier", "⚙"],
  ],
  Freelance: [
    ["Accueil", "⌂"],
    ["Projets", "◇"],
    ["Mes tâches", "✓"],
    ["Ma boîte à outils", "▦"],
    ["Tableau de missions", "☆"],
    ["Documents", "▤"],
  ],
  Mandataire: [
    ["Accueil", "⌂"],
    ["Projets", "◇"],
    ["Mes tâches", "✓"],
    ["Ma boîte à outils", "▦"],
    ["Demandes de devis", "₣"],
    ["Devis", "✓"],
    ["Postulations", "♙"],
    ["Documents", "▤"],
  ],
};

const navCopyIds: Record<string, string> = {
  Accueil: "navAccueil.0",
  Projets: "navProjets.0",
  "Mes tâches": "navTaches.0",
  "Ma boîte à outils": "navOutils.0",
  Métiers: "navMetiers.0",
  Utilisateurs: "navUtilisateurs.0",
  Finance: "navFinance.0",
  "Demandes de devis": "navDemandesDevis.0",
  Facturation: "navFacturation.0",
  Freelances: "navFreelances.0",
  Mandataires: "navMandataires.0",
  "Partage freelance": "navPartageFreelance.0",
  "Partage Mandataire": "navPartageMandataire.0",
  "Demandes d’adhésion": "navAdhesion.0",
  "Paramètres métier": "navParametres.0",
  "Tableau de missions": "navMissions.0",
  Documents: "navDocuments.0",
  Devis: "navDevis.0",
  Postulations: "navPostulations.0",
};

type SharedFile = {
  id: string;
  name: string;
  description: string;
  fileName: string;
  url: string;
  sourceFile?: File;
};
type SharedFolder = { id: string; name: string; documents: SharedFile[] };
type QuoteRequest = {
  id: string;
  internalNumber: string;
  mandataireNumber: string;
  projectName: string;
  requestFile: SharedFile;
  status: "pending" | "sent" | "accepted";
  paymentStatus?: "pending" | "validated" | "refused";
  projectClass?: string;
  credits?: number;
  price?: number;
  eurekaQuoteNumber?: string;
  eurekaProjectName?: string;
  eurekaFile?: SharedFile;
  tradeId: string;
  mandataireId: string;
};
type AcceptedProject = {
  id: string;
  title: string;
  projectClass: string;
  credits: number;
  price: number;
  status: string;
  tradeId: string;
  mandataireId: string;
  freelancerId?: string;
};
type FreelancerState = {
  name: string;
  projectClass: string;
  credits: number;
  note: number;
};
type PlatformRole =
  | "Freelance"
  | "Mandataire"
  | "Admin métier"
  | "Admin Eurêka"
  | "En attente";
type PlatformTrade = {
  id: string;
  name: string;
  adminName: string;
  adhesionDocument: SharedFile;
};
type PlatformUser = {
  id: string;
  membershipId?: string;
  membershipStatus?: string;
  suspendedUntil?: string;
  email?: string;
  eurekaEmail?: string;
  name: string;
  role: PlatformRole;
  tradeId: string;
  tradeName: string;
  status?: string;
  hasPendingMembershipRequest?: boolean;
  projectClass?: string;
  credits?: number;
  reservedCredits?: number;
  note?: number;
};
type MissionApplication = {
  id: string;
  projectId: string;
  freelancerId: string;
  tradeId: string;
};
type MembershipRequest = {
  id: string;
  name: string;
  requestedRole: "Freelance" | "Mandataire";
  tradeId: string;
  tradeName: string;
  document: SharedFile;
};
type AdminInvitation = {
  id: string;
  name: string;
  email?: string;
  role: "Admin Eurêka" | "Admin métier";
  tradeId?: string;
  tradeName: string;
  status: string;
  accountUserId?: string;
};
type Invoice = {
  id: string;
  reference: string;
  projectTitle: string;
  amount: number;
  status: string;
  issueDate?: string;
  dueDate?: string;
};
type TradeSetting = { id: string; key: string; value: string; status: string };
type ProjectMilestone = {
  id: string;
  projectId: string;
  title: string;
  dueAt?: string;
  status: string;
};
type GlobalProjectParticipant = {
  userId: string;
  name: string;
  email?: string;
  role: string;
  status: "pending" | "accepted";
  invitedAt?: string;
  acceptedAt?: string;
};
type GlobalProjectMilestone = { id: string; title: string; dueAt?: string };
type GlobalProjectTaskPriority = "low" | "normal" | "high" | "urgent";
type GlobalProjectTaskDocument = {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy?: string;
  createdAt: string;
  downloadUrl: string;
  folderId?: string;
};
type GlobalProjectDocument = GlobalProjectTaskDocument & {
  projectId: string;
  folderId?: string;
  sourceKind: "project" | "task" | "session";
  sourceId?: string;
};
type GlobalProjectFolder = {
  id: string;
  projectId: string;
  parentId?: string;
  name: string;
  createdAt?: string;
};
type GlobalProjectTaskEvent = {
  id: string;
  eventType: string;
  summary: string;
  actorName: string;
  actorUserId?: string;
  createdAt: string;
};
type GlobalProjectSubject = { id: string; name: string };
type GlobalProjectNote = {
  id: string;
  projectId?: string;
  projectTitle?: string;
  title: string;
  subject: string;
  description: string;
  authorUserId: string;
  authorName: string;
  createdAt: string;
  status: "todo" | "in_progress" | "treated";
};
type GlobalProjectSessionReport = {
  objectives: string;
  subjects: string;
  conclusion: string;
  decisions: string;
  actions: string;
  openPoints: string;
  nextStep: string;
};
type GlobalProjectSessionDocument = {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy?: string;
  createdAt: string;
  downloadUrl: string;
};
type GlobalProjectSession = {
  id: string;
  title: string;
  objective: string;
  scheduledAt: string;
  status: "planned" | "held" | "cancelled";
  sessionType: "session" | "milestone";
  participantIds: string[];
  report?: GlobalProjectSessionReport;
  reportStatus?: "draft" | "submitted" | "validated";
  reportAuthorId?: string;
  reportSubmittedAt?: string;
  reportValidatedBy?: string;
  reportValidatedAt?: string;
  documents?: GlobalProjectSessionDocument[];
};
type GlobalProjectTimeEntry = {
  id: string;
  sessionId?: string;
  taskId?: string;
  subject: string;
  personId: string;
  personName: string;
  minutes: number;
  startedAt: string;
  endedAt: string;
};
type GlobalProjectTask = {
  id: string;
  title: string;
  subject: string;
  description: string;
  dueAt?: string;
  assigneeUserId?: string;
  assigneeName?: string;
  status: "todo" | "in_progress" | "done";
  priority: GlobalProjectTaskPriority;
  documents: GlobalProjectTaskDocument[];
  activity: GlobalProjectTaskEvent[];
};
type GlobalProjectPermission = {
  userId: string;
  canImport: boolean;
  canExport: boolean;
  canMove: boolean;
  canDelete: boolean;
  canModify: boolean;
};
type GlobalProjectActionResult = { ok: boolean; error?: string };
type GlobalProjectSpecification = {
  content: Record<string, string>;
  locked: boolean;
  lockedBy?: string;
  updatedAt?: string;
};
type GlobalTypography = {
  title: number;
  subtitle: number;
  body: number;
  secondary: number;
  button: number;
  tab: number;
  input: number;
  table: number;
  card: number;
};
type GlobalProject = {
  id: string;
  projectNumber?: string;
  title: string;
  summary: string;
  status: "pending" | "active" | "archived";
  createdBy: string;
  creatorName: string;
  createdAt: string;
  myStatus: "pending" | "accepted" | null;
  participants: GlobalProjectParticipant[];
  permissions?: GlobalProjectPermission[];
  overviewPreference?: string[];
  milestones: GlobalProjectMilestone[];
  taskSubjects: GlobalProjectSubject[];
  folders?: GlobalProjectFolder[];
  documents?: GlobalProjectDocument[];
  notes?: GlobalProjectNote[];
  tasks: GlobalProjectTask[];
  sessions?: GlobalProjectSession[];
  timeEntries?: GlobalProjectTimeEntry[];
  isExample?: boolean;
  specification?: GlobalProjectSpecification | null;
};
type GlobalMoveRequest = {
  kind: "task" | "subject" | "note" | "document";
  id: string;
  sourceProjectId?: string;
  label: string;
  allowPersonal?: boolean;
};
type GlobalMoveDestination = {
  projectId: string;
  subjectId?: string;
  folderId?: string;
};

const localDemoTradeId = "local-demo-trade";
const localDemoProjectId = "SIM-PROJET-001";
const localDemoGlobalProjectId = "SIM-GLOBAL-PROJET-001";
const localDemoGlobalAdminId = "SIM-GLOBAL-ADMIN";
const localDemoFreelancerId = "local-demo-freelancer";
const localDemoMandataireId = "local-demo-mandataire";
const localDemoAdminId = "local-demo-admin";
const createLocalSimulationId = (prefix: string) =>
  `${prefix}-${crypto.randomUUID()}`;
const defaultGlobalTypography: GlobalTypography = {
  title: 28,
  subtitle: 20,
  body: 14,
  secondary: 12,
  button: 13,
  tab: 13,
  input: 14,
  table: 13,
  card: 15,
};
const localDemoRelativeDate = (dayOffset: number, hour = 9) => {
  const date = new Date();
  date.setDate(date.getDate() + dayOffset);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
};
const globalTaskStatusLabels = {
  todo: "À traiter",
  in_progress: "En cours",
  done: "Traité",
} as const;
const globalTaskPriorityLabels = {
  urgent: "1 — Urgente",
  high: "2 — Haute",
  normal: "3 — Normale",
  low: "4 — Basse",
} as const;
const emptyGlobalProjectSessionReport: GlobalProjectSessionReport = {
  objectives: "",
  subjects: "",
  conclusion: "",
  decisions: "",
  actions: "",
  openPoints: "",
  nextStep: "",
};
const globalProjectSessionReportFields: {
  key: keyof GlobalProjectSessionReport;
  label: string;
}[] = [
  { key: "objectives", label: "Objectifs de la séance" },
  { key: "subjects", label: "Sujets abordés" },
  { key: "conclusion", label: "Conclusion de la séance" },
  { key: "decisions", label: "Décisions prises" },
  { key: "actions", label: "Actions et responsables" },
  { key: "openPoints", label: "Points ouverts" },
  { key: "nextStep", label: "Prochaine étape" },
];
const specificationSections: { title: string; fields: [string, string][] }[] = [
  {
    title: "1. Identification du projet",
    fields: [
      ["projectName", "Nom du projet"],
      ["reference", "Référence"],
      ["client", "Client"],
      ["manager", "Responsable"],
      ["createdAt", "Date de création"],
      ["version", "Version du document"],
    ],
  },
  {
    title: "2. Contexte et présentation",
    fields: [
      ["need", "Présentation du besoin"],
      ["context", "Contexte du projet"],
      ["problem", "Problématique à résoudre"],
    ],
  },
  {
    title: "3. Objectifs du projet",
    fields: [
      ["mainObjective", "Objectif principal"],
      ["secondaryObjectives", "Objectifs secondaires"],
      ["expectedResults", "Résultats attendus"],
    ],
  },
  {
    title: "4. Périmètre du projet",
    fields: [
      ["included", "Éléments inclus"],
      ["excluded", "Éléments exclus"],
      ["limits", "Limites du projet"],
    ],
  },
  {
    title: "5. Exigences et contraintes techniques",
    fields: [
      ["functionalRequirements", "Exigences fonctionnelles"],
      ["technicalRequirements", "Exigences techniques"],
      ["designConstraints", "Contraintes de conception"],
      [
        "manufacturingConstraints",
        "Contraintes de fabrication et d’assemblage",
      ],
      ["costConstraints", "Contraintes de coûts"],
      ["scheduleConstraints", "Contraintes de délais"],
    ],
  },
  {
    title: "6. Livrables attendus",
    fields: [
      ["plans", "Plans"],
      ["technicalDocuments", "Documents techniques"],
      ["prototypes", "Prototypes"],
      ["otherDeliverables", "Autres livrables"],
    ],
  },
  {
    title: "7. Planning et jalons",
    fields: [
      ["mainSteps", "Étapes principales"],
      ["plannedDates", "Dates prévisionnelles"],
      ["validationMilestones", "Jalons de validation"],
    ],
  },
  {
    title: "8. Critères de validation",
    fields: [
      ["successConditions", "Conditions de réussite"],
      ["acceptanceCriteria", "Critères d’acceptation"],
      ["validationOwner", "Responsable de la validation"],
    ],
  },
  {
    title: "9. Observations et annexes",
    fields: [
      ["observations", "Remarques complémentaires"],
      ["referenceDocuments", "Documents de référence"],
    ],
  },
];

type MvpSharedProps = {
  quotes: QuoteRequest[];
  onCreateQuote: (
    quote: Pick<
      QuoteRequest,
      "mandataireNumber" | "projectName" | "requestFile"
    >,
  ) => void;
  onTransmitQuote: (id: string, values: Partial<QuoteRequest>) => void;
  onAcceptQuote: (id: string) => Promise<boolean>;
  onConfirmQuotePayment: (
    id: string,
    payerName: string,
    paymentMethod: string,
  ) => Promise<boolean>;
  onQuoteDecision: (
    id: string,
    decision: "revision" | "refuse",
    message?: string,
  ) => void;
  acceptedProjects: AcceptedProject[];
  globalProjects: GlobalProject[];
  globalTypography: GlobalTypography;
  globalNotes: GlobalProjectNote[];
  onCreateGlobalProject: (
    projectNumber: string,
    title: string,
    summary: string,
    participantIds: string[],
  ) => Promise<boolean>;
  onCreateGlobalExample: () => Promise<string | null>;
  onInviteGlobalExampleParticipants: (
    projectId: string,
    participantIds: string[],
  ) => Promise<boolean>;
  onSaveGlobalSpecification: (
    projectId: string,
    content: Record<string, string>,
  ) => Promise<boolean>;
  onSetGlobalSpecificationLock: (
    projectId: string,
    locked: boolean,
  ) => Promise<boolean>;
  onUpdateGlobalTypography: (settings: GlobalTypography) => Promise<boolean>;
  onCreateGlobalNote: (note: {
    projectId?: string;
    notebookId?: string;
    title: string;
    subject: string;
    description: string;
  }) => Promise<boolean>;
  onAcceptGlobalProject: (projectId: string) => Promise<boolean>;
  onCreateGlobalMilestone: (
    projectId: string,
    title: string,
    dueAt?: string,
  ) => Promise<boolean>;
  onCreateGlobalTask: (
    projectId: string,
    task: {
      title: string;
      subject: string;
      description: string;
      priority: GlobalProjectTaskPriority;
      dueAt?: string;
      assigneeUserId?: string;
    },
  ) => Promise<boolean>;
  onCreateGlobalTaskSubject: (
    projectId: string,
    name: string,
  ) => Promise<boolean>;
  onClaimGlobalTask: (projectId: string, taskId: string) => Promise<boolean>;
  onUpdateGlobalTask: (
    projectId: string,
    taskId: string,
    update: {
      status?: GlobalProjectTask["status"];
      priority?: GlobalProjectTaskPriority;
    },
  ) => Promise<boolean>;
  onDeleteGlobalTask: (projectId: string, taskId: string) => Promise<boolean>;
  onMoveGlobalTask: (
    projectId: string,
    taskId: string,
    targetProjectId: string,
    targetSubjectId: string,
  ) => Promise<boolean>;
  onMoveGlobalTaskSubject: (
    projectId: string,
    subjectId: string,
    targetProjectId: string,
  ) => Promise<boolean>;
  onDeleteGlobalTaskSubject: (
    projectId: string,
    subjectId: string,
  ) => Promise<boolean>;
  onUpdateGlobalNote: (
    projectId: string | undefined,
    noteId: string,
    status: "todo" | "in_progress" | "treated",
  ) => Promise<boolean>;
  onMoveGlobalNote: (
    projectId: string | undefined,
    noteId: string,
    targetProjectId: string | undefined,
  ) => Promise<boolean>;
  onDeleteGlobalNote: (
    projectId: string | undefined,
    noteId: string,
  ) => Promise<boolean>;
  onCreateGlobalFolder: (
    projectId: string,
    parentId: string | undefined,
    name: string,
  ) => Promise<boolean>;
  onRenameGlobalFolder: (
    projectId: string,
    folderId: string,
    name: string,
  ) => Promise<boolean>;
  onDeleteGlobalFolder: (
    projectId: string,
    folderId: string,
  ) => Promise<boolean>;
  onUploadGlobalDocument: (
    projectId: string,
    folderId: string | undefined,
    file: File,
  ) => Promise<boolean>;
  onMoveGlobalDocument: (
    projectId: string,
    documentId: string,
    targetProjectId: string,
    targetFolderId: string | undefined,
  ) => Promise<boolean>;
  onDeleteGlobalDocument: (
    projectId: string,
    documentId: string,
  ) => Promise<boolean>;
  onUpdateGlobalPermissions: (
    projectId: string,
    userId: string,
    canImport: boolean,
    canExport: boolean,
    canMove: boolean,
    canDelete: boolean,
    canModify: boolean,
  ) => Promise<boolean>;
  onCreateGlobalSession: (
    projectId: string,
    values: {
      title: string;
      objective: string;
      scheduledAt: string;
      sessionType: "session" | "milestone";
      participantIds: string[];
    },
  ) => Promise<GlobalProjectActionResult>;
  onUpdateGlobalSession: (
    projectId: string,
    sessionId: string,
    status: "planned" | "held" | "cancelled",
  ) => Promise<boolean>;
  onSaveGlobalSessionReport: (
    projectId: string,
    sessionId: string,
    report: GlobalProjectSessionReport,
    status: "draft" | "submitted" | "validated",
  ) => Promise<boolean>;
  onUploadGlobalSessionDocument: (
    projectId: string,
    sessionId: string,
    file: File,
  ) => Promise<boolean>;
  onCreateGlobalTimeEntry: (
    projectId: string,
    values: {
      sessionId?: string;
      taskId?: string;
      subject: string;
      minutes: number;
      startedAt: string;
      endedAt: string;
    },
  ) => Promise<boolean>;
  onUpdateGlobalOverviewPreference: (
    projectId: string,
    widgetOrder: string[],
  ) => Promise<boolean>;
  onAddGlobalTaskComment: (
    projectId: string,
    taskId: string,
    comment: string,
  ) => Promise<boolean>;
  onUploadGlobalTaskDocument: (
    projectId: string,
    taskId: string,
    file: File,
  ) => Promise<boolean>;
  freelancer: FreelancerState;
  onUpdateFreelancer: (next: FreelancerState) => void;
  freelanceFolders: SharedFolder[];
  mandataireFolders: SharedFolder[];
  onCreateFolder: (audience: "freelance" | "mandataire", name: string) => void;
  onAddSharedFile: (
    audience: "freelance" | "mandataire",
    folderId: string,
    file: SharedFile,
  ) => void;
  currentUser: PlatformUser;
  trades: PlatformTrade[];
  users: PlatformUser[];
  applications: MissionApplication[];
  membershipRequests: MembershipRequest[];
  adminInvitations: AdminInvitation[];
  onCreateTrade: (name: string) => void;
  onCreateAdminAccount: (values: {
    firstName: string;
    lastName: string;
    address: string;
    localPart: string;
    password: string;
  }) => Promise<{ email?: string; error?: string }>;
  onInviteAdmin: (values: {
    displayName: string;
    email: string;
    role: string;
    tradeId?: string;
  }) => void;
  onDecideAdminInvitation: (
    id: string,
    decision: "accepted" | "rejected",
    userId?: string,
  ) => void;
  onDeleteAdminInvitation: (id: string) => void;
  onAssignAdmin: (userId: string, tradeId: string) => void;
  onCreateMember: (values: {
    name: string;
    role: "freelance" | "mandataire";
    password: string;
  }) => void;
  onUserStatus: (userId: string, status: "active" | "suspended") => void;
  onDeleteUser: (userId: string) => void;
  onMemberAccess: (
    membershipId: string,
    status: "active" | "suspended" | "archived",
    durationDays?: number,
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteTrade: (tradeId: string) => void;
  onApplyToMission: (projectId: string, freelancerId: string) => void;
  onSelectFreelancer: (projectId: string, freelancerId: string) => void;
  onProjectAction: (
    projectId: string,
    action: "request-validation" | "correction" | "resubmit" | "close",
    values?: Record<string, unknown>,
  ) => void;
  onCreateMembershipRequest: (request: Omit<MembershipRequest, "id">) => void;
  onConfirmMembership: (id: string) => void;
  onDecideMembership: (
    id: string,
    decision: "accepted" | "rejected" | "needs_information",
  ) => void;
  invoices: Invoice[];
  onInvoiceStatus: (id: string, status: string) => void;
  tradeSettings: TradeSetting[];
  onSaveTradeSetting: (key: string, value: string, submit: boolean) => void;
  onValidateTradeSetting: (id: string) => void;
  milestones: ProjectMilestone[];
  onAddMilestone: (projectId: string, title: string, dueAt?: string) => void;
  onMilestoneStatus: (id: string, status: string) => void;
};

const métiers = [
  "R&D Horlogerie",
  "Génie civil",
  "Informatique",
  "Électronique",
  "Industrie",
  "Automobile",
];
const projects = [
  {
    id: "EUR-024",
    title: "Calibre automatique 3 aiguilles",
    client: "Maison Aster",
    status: "En cours",
    progress: 68,
    due: "18 sept.",
    level: "Classe A",
  },
  {
    id: "EUR-027",
    title: "Module phase de lune",
    client: "Atelier Meridian",
    status: "À attribuer",
    progress: 12,
    due: "24 sept.",
    level: "Classe B",
  },
  {
    id: "EUR-019",
    title: "Mise en plans d’un tourbillon",
    client: "Nivalis Genève",
    status: "En validation",
    progress: 91,
    due: "29 août",
    level: "Classe S",
  },
  {
    id: "EUR-031",
    title: "Étude barillet longue réserve",
    client: "Orbe Manufacture",
    status: "Devis",
    progress: 4,
    due: "04 oct.",
    level: "Classe A",
  },
];

const getProjectClassification = (title: string) => {
  const name = title.toLowerCase();
  return name.includes("tourbillon")
    ? { level: "Classe S", credits: 100, price: "CHF 96’000" }
    : name.includes("phase de lune")
      ? { level: "Classe B", credits: 50, price: "CHF 28’500" }
      : name.includes("nomenclature") || name.includes("dossier de plans")
        ? { level: "Classe D", credits: 15, price: "CHF 4’800" }
        : name.includes("petite seconde") ||
            name.includes("affichage simple") ||
            name.includes("pont existant")
          ? { level: "Classe C", credits: 30, price: "CHF 12’500" }
          : name.includes("barillet")
            ? { level: "Classe A", credits: 80, price: "CHF 37’500" }
            : { level: "Classe A", credits: 75, price: "CHF 42’800" };
};

const getMissionReward = (rank: string) =>
  ({
    D: { max: 3, loss: -2 },
    C: { max: 6, loss: -3 },
    B: { max: 8, loss: -4 },
    A: { max: 10, loss: -6 },
    S: { max: 15, loss: -10 },
  })[rank] || { max: 6, loss: -3 };

const directoryProfiles: Record<
  string,
  Record<
    string,
    {
      initials: string;
      subtitle: string;
      status: string;
      facts: { label: string; value: string }[];
      metrics: { label: string; value: string }[];
    }
  >
> = {
  Freelances: {
    "Marc Lenoir": {
      initials: "ML",
      subtitle: "Constructeur mouvement · Classe A",
      status: "Disponible dans 12 jours",
      facts: [
        {
          label: "Spécialités",
          value: "Rouages, barillets et construction mouvement",
        },
        { label: "Logiciels", value: "Inventor · Creo · AutoCAD" },
        {
          label: "Projet actuel",
          value: "EUR-024 · Calibre automatique 3 aiguilles",
        },
        { label: "Localisation", value: "Neuchâtel, Suisse" },
      ],
      metrics: [
        { label: "Missions terminées", value: "18" },
        { label: "Respect des délais", value: "94 %" },
        { label: "Note moyenne", value: "4,8 / 5" },
        { label: "Crédits", value: "75 / 100" },
      ],
    },
    "Sophie Aubert": {
      initials: "SA",
      subtitle: "Ingénieure complications · Classe B",
      status: "Disponible",
      facts: [
        {
          label: "Spécialités",
          value: "Quantièmes, phase de lune et affichages",
        },
        { label: "Logiciels", value: "Creo · SolidWorks" },
        { label: "Dernier projet", value: "EUR-027 · Module phase de lune" },
        { label: "Localisation", value: "Genève, Suisse" },
      ],
      metrics: [
        { label: "Missions terminées", value: "11" },
        { label: "Respect des délais", value: "91 %" },
        { label: "Note moyenne", value: "4,6 / 5" },
        { label: "Crédits", value: "50 / 100" },
      ],
    },
    "Nicolas Rey": {
      initials: "NR",
      subtitle: "Spécialiste haute horlogerie · Classe S",
      status: "En mission",
      facts: [
        {
          label: "Spécialités",
          value: "Tourbillons, cages et organes réglants",
        },
        { label: "Logiciels", value: "Inventor · Catia" },
        {
          label: "Projet actuel",
          value: "EUR-019 · Mise en plans d’un tourbillon",
        },
        { label: "Localisation", value: "Vallée de Joux, Suisse" },
      ],
      metrics: [
        { label: "Missions terminées", value: "27" },
        { label: "Respect des délais", value: "97 %" },
        { label: "Note moyenne", value: "4,9 / 5" },
        { label: "Crédits", value: "100 / 100" },
      ],
    },
    "Élodie Marchand": {
      initials: "EM",
      subtitle: "Constructrice habillage · Classe C",
      status: "Disponible",
      facts: [
        {
          label: "Spécialités",
          value: "Boîtes, cadrans et interfaces mouvement-habillage",
        },
        { label: "Logiciels", value: "SolidWorks · Rhino" },
        { label: "Dernier projet", value: "Boîte sportive étanche 10 ATM" },
        { label: "Localisation", value: "Bienne, Suisse" },
      ],
      metrics: [
        { label: "Missions terminées", value: "7" },
        { label: "Respect des délais", value: "89 %" },
        { label: "Note moyenne", value: "4,5 / 5" },
        { label: "Crédits", value: "35 / 100" },
      ],
    },
    "Lucas Perrin": {
      initials: "LP",
      subtitle: "Dessinateur mise en plans · Classe D",
      status: "Disponible",
      facts: [
        {
          label: "Spécialités",
          value: "Mise en plans, cotation et dossiers techniques",
        },
        { label: "Logiciels", value: "Inventor · AutoCAD" },
        {
          label: "Dernier projet",
          value: "Dossier de plans d’un mécanisme de remontage",
        },
        { label: "Localisation", value: "Besançon, France" },
      ],
      metrics: [
        { label: "Missions terminées", value: "3" },
        { label: "Respect des délais", value: "100 %" },
        { label: "Note moyenne", value: "4,4 / 5" },
        { label: "Crédits", value: "15 / 100" },
      ],
    },
  },
  Mandataires: {
    "Maison Aster": {
      initials: "MA",
      subtitle: "Maison horlogère · Genève",
      status: "Client vérifié",
      facts: [
        {
          label: "Contact principal",
          value: "Julien Morel · Directeur technique",
        },
        { label: "E-mail", value: "j.morel@maison-aster.ch" },
        {
          label: "Projet actif",
          value: "EUR-024 · Calibre automatique 3 aiguilles",
        },
        { label: "Facturation", value: "Paiements et informations à jour" },
      ],
      metrics: [
        { label: "Projets confiés", value: "8" },
        { label: "Projets actifs", value: "2" },
        { label: "Validations moyennes", value: "2,1 jours" },
        { label: "Volume", value: "CHF 286’000" },
      ],
    },
    "Atelier Meridian": {
      initials: "AM",
      subtitle: "Atelier indépendant · La Chaux-de-Fonds",
      status: "Client vérifié",
      facts: [
        { label: "Contact principal", value: "Léa Favre · Cheffe de produit" },
        { label: "E-mail", value: "lea.favre@meridian.ch" },
        { label: "Projet actif", value: "EUR-027 · Module phase de lune" },
        { label: "Facturation", value: "Acompte reçu" },
      ],
      metrics: [
        { label: "Projets confiés", value: "4" },
        { label: "Projets actifs", value: "1" },
        { label: "Validations moyennes", value: "1,6 jour" },
        { label: "Volume", value: "CHF 118’500" },
      ],
    },
    "Nivalis Genève": {
      initials: "NG",
      subtitle: "Haute horlogerie · Genève",
      status: "Validation en attente",
      facts: [
        {
          label: "Contact principal",
          value: "Antoine Keller · Responsable R&D",
        },
        { label: "E-mail", value: "a.keller@nivalis-geneve.ch" },
        {
          label: "Projet actif",
          value: "EUR-019 · Mise en plans d’un tourbillon",
        },
        { label: "Facturation", value: "Solde à la validation finale" },
      ],
      metrics: [
        { label: "Projets confiés", value: "6" },
        { label: "Projets actifs", value: "1" },
        { label: "Validations moyennes", value: "2,8 jours" },
        { label: "Volume", value: "CHF 412’000" },
      ],
    },
    "Orbe Manufacture": {
      initials: "OM",
      subtitle: "Manufacture · Le Locle",
      status: "Nouveau mandataire",
      facts: [
        {
          label: "Contact principal",
          value: "Camille Robert · Responsable innovation",
        },
        { label: "E-mail", value: "c.robert@orbe-manufacture.ch" },
        {
          label: "Demande en cours",
          value: "EUR-031 · Étude barillet longue réserve",
        },
        { label: "Facturation", value: "Profil administratif validé" },
      ],
      metrics: [
        { label: "Projets confiés", value: "1" },
        { label: "Projets actifs", value: "0" },
        { label: "Devis en cours", value: "1" },
        { label: "Volume", value: "CHF 37’500" },
      ],
    },
  },
};

const sectionContent: Record<
  string,
  {
    intro: string;
    stats: string[];
    items: { title: string; meta: string; tag: string }[];
  }
> = {
  Accueil: {
    intro: "Administration du domaine R&D Horlogerie.",
    stats: [],
    items: [
      { title: "Projets", meta: "", tag: "18 actifs" },
      {
        title: "Partage freelance",
        meta: "Documents, normes et standards métier",
        tag: "107 éléments",
      },
      { title: "Paramètres du domaine", meta: "", tag: "Configurer" },
    ],
  },
  Projets: {
    intro:
      "Piloter tous les projets du pôle R&D Horlogerie, de la demande initiale à la validation finale.",
    stats: ["18 en cours", "4 à attribuer", "7 à valider"],
    items: projects.map((p) => ({
      title: p.title,
      meta: p.id + " · " + p.client + " · Échéance " + p.due,
      tag: p.status,
    })),
  },
  "Demandes de devis": {
    intro:
      "Réceptionner les demandes des mandataires, fixer le prix, la classe et les crédits, puis renvoyer une proposition ajustée.",
    stats: ["3 nouvelles demandes", "2 à chiffrer", "1 contre-proposition"],
    items: [],
  },
  Freelances: {
    intro:
      "Consulter les profils, compétences et performances des freelances du domaine.",
    stats: [
      "24 freelances actifs",
      "92 % dans les délais",
      "4,7 / 5 de moyenne",
    ],
    items: [
      {
        title: "Marc Lenoir",
        meta: "Constructeur mouvement · Classe A",
        tag: "En mission",
      },
      {
        title: "Sophie Aubert",
        meta: "Ingénieure complications · Classe B",
        tag: "Disponible",
      },
      {
        title: "Nicolas Rey",
        meta: "Spécialiste haute horlogerie · Classe S",
        tag: "En mission",
      },
      {
        title: "Élodie Marchand",
        meta: "Constructrice habillage · Classe C",
        tag: "Disponible",
      },
      {
        title: "Lucas Perrin",
        meta: "Dessinateur mise en plans · Classe D",
        tag: "Disponible",
      },
    ],
  },
  Mandataires: {
    intro:
      "Retrouver les entreprises mandataires, leurs contacts et l’historique de leurs projets.",
    stats: [
      "18 mandataires actifs",
      "27 projets confiés",
      "CHF 854k de volume",
    ],
    items: [
      {
        title: "Maison Aster",
        meta: "Maison horlogère · Genève",
        tag: "2 projets actifs",
      },
      {
        title: "Atelier Meridian",
        meta: "Atelier indépendant · La Chaux-de-Fonds",
        tag: "1 projet actif",
      },
      {
        title: "Nivalis Genève",
        meta: "Haute horlogerie · Genève",
        tag: "À valider",
      },
      {
        title: "Orbe Manufacture",
        meta: "Manufacture · Le Locle",
        tag: "Nouveau",
      },
    ],
  },
  Documents: {
    intro:
      "Centraliser les documents techniques rattachés au métier et aux projets.",
    stats: ["86 documents", "6 nouveaux", "4 dossiers"],
    items: [
      {
        title: "Dossier de plans — Calibre automatique",
        meta: "EUR-024 · 18 fichiers · Mis à jour aujourd’hui",
        tag: "Projet",
      },
      {
        title: "Cahier des charges — Phase de lune",
        meta: "EUR-027 · Version 2.3 · Hier",
        tag: "Projet",
      },
      {
        title: "Bibliothèque composants standards",
        meta: "R&D Horlogerie · 126 composants",
        tag: "Métier",
      },
      {
        title: "Guide de contrôle des plans",
        meta: "Qualité · Version 4.1",
        tag: "Référence",
      },
    ],
  },
  Normes: {
    intro: "Gérer les normes obligatoires applicables aux projets horlogers.",
    stats: ["9 actives", "2 à réviser", "1 nouvelle"],
    items: [
      {
        title: "NIHS 02-10 — Dimensions d’emboîtage",
        meta: "Applicable aux mouvements mécaniques",
        tag: "Active",
      },
      {
        title: "NIHS 91-10 — Étanchéité",
        meta: "Contrôle requis avant validation",
        tag: "Active",
      },
      {
        title: "ISO 3159 — Chronomètres-bracelets",
        meta: "Révision prévue en septembre",
        tag: "À réviser",
      },
      {
        title: "Normes internes Eureka R&D",
        meta: "12 exigences complémentaires",
        tag: "Interne",
      },
    ],
  },
  "Standards métier": {
    intro:
      "Définir les méthodes de travail que tous les projets R&D Horlogerie doivent reprendre.",
    stats: ["12 standards", "2 brouillons", "8 obligatoires"],
    items: [
      {
        title: "Standard de construction mouvement",
        meta: "Arborescence, références et règles CAO",
        tag: "Obligatoire",
      },
      {
        title: "Standard de mise en plan",
        meta: "Cartouche, cotation et tolérances",
        tag: "Obligatoire",
      },
      {
        title: "Nomenclature des composants",
        meta: "Codification commune Eureka Horlogerie",
        tag: "Actif",
      },
      {
        title: "Dossier de validation final",
        meta: "Structure des livrables de fin de projet",
        tag: "Brouillon",
      },
    ],
  },
  "Partage freelance": {
    intro:
      "Gérer les documents affichés aux freelances dans Documents de projets et Normes & standards.",
    stats: ["4 modèles de projets", "8 normes et standards"],
    items: [
      {
        title: "PV de séance",
        meta: "Word · DOCX · Modèle vierge",
        tag: "Documents de projets",
      },
      {
        title: "Fiche de livraison technique",
        meta: "Word · DOCX · Modèle vierge",
        tag: "Documents de projets",
      },
      {
        title: "Notes de séance",
        meta: "OneNote · ONE · Modèle vierge",
        tag: "Documents de projets",
      },
      {
        title: "Relevé de corrections",
        meta: "Excel · XLSX · Modèle vierge",
        tag: "Documents de projets",
      },
      {
        title: "NIHS 02-10 — Dimensions d’emboîtage",
        meta: "PDF · Norme en vigueur · Lecture seule",
        tag: "Normes & standards",
      },
      {
        title: "NIHS 91-10 — Étanchéité",
        meta: "PDF · Norme en vigueur · Lecture seule",
        tag: "Normes & standards",
      },
      {
        title: "ISO 3159 — Chronomètres-bracelets",
        meta: "PDF · Édition contrôlée · Lecture seule",
        tag: "Normes & standards",
      },
      {
        title: "Normes internes Eurêka R&D",
        meta: "Word · DOCX · Version 2.6",
        tag: "Normes & standards",
      },
      {
        title: "Standard de construction mouvement",
        meta: "PDF · Version 3.2 · Lecture seule",
        tag: "Normes & standards",
      },
      {
        title: "Standard de mise en plan",
        meta: "PDF · Version 4.1 · Lecture seule",
        tag: "Normes & standards",
      },
      {
        title: "Nomenclature des composants",
        meta: "Excel · XLSX · Version 3.0",
        tag: "Normes & standards",
      },
      {
        title: "Guide de contrôle des dossiers CAO",
        meta: "OneNote · ONE · Version 2.0",
        tag: "Normes & standards",
      },
    ],
  },
  Messagerie: {
    intro:
      "Échanger avec les membres du métier au sujet des projets et des règles techniques.",
    stats: ["5 non lus", "12 discussions", "3 projets"],
    items: [
      {
        title: "EUR-019 · Validation tourbillon",
        meta: "Claire : Le contrôle final est prêt.",
        tag: "2 non lus",
      },
      {
        title: "Mise à jour standard de cotation",
        meta: "Marc : J’ai ajouté les exemples demandés.",
        tag: "1 non lu",
      },
      {
        title: "EUR-027 · Attribution de la mission",
        meta: "Sophie : Je confirme ma disponibilité.",
        tag: "2 non lus",
      },
      {
        title: "Équipe R&D Horlogerie",
        meta: "Discussion générale du métier",
        tag: "Général",
      },
    ],
  },
  Calendrier: {
    intro: "Visualiser les échéances, validations et réunions du métier.",
    stats: ["6 échéances", "3 réunions", "2 validations"],
    items: [
      {
        title: "Contrôle intermédiaire EUR-024",
        meta: "Lundi 18 août · 09:30",
        tag: "Contrôle",
      },
      {
        title: "Réunion standards R&D",
        meta: "Mardi 19 août · 14:00",
        tag: "Réunion",
      },
      {
        title: "Validation finale EUR-019",
        meta: "Jeudi 21 août · 10:00",
        tag: "Validation",
      },
      {
        title: "Attribution EUR-027",
        meta: "Vendredi 22 août · 11:30",
        tag: "Projet",
      },
    ],
  },
  "Statistiques métier": {
    intro: "Analyser uniquement la performance du pôle R&D Horlogerie.",
    stats: ["486k CHF volume", "92% satisfaction", "68 jours moyens"],
    items: [
      {
        title: "Projets terminés ce trimestre",
        meta: "12 projets · +20% par rapport au trimestre précédent",
        tag: "12",
      },
      {
        title: "Respect des délais",
        meta: "21 projets sur 24 livrés à temps",
        tag: "87,5%",
      },
      {
        title: "Taux de validation au premier passage",
        meta: "Progression de 6 points",
        tag: "81%",
      },
      {
        title: "Charge moyenne des membres",
        meta: "Objectif conseillé : 75%",
        tag: "72%",
      },
    ],
  },
  Paramétrage: {
    intro: "Définir les règles de gestion propres au domaine R&D Horlogerie.",
    stats: [],
    items: [],
  },
};

function ProjectSessions({
  projectTitle,
  role,
}: {
  projectTitle: string;
  role: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLElement>(null);
  const [selectedIndex, setSelectedIndex] = useState(3);
  const [openedIndex, setOpenedIndex] = useState<number | null>(null);
  const [detailTab, setDetailTab] = useState("Documents");
  const [validatedSessions, setValidatedSessions] = useState<number[]>([0, 1]);
  const [documents, setDocuments] = useState<
    Record<number, { name: string; type: string; author: string }[]>
  >({
    0: [
      {
        name: "PV — Réunion de lancement.pdf",
        type: "PDF",
        author: "Mandataire",
      },
      { name: "Notes de lancement.one", type: "ONENOTE", author: "Freelance" },
    ],
    1: [
      {
        name: "Cahier des charges validé.pdf",
        type: "PDF",
        author: "Mandataire",
      },
    ],
    2: [
      { name: "Rouage_intermediaire.step", type: "STEP", author: "Freelance" },
    ],
  });
  const [summaries, setSummaries] = useState<
    Record<number, Record<string, string>>
  >({
    0: {
      objectives: "Lancer le projet et valider l’organisation générale.",
      subjects:
        "Organisation du projet, responsabilités et calendrier général.",
      conclusion: "L’équipe et le périmètre sont validés.",
      decisions: "Démarrer la construction sur la variante B.",
      actions: "Freelance : préparer la première maquette CAO.",
      openPoints: "Confirmer la tolérance du diamètre d’emboîtage.",
      nextStep: "Revue du cadrage technique.",
    },
    1: {
      objectives: "Valider le cadrage technique et le cahier des charges.",
      subjects: "Exigences fonctionnelles et contraintes d’encombrement.",
      conclusion: "Le cahier des charges est conforme.",
      decisions: "Validation officielle du jalon de cadrage.",
      actions:
        "Mandataire : signer le PV. Freelance : lancer l’étude détaillée.",
      openPoints: "Aucun point bloquant.",
      nextStep: "Revue des premières solutions.",
    },
    2: {
      objectives:
        "Examiner la construction et les premières solutions proposées.",
      subjects: "Architecture du rouage et premières simulations.",
      conclusion: "La solution est viable avec deux ajustements.",
      decisions: "Conserver le rapport de transmission proposé.",
      actions: "Freelance : corriger les deux entraxes signalés.",
      openPoints: "Contrôler la réserve de marche simulée.",
      nextStep: "Validation intermédiaire.",
    },
  });
  const sessions = [
    {
      date: "04 août",
      objective: "Lancement du projet et validation de l’organisation",
      status: "Terminée",
      kind: "past",
      mandatory: false,
    },
    {
      date: "08 août",
      objective: "Cadrage technique et validation du cahier des charges",
      status: "Jalon obligatoire 1",
      kind: "past",
      mandatory: true,
    },
    {
      date: "13 août",
      objective: "Revue de la construction et des premières solutions",
      status: "Terminée",
      kind: "past",
      mandatory: false,
    },
    {
      date: "20 août",
      objective: "Validation intermédiaire de la solution retenue",
      status: "Prochaine séance",
      kind: "next",
      mandatory: true,
    },
    {
      date: "29 août",
      objective: "Contrôle des plans et des livrables intermédiaires",
      status: "À venir",
      kind: "future",
      mandatory: false,
    },
    {
      date: "08 sept.",
      objective: "Pré-validation technique avant livraison",
      status: "À venir",
      kind: "future",
      mandatory: false,
    },
    {
      date: "18 sept.",
      objective: "Livraison technique et validation finale du projet",
      status: "Jalon obligatoire 3",
      kind: "future",
      mandatory: true,
    },
  ];
  useEffect(() => {
    const track = trackRef.current;
    const next = nextRef.current;
    if (track && next)
      track.scrollLeft =
        next.offsetLeft - track.clientWidth / 2 + next.clientWidth / 2;
  }, [projectTitle]);
  const move = (direction: number) =>
    trackRef.current?.scrollBy({ left: direction * 300, behavior: "smooth" });
  const openSession = (index: number) => {
    setSelectedIndex(index);
    setOpenedIndex(index);
    setDetailTab("Documents");
  };
  const addFile = (index: number, author: string, file?: File) => {
    if (!file) return;
    const extension = (file.name.split(".").pop() || "FICHIER").toUpperCase();
    setDocuments((current) => ({
      ...current,
      [index]: [
        ...(current[index] || []),
        { name: file.name, type: extension, author },
      ],
    }));
  };
  const summaryFields = [
    { key: "objectives", label: "Objectifs de la séance" },
    { key: "subjects", label: "Sujets abordés" },
    { key: "conclusion", label: "Conclusion de la séance" },
    { key: "decisions", label: "Décisions prises" },
    { key: "actions", label: "Actions et responsables" },
    { key: "openPoints", label: "Points ouverts" },
    { key: "nextStep", label: "Prochaine étape" },
  ];
  const currentSummary = summaries[openedIndex ?? selectedIndex] || {};
  const updateSummary = (key: string, value: string) => {
    const index = openedIndex ?? selectedIndex;
    setSummaries((current) => ({
      ...current,
      [index]: { ...(current[index] || {}), [key]: value },
    }));
  };
  const openedSession = openedIndex !== null ? sessions[openedIndex] : null;
  const isValidated =
    openedIndex !== null && validatedSessions.includes(openedIndex);
  const isRecentSession = openedIndex === 2;
  const canFreelanceEdit =
    role === "Freelance" && isRecentSession && !isValidated;
  const canMandataireValidate =
    role === "Mandataire" && isRecentSession && !isValidated;
  const summaryLocked = !canFreelanceEdit;
  const workflowLabel = isValidated
    ? "PV validé · Lecture seule"
    : isRecentSession
      ? role === "Freelance"
        ? "18 h restantes pour compléter le PV"
        : "PV transmis · Validation requise"
      : openedSession?.kind === "past"
        ? "Délai de 24 h terminé"
        : "Disponible après la séance";
  const selectAndCenter = (index: number, card: HTMLElement) => {
    setSelectedIndex(index);
    const track = trackRef.current;
    if (track)
      track.scrollTo({
        left: card.offsetLeft - track.clientWidth / 2 + card.clientWidth / 2,
        behavior: "smooth",
      });
  };
  return (
    <>
      <section
        className="sessions-wheel"
        aria-label="Historique et prochaines séances"
      >
        <div className="sessions-head">
          <div>
            <span data-gui-copy="copy0001">
              <GuiCopy id="copy0001.0" />
            </span>
            <h3 data-gui-copy="copy0002">
              <GuiCopy id="copy0002.0" />
            </h3>
          </div>
          <div>
            <button
              data-gui-copy="copy0003"
              onClick={() => move(-1)}
              aria-label="Voir les séances précédentes"
            >
              <GuiCopy id="copy0003.0" />
            </button>
            <button
              data-gui-copy="copy0004"
              onClick={() => move(1)}
              aria-label="Voir les séances suivantes"
            >
              <GuiCopy id="copy0004.0" />
            </button>
          </div>
        </div>
        <div className="sessions-track" ref={trackRef}>
          {sessions.map((session, index) => (
            <article
              ref={session.kind === "next" ? nextRef : undefined}
              tabIndex={0}
              onClick={(event) => selectAndCenter(index, event.currentTarget)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  selectAndCenter(index, event.currentTarget);
                }
              }}
              className={`${session.kind} ${session.mandatory ? "mandatory" : ""} ${selectedIndex === index ? "selected" : ""}`}
              key={session.date + session.objective}
            >
              <div className="session-index">{index + 1}</div>
              <span className="session-state">{session.status}</span>
              <h4>{projectTitle}</h4>
              <small data-gui-copy="copy0005">
                <GuiCopy id="copy0005.0" />
              </small>
              <p>{session.objective}</p>
              <time>{session.date} 2026</time>
              {session.mandatory && (
                <b data-gui-copy="copy0006">
                  <GuiCopy id="copy0006.0" />
                </b>
              )}
              <button
                data-gui-copy="copy0007"
                className="session-open"
                onClick={(event) => {
                  event.stopPropagation();
                  openSession(index);
                }}
              >
                <GuiCopy id="copy0007.0" />
              </button>
            </article>
          ))}
        </div>
        <div className="sessions-legend">
          <span data-gui-copy="copy1216">
            <i></i>
            <GuiCopy id="copy1216.0" />
          </span>
          <span data-gui-copy="copy1217">
            <i></i>
            <GuiCopy id="copy1217.0" />
          </span>
          <span data-gui-copy="copy1218">
            <i></i>
            <GuiCopy id="copy1218.0" />
          </span>
        </div>
      </section>
      {openedSession && openedIndex !== null && (
        <div
          className="session-detail-overlay"
          onMouseDown={() => setOpenedIndex(null)}
        >
          <section
            className="project-popup session-detail-popup"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="project-popup-head">
              <div>
                <span>
                  SÉANCE {openedIndex + 1} ·{" "}
                  {openedSession.status.toUpperCase()}
                </span>
                <h2>{projectTitle}</h2>
                <p>
                  {openedSession.objective} · {openedSession.date} 2026
                </p>
              </div>
              <button
                data-gui-copy="copy0008"
                className="project-close"
                onClick={() => setOpenedIndex(null)}
                aria-label="Fermer la séance"
              >
                <GuiCopy id="copy0008.0" />
              </button>
            </div>
            <nav
              className="project-tabs session-detail-tabs"
              aria-label="Contenu de la séance"
            >
              {["Documents", "Résumé"].map((tab) => (
                <button
                  key={tab}
                  className={detailTab === tab ? "active" : ""}
                  onClick={() => setDetailTab(tab)}
                >
                  {tab}
                </button>
              ))}
            </nav>
            <div className="project-popup-body session-detail-body">
              {detailTab === "Documents" ? (
                <>
                  <div className="session-section-heading">
                    <div>
                      <span data-gui-copy="copy0009">
                        <GuiCopy id="copy0009.0" />
                      </span>
                      <h3 data-gui-copy="copy0010">
                        <GuiCopy id="copy0010.0" />
                      </h3>
                    </div>
                    <div className="session-upload-actions">
                      <label data-gui-copy="copy1219">
                        <GuiCopy id="copy1219.0" />
                        <input
                          type="file"
                          accept=".pdf,.one,.onepkg,.step,.stp,.doc,.docx,.xlsx"
                          onChange={(event) =>
                            addFile(
                              openedIndex,
                              "Freelance",
                              event.target.files?.[0],
                            )
                          }
                        />
                      </label>
                      <label data-gui-copy="copy1220">
                        <GuiCopy id="copy1220.0" />
                        <input
                          type="file"
                          accept=".pdf,.one,.onepkg,.step,.stp,.doc,.docx,.xlsx"
                          onChange={(event) =>
                            addFile(
                              openedIndex,
                              "Mandataire",
                              event.target.files?.[0],
                            )
                          }
                        />
                      </label>
                    </div>
                  </div>
                  <div className="session-documents">
                    {(documents[openedIndex] || []).length ? (
                      (documents[openedIndex] || []).map((doc, index) => (
                        <article key={doc.name + index}>
                          <i>{doc.type}</i>
                          <div>
                            <b>{doc.name}</b>
                            <span>Ajouté par {doc.author}</span>
                          </div>
                          <button
                            data-gui-copy="copy0011"
                            aria-label={`Ouvrir ${doc.name}`}
                          >
                            <GuiCopy id="copy0011.0" />
                          </button>
                        </article>
                      ))
                    ) : (
                      <div
                        data-gui-copy="copy0012"
                        className="empty-session-docs"
                      >
                        <GuiCopy id="copy0012.0" />
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="session-section-heading">
                    <div>
                      <span data-gui-copy="copy0013">
                        <GuiCopy id="copy0013.0" />
                      </span>
                      <h3 data-gui-copy="copy0014">
                        <GuiCopy id="copy0014.0" />
                      </h3>
                    </div>
                    <em>{workflowLabel}</em>
                  </div>
                  <div
                    className={`pv-workflow ${isValidated ? "validated" : isRecentSession ? "pending" : "locked"}`}
                  >
                    <i data-gui-copy="copy0015">
                      {isValidated ? (
                        <GuiCopy id="copy0015.0" />
                      ) : isRecentSession ? (
                        <GuiCopy id="copy0015.1" />
                      ) : (
                        <GuiCopy id="copy0015.2" />
                      )}
                    </i>
                    <div>
                      <b data-gui-copy="copy0016">
                        {isValidated ? (
                          <GuiCopy id="copy0016.0" />
                        ) : isRecentSession ? (
                          <GuiCopy id="copy0016.1" />
                        ) : (
                          <GuiCopy id="copy0016.2" />
                        )}
                      </b>
                      <span data-gui-copy="copy0017">
                        {isValidated ? (
                          <GuiCopy id="copy0017.0" />
                        ) : isRecentSession ? (
                          <GuiCopy id="copy0017.1" />
                        ) : (
                          <GuiCopy id="copy0017.2" />
                        )}
                      </span>
                    </div>
                  </div>
                  <div
                    className={`session-summary-grid ${summaryLocked ? "read-only" : ""}`}
                  >
                    {summaryFields.map((field) => (
                      <label key={field.key}>
                        <span>{field.label}</span>
                        <textarea
                          disabled={summaryLocked}
                          value={currentSummary[field.key] || ""}
                          onChange={(event) =>
                            updateSummary(field.key, event.target.value)
                          }
                          placeholder="Saisir les informations à la fin de la séance…"
                        />
                      </label>
                    ))}
                  </div>
                  <div className="summary-save">
                    {canFreelanceEdit && (
                      <button data-gui-copy="copy0018">
                        <GuiCopy id="copy0018.0" />
                      </button>
                    )}
                    {canMandataireValidate && (
                      <button
                        data-gui-copy="copy0019"
                        onClick={() =>
                          setValidatedSessions((current) => [
                            ...current,
                            openedIndex,
                          ])
                        }
                      >
                        <GuiCopy id="copy0019.0" />
                      </button>
                    )}
                    {summaryLocked && !canMandataireValidate && (
                      <span data-gui-copy="copy0020" className="summary-locked">
                        <GuiCopy id="copy0020.0" />
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>
          </section>
        </div>
      )}
    </>
  );
}

function QuoteRequestsBoard() {
  const requests = [
    {
      id: "DEV-034",
      title: "Petite seconde décentrée",
      client: "Maison Aster",
      received: "Aujourd’hui · 09:42",
      status: "Nouvelle demande",
      budget: "Budget souhaité : CHF 18’000",
      need: "Adapter une petite seconde sur un mouvement existant, avec étude d’intégration et dossier de plans.",
      price: "CHF 21’500",
      rank: "C",
      credits: "30",
      duration: "6 semaines",
      document: "Demande_de_devis_petite_seconde.docx",
      documentType: "Word",
      documentFormat: "DOCX",
    },
    {
      id: "DEV-031",
      title: "Étude barillet longue réserve",
      client: "Orbe Manufacture",
      received: "Hier · 15:18",
      status: "Contre-proposition",
      budget: "Objectif client : inférieur à CHF 35’000",
      need: "Étudier un barillet longue réserve et fournir les simulations, la construction et les plans de principe.",
      price: "CHF 38’400",
      rank: "A",
      credits: "80",
      duration: "14 semaines",
      document: "Parametres_barillet_longue_reserve.xlsx",
      documentType: "Excel",
      documentFormat: "XLSX",
    },
    {
      id: "DEV-029",
      title: "Dossier de plans calibre existant",
      client: "Atelier Meridian",
      received: "16 août · 11:05",
      status: "Proposition envoyée",
      budget: "Budget communiqué : CHF 7’500",
      need: "Finaliser la mise en plans et la nomenclature d’un calibre déjà construit.",
      price: "CHF 7’200",
      rank: "D",
      credits: "15",
      duration: "3 semaines",
      document: "Demande_mise_en_plans_calibre.docx",
      documentType: "Word",
      documentFormat: "DOCX",
    },
  ];
  const [selected, setSelected] = useState<(typeof requests)[number] | null>(
    null,
  );
  const [tab, setTab] = useState("Demande");
  const [price, setPrice] = useState(requests[0].price);
  const [rank, setRank] = useState(requests[0].rank);
  const [credits, setCredits] = useState(requests[0].credits);
  const [duration, setDuration] = useState(requests[0].duration);
  const [billing, setBilling] = useState(
    "Paiement en 3 fois · 30 % / 40 % / 30 %",
  );
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);
  const [stageUploads, setStageUploads] = useState<
    Record<string, { name: string; format: string }[]>
  >({});
  const openRequest = (request: (typeof requests)[number]) => {
    setSelected(request);
    setTab("Demande");
    setPrice(request.price);
    setRank(request.rank);
    setCredits(request.credits);
    setDuration(request.duration);
    setNote("");
    setSent(false);
  };
  const rankCredits: Record<string, string> = {
    D: "15",
    C: "30",
    B: "50",
    A: "75",
    S: "100",
  };
  const tabs = [
    "Demande",
    "Document mandataire",
    "Chiffrage",
    "Facturation",
    "Révision",
    "Historique",
  ];
  const currentRequest = selected || requests[0];
  const stageDocuments: Record<
    string,
    {
      name: string;
      type: string;
      format: string;
      author: string;
      status: string;
    }[]
  > = {
    Demande: [
      {
        name: currentRequest.document,
        type: currentRequest.documentType,
        format: currentRequest.documentFormat,
        author: currentRequest.client,
        status: "Document reçu",
      },
    ],
    "Document mandataire": [
      {
        name: currentRequest.document,
        type: currentRequest.documentType,
        format: currentRequest.documentFormat,
        author: currentRequest.client,
        status: "Document original",
      },
    ],
    Chiffrage: [
      {
        name: "Chiffrage_admin_metier.xlsx",
        type: "Excel",
        format: "XLSX",
        author: "Claire Dubois",
        status: "À compléter hors plateforme",
      },
    ],
    Facturation: [
      {
        name: "Conditions_de_facturation.docx",
        type: "Word",
        format: "DOCX",
        author: "Admin métier",
        status: "Modèle disponible",
      },
    ],
    Révision: [
      {
        name: "Proposition_revisee.xlsx",
        type: "Excel",
        format: "XLSX",
        author: "Claire Dubois",
        status:
          currentRequest.status === "Contre-proposition"
            ? "Révision demandée"
            : "Aucune révision demandée",
      },
    ],
    Historique: [
      {
        name: currentRequest.document,
        type: currentRequest.documentType,
        format: currentRequest.documentFormat,
        author: currentRequest.client,
        status: "Version 1 · Demande",
      },
      {
        name: "Proposition_admin_v1.pdf",
        type: "PDF",
        format: "PDF",
        author: "Admin métier",
        status: "Version 2 · Proposition",
      },
    ],
  };
  return (
    <section className="quote-workspace">
      <div className="quote-workspace-head">
        <div>
          <span data-gui-copy="copy0021">
            <GuiCopy id="copy0021.0" />
          </span>
          <h3 data-gui-copy="copy0022">
            <GuiCopy id="copy0022.0" />
          </h3>
          <p data-gui-copy="copy0023">
            <GuiCopy id="copy0023.0" />
          </p>
        </div>
        <button data-gui-copy="copy0024">
          <GuiCopy id="copy0024.0" />
        </button>
      </div>
      <div className="quote-kpis">
        <article>
          <b data-gui-copy="copy0025">
            <GuiCopy id="copy0025.0" />
          </b>
          <span data-gui-copy="copy0026">
            <GuiCopy id="copy0026.0" />
          </span>
        </article>
        <article>
          <b data-gui-copy="copy0027">
            <GuiCopy id="copy0027.0" />
          </b>
          <span data-gui-copy="copy0028">
            <GuiCopy id="copy0028.0" />
          </span>
        </article>
        <article>
          <b data-gui-copy="copy0029">
            <GuiCopy id="copy0029.0" />
          </b>
          <span data-gui-copy="copy0030">
            <GuiCopy id="copy0030.0" />
          </span>
        </article>
        <article>
          <b data-gui-copy="copy0031">
            <GuiCopy id="copy0031.0" />
          </b>
          <span data-gui-copy="copy0032">
            <GuiCopy id="copy0032.0" />
          </span>
        </article>
      </div>
      <div className="quote-card-grid">
        {requests.map((request) => (
          <button key={request.id} onClick={() => openRequest(request)}>
            <span>
              <i>{request.id}</i>
              <em>{request.status}</em>
            </span>
            <h3>{request.title}</h3>
            <p>
              {request.client} · {request.received}
            </p>
            <div>
              <strong>{request.price}</strong>
              <b>Classe {request.rank}</b>
              <b>{request.credits} crédits</b>
            </div>
            <small data-gui-copy="copy0033">
              <GuiCopy id="copy0033.0" />
            </small>
          </button>
        ))}
      </div>
      {selected && (
        <div className="project-overlay" onMouseDown={() => setSelected(null)}>
          <section
            className="project-popup quote-popup"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="project-popup-head">
              <div>
                <span>DEMANDE DE DEVIS · {selected.id}</span>
                <h2>{selected.title}</h2>
                <p>
                  {selected.client} · Reçue {selected.received}
                </p>
              </div>
              <button
                data-gui-copy="copy0034"
                className="project-close"
                onClick={() => setSelected(null)}
                aria-label="Fermer le devis"
              >
                <GuiCopy id="copy0034.0" />
              </button>
            </div>
            <nav
              className="project-tabs quote-tabs"
              aria-label="Informations du devis"
            >
              {tabs.map((item) => (
                <button
                  key={item}
                  className={tab === item ? "active" : ""}
                  onClick={() => setTab(item)}
                >
                  {item}
                </button>
              ))}
            </nav>
            <div className="project-popup-body quote-popup-body">
              <div className="project-tab-title">
                <span>{tab}</span>
                <em>{selected.status}</em>
              </div>
              <div className="quote-document-stage">
                <div className="quote-document-stage-head">
                  <div>
                    <span data-gui-copy="copy0035">
                      <GuiCopy id="copy0035.0" />
                    </span>
                    <h3>{tab}</h3>
                    <p data-gui-copy="copy0036">
                      <GuiCopy id="copy0036.0" />
                    </p>
                  </div>
                  <label data-gui-copy="copy1221">
                    <GuiCopy id="copy1221.0" />
                    <input
                      type="file"
                      accept=".doc,.docx,.xls,.xlsx,.pdf"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (!file) return;
                        const format = (
                          file.name.split(".").pop() || "FICHIER"
                        ).toUpperCase();
                        setStageUploads((current) => ({
                          ...current,
                          [tab]: [
                            ...(current[tab] || []),
                            { name: file.name, format },
                          ],
                        }));
                      }}
                    />
                  </label>
                </div>
                <div className="quote-stage-file-grid">
                  {[
                    ...stageDocuments[tab],
                    ...(stageUploads[tab] || []).map((file) => ({
                      ...file,
                      type: file.format,
                      author: "Vous",
                      status: "Ajouté à l’instant",
                    })),
                  ].map((document, index) => (
                    <article key={`${document.name}-${index}`}>
                      <i>
                        <b>{document.format}</b>
                        <span data-gui-copy="copy0037">
                          <GuiCopy id="copy0037.0" />
                        </span>
                      </i>
                      <div>
                        <small>{document.status}</small>
                        <h4>{document.name}</h4>
                        <p>
                          Type de fichier : {document.type} · Déposé par{" "}
                          {document.author}
                        </p>
                      </div>
                      <button data-gui-copy="copy0038">
                        <GuiCopy id="copy0038.0" />
                      </button>
                    </article>
                  ))}
                </div>
              </div>
              {false && tab === "Demande" && (
                <div className="quote-tab-content">
                  <div className="client-budget">
                    <i data-gui-copy="copy0039">
                      <GuiCopy id="copy0039.0" />
                    </i>
                    <div>
                      <b data-gui-copy="copy0040">
                        <GuiCopy id="copy0040.0" />
                      </b>
                      <span>{selected?.budget}</span>
                    </div>
                  </div>
                  <div className="quote-request-summary">
                    <article>
                      <span data-gui-copy="copy0041">
                        <GuiCopy id="copy0041.0" />
                      </span>
                      <p>{selected?.need}</p>
                    </article>
                    <article>
                      <span data-gui-copy="copy0042">
                        <GuiCopy id="copy0042.0" />
                      </span>
                      <b>{selected?.client}</b>
                      <small data-gui-copy="copy0043">
                        <GuiCopy id="copy0043.0" />
                      </small>
                    </article>
                    <article>
                      <span data-gui-copy="copy0044">
                        <GuiCopy id="copy0044.0" />
                      </span>
                      <b>{selected?.document}</b>
                      <small>
                        {selected?.documentType} · {selected?.documentFormat} ·
                        Déposé par {selected?.client}
                      </small>
                      <button
                        data-gui-copy="copy0045"
                        className="quote-document-link"
                        onClick={() => setTab("Document mandataire")}
                      >
                        <GuiCopy id="copy0045.0" />
                      </button>
                    </article>
                  </div>
                </div>
              )}
              {false && tab === "Document mandataire" && (
                <div className="quote-tab-content quote-mandate-document">
                  <div className="quote-document-card">
                    <div className="template-file-icon">
                      <b>{selected?.documentFormat}</b>
                      <i data-gui-copy="copy0046">
                        <GuiCopy id="copy0046.0" />
                      </i>
                    </div>
                    <span data-gui-copy="copy0047">
                      <GuiCopy id="copy0047.0" />
                    </span>
                    <h3>{selected?.document}</h3>
                    <strong>
                      Type de fichier : {selected?.documentType} ·{" "}
                      {selected?.documentFormat}
                    </strong>
                    <p data-gui-copy="copy0048">
                      <GuiCopy id="copy0048.0" />
                    </p>
                    <small>
                      Déposé par <b>{selected?.client}</b> ·{" "}
                      {selected?.received}
                    </small>
                  </div>
                  <div className="quote-document-preview">
                    <span data-gui-copy="copy0049">
                      <GuiCopy id="copy0049.0" />
                    </span>
                    <h3>Demande de devis — {selected?.title}</h3>
                    <div>
                      <b data-gui-copy="copy0050">
                        <GuiCopy id="copy0050.0" />
                      </b>
                      <p>{selected?.client}</p>
                    </div>
                    <div>
                      <b data-gui-copy="copy0051">
                        <GuiCopy id="copy0051.0" />
                      </b>
                      <p>{selected?.need}</p>
                    </div>
                    <div>
                      <b data-gui-copy="copy0052">
                        <GuiCopy id="copy0052.0" />
                      </b>
                      <p>{selected?.budget}</p>
                    </div>
                    <em data-gui-copy="copy0053">
                      <GuiCopy id="copy0053.0" />
                    </em>
                  </div>
                </div>
              )}
              {false && tab === "Paramètres mandataire" && (
                <div className="quote-tab-content mandate-parameters">
                  <div className="mandate-parameters-head">
                    <div>
                      <span data-gui-copy="copy0054">
                        <GuiCopy id="copy0054.0" />
                      </span>
                      <h3 data-gui-copy="copy0055">
                        <GuiCopy id="copy0055.0" />
                      </h3>
                      <p data-gui-copy="copy0056">
                        <GuiCopy id="copy0056.0" />
                      </p>
                    </div>
                    <em data-gui-copy="copy0057">
                      <GuiCopy id="copy0057.0" />
                    </em>
                  </div>
                  <div className="mandate-parameter-groups">
                    <section>
                      <span data-gui-copy="copy0058">
                        <GuiCopy id="copy0058.0" />
                      </span>
                      <article>
                        <small data-gui-copy="copy0059">
                          <GuiCopy id="copy0059.0" />
                        </small>
                        <b data-gui-copy="copy0060">
                          <GuiCopy id="copy0060.0" />
                        </b>
                      </article>
                      <article>
                        <small data-gui-copy="copy0061">
                          <GuiCopy id="copy0061.0" />
                        </small>
                        <b data-gui-copy="copy0062">
                          <GuiCopy id="copy0062.0" />
                        </b>
                      </article>
                      <article>
                        <small data-gui-copy="copy0063">
                          <GuiCopy id="copy0063.0" />
                        </small>
                        <b data-gui-copy="copy0064">
                          <GuiCopy id="copy0064.0" />
                        </b>
                      </article>
                      <article>
                        <small data-gui-copy="copy0065">
                          <GuiCopy id="copy0065.0" />
                        </small>
                        <b data-gui-copy="copy0066">
                          <GuiCopy id="copy0066.0" />
                        </b>
                      </article>
                    </section>
                    <section>
                      <span data-gui-copy="copy0067">
                        <GuiCopy id="copy0067.0" />
                      </span>
                      <article>
                        <small data-gui-copy="copy0068">
                          <GuiCopy id="copy0068.0" />
                        </small>
                        <b data-gui-copy="copy0069">
                          <GuiCopy id="copy0069.0" />
                        </b>
                      </article>
                      <article>
                        <small data-gui-copy="copy0070">
                          <GuiCopy id="copy0070.0" />
                        </small>
                        <b data-gui-copy="copy0071">
                          <GuiCopy id="copy0071.0" />
                        </b>
                      </article>
                      <article>
                        <small data-gui-copy="copy0072">
                          <GuiCopy id="copy0072.0" />
                        </small>
                        <b data-gui-copy="copy0073">
                          <GuiCopy id="copy0073.0" />
                        </b>
                      </article>
                      <article>
                        <small data-gui-copy="copy0074">
                          <GuiCopy id="copy0074.0" />
                        </small>
                        <b data-gui-copy="copy0075">
                          <GuiCopy id="copy0075.0" />
                        </b>
                      </article>
                    </section>
                    <section>
                      <span data-gui-copy="copy0076">
                        <GuiCopy id="copy0076.0" />
                      </span>
                      <article>
                        <small data-gui-copy="copy0077">
                          <GuiCopy id="copy0077.0" />
                        </small>
                        <b data-gui-copy="copy0078">
                          <GuiCopy id="copy0078.0" />
                        </b>
                      </article>
                      <article>
                        <small data-gui-copy="copy0079">
                          <GuiCopy id="copy0079.0" />
                        </small>
                        <b data-gui-copy="copy0080">
                          <GuiCopy id="copy0080.0" />
                        </b>
                      </article>
                      <article>
                        <small data-gui-copy="copy0081">
                          <GuiCopy id="copy0081.0" />
                        </small>
                        <b data-gui-copy="copy0082">
                          <GuiCopy id="copy0082.0" />
                        </b>
                      </article>
                      <article>
                        <small data-gui-copy="copy0083">
                          <GuiCopy id="copy0083.0" />
                        </small>
                        <b data-gui-copy="copy0084">
                          <GuiCopy id="copy0084.0" />
                        </b>
                      </article>
                    </section>
                    <section>
                      <span data-gui-copy="copy0085">
                        <GuiCopy id="copy0085.0" />
                      </span>
                      <article>
                        <small data-gui-copy="copy0086">
                          <GuiCopy id="copy0086.0" />
                        </small>
                        <b data-gui-copy="copy0087">
                          <GuiCopy id="copy0087.0" />
                        </b>
                      </article>
                      <article>
                        <small data-gui-copy="copy0088">
                          <GuiCopy id="copy0088.0" />
                        </small>
                        <b data-gui-copy="copy0089">
                          <GuiCopy id="copy0089.0" />
                        </b>
                      </article>
                      <article>
                        <small data-gui-copy="copy0090">
                          <GuiCopy id="copy0090.0" />
                        </small>
                        <b data-gui-copy="copy0091">
                          <GuiCopy id="copy0091.0" />
                        </b>
                      </article>
                      <article>
                        <small data-gui-copy="copy0092">
                          <GuiCopy id="copy0092.0" />
                        </small>
                        <b data-gui-copy="copy0093">
                          <GuiCopy id="copy0093.0" />
                        </b>
                      </article>
                    </section>
                  </div>
                  <div className="parameter-impact">
                    <i data-gui-copy="copy0094">
                      <GuiCopy id="copy0094.0" />
                    </i>
                    <div>
                      <b data-gui-copy="copy0095">
                        <GuiCopy id="copy0095.0" />
                      </b>
                      <span data-gui-copy="copy0096">
                        <GuiCopy id="copy0096.0" />
                      </span>
                    </div>
                    <button
                      data-gui-copy="copy0097"
                      onClick={() => setTab("Chiffrage")}
                    >
                      <GuiCopy id="copy0097.0" />
                    </button>
                  </div>
                </div>
              )}
              {false && tab === "Chiffrage" && (
                <div className="quote-tab-content">
                  <div className="quote-fields">
                    <label data-gui-copy="copy1222">
                      <GuiCopy id="copy1222.0" />
                      <input
                        value={price}
                        onChange={(event) => setPrice(event.target.value)}
                      />
                    </label>
                    <label data-gui-copy="copy1223">
                      <GuiCopy id="copy1223.0" />
                      <select
                        value={rank}
                        onChange={(event) => {
                          setRank(event.target.value);
                          setCredits(rankCredits[event.target.value]);
                        }}
                      >
                        {["D", "C", "B", "A", "S"].map((value) => (
                          <option key={value}>{value}</option>
                        ))}
                      </select>
                    </label>
                    <label data-gui-copy="copy1224">
                      <GuiCopy id="copy1224.0" />
                      <input
                        type="number"
                        min="1"
                        max="100"
                        value={credits}
                        onChange={(event) => setCredits(event.target.value)}
                      />
                    </label>
                    <label data-gui-copy="copy1225">
                      <GuiCopy id="copy1225.0" />
                      <input
                        value={duration}
                        onChange={(event) => setDuration(event.target.value)}
                      />
                    </label>
                    <label data-gui-copy="copy1226" className="wide">
                      <GuiCopy id="copy1226.0" />
                      <textarea defaultValue="Étude technique, construction CAO, dossier de plans et suivi des trois jalons obligatoires." />
                    </label>
                    <label data-gui-copy="copy1227" className="wide">
                      <GuiCopy id="copy1227.0" />
                      <textarea defaultValue="Maquette 3D, plans de fabrication, nomenclature et dossier de validation." />
                    </label>
                  </div>
                </div>
              )}
              {false && tab === "Facturation" && (
                <div className="quote-tab-content">
                  <div className="quote-fields billing-tab">
                    <label data-gui-copy="copy1228" className="wide">
                      <GuiCopy id="copy1228.0" />
                      <select
                        value={billing}
                        onChange={(event) => setBilling(event.target.value)}
                      >
                        <option>Paiement en 3 fois · 30 % / 40 % / 30 %</option>
                        <option>Forfait à la livraison</option>
                        <option>Facturation à l’heure</option>
                        <option>Facturation à la demi-journée</option>
                      </select>
                    </label>
                    <label data-gui-copy="copy1229">
                      <GuiCopy id="copy1229.0" />
                      <input defaultValue="30 % · CHF 6’450" />
                    </label>
                    <label data-gui-copy="copy1230">
                      <GuiCopy id="copy1230.0" />
                      <input defaultValue="40 % · CHF 8’600" />
                    </label>
                    <label data-gui-copy="copy1231">
                      <GuiCopy id="copy1231.0" />
                      <input defaultValue="30 % · CHF 6’450" />
                    </label>
                    <label data-gui-copy="copy1232">
                      <GuiCopy id="copy1232.0" />
                      <input defaultValue="30 jours" />
                    </label>
                  </div>
                  <div className="quote-adjustment">
                    <b data-gui-copy="copy0098">
                      <GuiCopy id="copy0098.0" />
                    </b>
                    <span data-gui-copy="copy0099">
                      <GuiCopy id="copy0099.0" />
                    </span>
                  </div>
                </div>
              )}
              {false && tab === "Révision" && (
                <div className="quote-tab-content">
                  <div className="quote-adjustment">
                    <b data-gui-copy="copy0100">
                      <GuiCopy id="copy0100.0" />
                    </b>
                    <span data-gui-copy="copy0101">
                      <GuiCopy id="copy0101.0" />
                    </span>
                  </div>
                  <div className="quote-fields">
                    <label data-gui-copy="copy1233">
                      <GuiCopy id="copy1233.0" />
                      <input
                        value={price}
                        onChange={(event) => setPrice(event.target.value)}
                      />
                    </label>
                    <label data-gui-copy="copy1234">
                      <GuiCopy id="copy1234.0" />
                      <input
                        value={duration}
                        onChange={(event) => setDuration(event.target.value)}
                      />
                    </label>
                    <label data-gui-copy="copy1235" className="wide">
                      <GuiCopy id="copy1235.0" />
                      <textarea placeholder="Ex. Mise en plans partielle au lieu du dossier complet…" />
                    </label>
                    <label data-gui-copy="copy1236" className="wide">
                      <GuiCopy id="copy1236.0" />
                      <textarea
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                        placeholder="Expliquez les ajustements réalisés…"
                      />
                    </label>
                  </div>
                </div>
              )}
              {false && tab === "Historique" && (
                <div className="quote-tab-content">
                  <div className="quote-history">
                    <span data-gui-copy="copy0102">
                      <GuiCopy id="copy0102.0" />
                    </span>
                    <article>
                      <i data-gui-copy="copy0103">
                        <GuiCopy id="copy0103.0" />
                      </i>
                      <div>
                        <b data-gui-copy="copy0104">
                          <GuiCopy id="copy0104.0" />
                        </b>
                        <small>{selected?.received}</small>
                      </div>
                    </article>
                    {selected?.status !== "Nouvelle demande" && (
                      <article>
                        <i data-gui-copy="copy0105">
                          <GuiCopy id="copy0105.0" />
                        </i>
                        <div>
                          <b>Première proposition · {selected?.price}</b>
                          <small data-gui-copy="copy0106">
                            <GuiCopy id="copy0106.0" />
                          </small>
                        </div>
                      </article>
                    )}
                    {selected?.status === "Contre-proposition" && (
                      <article>
                        <i data-gui-copy="copy0107">
                          <GuiCopy id="copy0107.0" />
                        </i>
                        <div>
                          <b data-gui-copy="copy0108">
                            <GuiCopy id="copy0108.0" />
                          </b>
                          <small data-gui-copy="copy0109">
                            <GuiCopy id="copy0109.0" />
                          </small>
                        </div>
                      </article>
                    )}
                    {sent && (
                      <article className="latest">
                        <i data-gui-copy="copy0110">
                          <GuiCopy id="copy0110.0" />
                        </i>
                        <div>
                          <b>Nouvelle proposition envoyée · {price}</b>
                          <small>
                            Classe {rank} · {credits} crédits · {duration}
                          </small>
                        </div>
                      </article>
                    )}
                  </div>
                </div>
              )}
              <footer className="quote-popup-actions">
                <span data-gui-copy="copy0111">
                  <GuiCopy id="copy0111.0" />
                </span>
                <button data-gui-copy="copy0112" className="primary">
                  <GuiCopy id="copy0112.0" />
                </button>
              </footer>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

function AdminQuoteFlow({
  quotes,
  onTransmit,
}: {
  quotes: QuoteRequest[];
  onTransmit: MvpSharedProps["onTransmitQuote"];
}) {
  const pending = quotes.filter((quote) => quote.status === "pending");
  const [selected, setSelected] = useState<QuoteRequest | null>(null);
  const [form, setForm] = useState({
    projectClass: "C",
    credits: "30",
    price: "",
    eurekaQuoteNumber: "",
    eurekaProjectName: "",
  });
  const [file, setFile] = useState<File | null>(null);
  const [addCounterQuote, setAddCounterQuote] = useState(false);
  const submit = () => {
    if (
      !selected ||
      !form.price ||
      !form.eurekaQuoteNumber.trim() ||
      !form.eurekaProjectName.trim() ||
      (addCounterQuote && !file)
    )
      return;
    onTransmit(selected.id, {
      projectClass: form.projectClass,
      credits: Number(form.credits),
      price: Number(form.price),
      eurekaQuoteNumber: form.eurekaQuoteNumber.trim(),
      eurekaProjectName: form.eurekaProjectName.trim(),
      eurekaFile: file
        ? {
            id: `${selected.id}-eureka`,
            name: "Devis Eurêka",
            description: "Contre-devis transmis par l’Admin Métier",
            fileName: file.name,
            url: "",
            sourceFile: file,
          }
        : undefined,
    });
    setSelected(null);
  };
  const open = (quote: QuoteRequest) => {
    setSelected(quote);
    setFile(null);
    setAddCounterQuote(false);
    setForm({
      projectClass: "C",
      credits: "30",
      price: "",
      eurekaQuoteNumber: `EUR-DEV-${String(quotes.indexOf(quote) + 1).padStart(3, "0")}`,
      eurekaProjectName: quote.projectName,
    });
  };
  return (
    <section className="mvp-workspace">
      <div className="mvp-board-head">
        <div>
          <span data-gui-copy="copy0113">
            <GuiCopy id="copy0113.0" />
          </span>
          <h3 data-gui-copy="copy0114">
            <GuiCopy id="copy0114.0" />
          </h3>
          <p data-gui-copy="copy0115">
            <GuiCopy id="copy0115.0" />
          </p>
        </div>
      </div>
      <div className="mvp-card-grid">
        {pending.length ? (
          pending.map((quote) => (
            <button key={quote.id} onClick={() => open(quote)}>
              <span>{quote.internalNumber}</span>
              <h3>{quote.projectName}</h3>
              <em data-gui-copy="copy0116">
                <GuiCopy id="copy0116.0" />
              </em>
            </button>
          ))
        ) : (
          <p data-gui-copy="copy0117" className="mvp-empty">
            <GuiCopy id="copy0117.0" />
          </p>
        )}
      </div>
      {selected && (
        <div className="project-overlay" onMouseDown={() => setSelected(null)}>
          <section
            className="project-popup mvp-form-popup"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="project-popup-head">
              <div>
                <span>DEMANDE · {selected.internalNumber}</span>
                <h2>{selected.projectName}</h2>
              </div>
              <button
                data-gui-copy="copy0118"
                className="project-close"
                onClick={() => setSelected(null)}
              >
                <GuiCopy id="copy0118.0" />
              </button>
            </div>
            <div className="project-popup-body">
              <h3 data-gui-copy="copy0119">
                <GuiCopy id="copy0119.0" />
              </h3>
              <div className="mvp-received">
                <article>
                  <small data-gui-copy="copy0120">
                    <GuiCopy id="copy0120.0" />
                  </small>
                  <b>{selected.mandataireNumber}</b>
                </article>
                <article>
                  <small data-gui-copy="copy0121">
                    <GuiCopy id="copy0121.0" />
                  </small>
                  <b>{selected.projectName}</b>
                </article>
                <article>
                  <small data-gui-copy="copy0122">
                    <GuiCopy id="copy0122.0" />
                  </small>
                  <a
                    href={selected.requestFile.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {selected.requestFile.fileName}
                  </a>
                </article>
              </div>
              <h3 data-gui-copy="copy0123">
                <GuiCopy id="copy0123.0" />
              </h3>
              <div className="mvp-form-grid">
                <label data-gui-copy="copy1237">
                  <GuiCopy id="copy1237.0" />
                  <select
                    value={form.projectClass}
                    onChange={(e) =>
                      setForm({ ...form, projectClass: e.target.value })
                    }
                  >
                    {["D", "C", "B", "A", "S"].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
                <label data-gui-copy="copy1238">
                  <GuiCopy id="copy1238.0" />
                  <input
                    type="number"
                    value={form.credits}
                    onChange={(e) =>
                      setForm({ ...form, credits: e.target.value })
                    }
                  />
                </label>
                <label data-gui-copy="copy1239">
                  <GuiCopy id="copy1239.0" />
                  <input
                    type="number"
                    value={form.price}
                    onChange={(e) =>
                      setForm({ ...form, price: e.target.value })
                    }
                  />
                </label>
                <label data-gui-copy="copy1240">
                  <GuiCopy id="copy1240.0" />
                  <input
                    value={form.eurekaQuoteNumber}
                    onChange={(e) =>
                      setForm({ ...form, eurekaQuoteNumber: e.target.value })
                    }
                  />
                </label>
                <label data-gui-copy="copy1241">
                  <GuiCopy id="copy1241.0" />
                  <input
                    value={form.eurekaProjectName}
                    onChange={(e) =>
                      setForm({ ...form, eurekaProjectName: e.target.value })
                    }
                  />
                </label>
              </div>
              <label className="mvp-check-field">
                <input
                  type="checkbox"
                  checked={addCounterQuote}
                  onChange={(e) => {
                    setAddCounterQuote(e.target.checked);
                    if (!e.target.checked) setFile(null);
                  }}
                />
                <span>
                  <b data-gui-copy="copy0124">
                    <GuiCopy id="copy0124.0" />
                  </b>
                  <small data-gui-copy="copy0125">
                    <GuiCopy id="copy0125.0" />
                  </small>
                </span>
              </label>
              {addCounterQuote && (
                <label
                  data-gui-copy="copy1242"
                  className="mvp-file-field mvp-optional-file"
                >
                  <GuiCopy id="copy1242.0" />
                  <input
                    type="file"
                    accept=".doc,.docx,.xls,.xlsx,.pdf"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
                  <small>{file?.name || "Aucun fichier sélectionné"}</small>
                </label>
              )}
              <div className="modal-actions">
                <button
                  data-gui-copy="copy0126"
                  onClick={() => setSelected(null)}
                >
                  <GuiCopy id="copy0126.0" />
                </button>
                <button
                  data-gui-copy="copy0127"
                  className="primary"
                  disabled={
                    !form.price ||
                    !form.eurekaQuoteNumber.trim() ||
                    !form.eurekaProjectName.trim() ||
                    (addCounterQuote && !file)
                  }
                  onClick={submit}
                >
                  <GuiCopy id="copy0127.0" />
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

function MandataireQuoteFlow({
  mode,
  quotes,
  onCreate,
  onAccept,
  onConfirmPayment,
  onDecision,
}: {
  mode: "requests" | "quotes";
  quotes: QuoteRequest[];
  onCreate: MvpSharedProps["onCreateQuote"];
  onAccept: MvpSharedProps["onAcceptQuote"];
  onConfirmPayment: MvpSharedProps["onConfirmQuotePayment"];
  onDecision: MvpSharedProps["onQuoteDecision"];
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [selected, setSelected] = useState<QuoteRequest | null>(null);
  const [number, setNumber] = useState("");
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [paymentQuote, setPaymentQuote] = useState<QuoteRequest | null>(null);
  const [payerName, setPayerName] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("transfer");
  const [processing, setProcessing] = useState(false);
  const [paymentError, setPaymentError] = useState("");
  const list = quotes.filter((q) =>
    mode === "requests"
      ? q.status === "pending"
      : q.status === "sent" || Boolean(q.paymentStatus),
  );
  const create = () => {
    if (!number.trim() || !name.trim() || !file) return;
    onCreate({
      mandataireNumber: number.trim(),
      projectName: name.trim(),
      requestFile: {
        id: `request-${Date.now()}`,
        name: "Demande de devis",
        description: "Document envoyé par le mandataire",
        fileName: file.name,
        url: "",
        sourceFile: file,
      },
    });
    setCreateOpen(false);
    setNumber("");
    setName("");
    setFile(null);
  };
  return (
    <section className="mvp-workspace">
      <div className="mvp-board-head">
        <div>
          <span data-gui-copy="copy0128">
            {mode === "requests" ? (
              <GuiCopy id="copy0128.0" />
            ) : (
              <GuiCopy id="copy0128.1" />
            )}
          </span>
          <h3 data-gui-copy="copy0129">
            {mode === "requests" ? (
              <GuiCopy id="copy0129.0" />
            ) : (
              <GuiCopy id="copy0129.1" />
            )}
          </h3>
        </div>
        {mode === "requests" && (
          <button
            data-gui-copy="copy0130"
            className="primary"
            onClick={() => setCreateOpen(true)}
          >
            <GuiCopy id="copy0130.0" />
          </button>
        )}
      </div>
      <div className="mvp-card-grid">
        {list.length ? (
          list.map((q) => (
            <button
              key={q.id}
              onClick={() => {
                setPaymentError("");
                if (q.paymentStatus === "pending") {
                  setPayerName("");
                  setPaymentQuote(q);
                } else setSelected(q);
              }}
            >
              <span>
                {mode === "requests" ? q.mandataireNumber : q.eurekaQuoteNumber}
              </span>
              <h3>
                {mode === "requests" ? q.projectName : q.eurekaProjectName}
              </h3>
              <em>
                {q.paymentStatus === "pending" ? (
                  "Paiement simulé en attente"
                ) : q.paymentStatus === "validated" ? (
                  "Paiement simulé validé"
                ) : q.paymentStatus === "refused" ? (
                  "Paiement simulé refusé"
                ) : mode === "requests" ? (
                  <GuiCopy id="copy0131.0" />
                ) : (
                  <GuiCopy id="copy0131.1" />
                )}
              </em>
            </button>
          ))
        ) : (
          <p data-gui-copy="copy0132" className="mvp-empty">
            {mode === "requests" ? (
              <GuiCopy id="copy0132.0" />
            ) : (
              <GuiCopy id="copy0132.1" />
            )}
          </p>
        )}
      </div>
      {createOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={() => setCreateOpen(false)}
        >
          <section
            className="modal mvp-small-modal"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <span data-gui-copy="copy0133">
                  <GuiCopy id="copy0133.0" />
                </span>
                <h2 data-gui-copy="copy0134">
                  <GuiCopy id="copy0134.0" />
                </h2>
              </div>
              <button
                data-gui-copy="copy0135"
                onClick={() => setCreateOpen(false)}
              >
                <GuiCopy id="copy0135.0" />
              </button>
            </div>
            <label data-gui-copy="copy1243">
              <GuiCopy id="copy1243.0" />
              <input
                autoFocus
                value={number}
                onChange={(e) => setNumber(e.target.value)}
                placeholder="DEV-2026-001"
              />
            </label>
            <label data-gui-copy="copy1244">
              <GuiCopy id="copy1244.0" />
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Petite seconde"
              />
            </label>
            <label data-gui-copy="copy1245">
              <GuiCopy id="copy1245.0" />
              <input
                type="file"
                accept=".doc,.docx,.xls,.xlsx,.pdf"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
              <small>{file?.name || "Aucun fichier sélectionné"}</small>
            </label>
            <div className="modal-actions">
              <button
                data-gui-copy="copy0136"
                onClick={() => setCreateOpen(false)}
              >
                <GuiCopy id="copy0136.0" />
              </button>
              <button
                data-gui-copy="copy0137"
                className="primary"
                disabled={!number.trim() || !name.trim() || !file}
                onClick={create}
              >
                <GuiCopy id="copy0137.0" />
              </button>
            </div>
          </section>
        </div>
      )}
      {selected && mode === "quotes" && (
        <div
          className="project-overlay"
          onMouseDown={() => {
            if (!processing) setSelected(null);
          }}
        >
          <section
            className="project-popup mvp-form-popup"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="project-popup-head">
              <div>
                <span>DEVIS EURÊKA · {selected.eurekaQuoteNumber}</span>
                <h2>{selected.eurekaProjectName}</h2>
              </div>
              <button
                data-gui-copy="copy0138"
                className="project-close"
                disabled={processing}
                onClick={() => setSelected(null)}
              >
                <GuiCopy id="copy0138.0" />
              </button>
            </div>
            <div className="project-popup-body">
              <div className="mvp-received">
                <article>
                  <small data-gui-copy="copy0139">
                    <GuiCopy id="copy0139.0" />
                  </small>
                  <b>{selected.projectClass}</b>
                </article>
                <article>
                  <small data-gui-copy="copy0140">
                    <GuiCopy id="copy0140.0" />
                  </small>
                  <b>{selected.credits}</b>
                </article>
                <article>
                  <small data-gui-copy="copy0141">
                    <GuiCopy id="copy0141.0" />
                  </small>
                  <b>CHF {selected.price?.toLocaleString("fr-CH")}</b>
                </article>
                <article>
                  <small data-gui-copy="copy0142">
                    <GuiCopy id="copy0142.0" />
                  </small>
                  {selected.eurekaFile ? (
                    <a
                      href={selected.eurekaFile.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {selected.eurekaFile.fileName}
                    </a>
                  ) : (
                    <b data-gui-copy="copy0143">
                      <GuiCopy id="copy0143.0" />
                    </b>
                  )}
                </article>
              </div>
              {paymentError && <p role="alert">{paymentError}</p>}
              {selected.paymentStatus ? (
                <p>
                  Paiement simulé{" "}
                  {selected.paymentStatus === "validated" ? "validé" : "refusé"}
                  .
                </p>
              ) : (
                <div className="modal-actions">
                  <button
                    data-gui-copy="copy0144"
                    disabled={processing}
                    onClick={() => {
                      const message =
                        window.prompt(
                          "Motif de la demande de modification :",
                        ) || "";
                      if (message) {
                        onDecision(selected.id, "revision", message);
                        setSelected(null);
                      }
                    }}
                  >
                    <GuiCopy id="copy0144.0" />
                  </button>
                  <button
                    data-gui-copy="copy0145"
                    disabled={processing}
                    onClick={() => {
                      if (window.confirm("Refuser ce devis ?")) {
                        onDecision(selected.id, "refuse");
                        setSelected(null);
                      }
                    }}
                  >
                    <GuiCopy id="copy0145.0" />
                  </button>
                  <button
                    data-gui-copy="copy0146"
                    className="primary"
                    disabled={processing}
                    onClick={async () => {
                      setPaymentError("");
                      setProcessing(true);
                      try {
                        if (await onAccept(selected.id)) {
                          setPayerName("");
                          setPaymentQuote(selected);
                          setSelected(null);
                        } else
                          setPaymentError(
                            "Acceptation impossible. Fermez cette fenêtre pour consulter le message d’erreur.",
                          );
                      } catch {
                        setPaymentError(
                          "Erreur de connexion. Réessayez ou consultez le statut du devis.",
                        );
                      } finally {
                        setProcessing(false);
                      }
                    }}
                  >
                    <GuiCopy id="copy0146.0" />
                  </button>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
      {paymentQuote && (
        <div
          className="modal-backdrop"
          onMouseDown={() => {
            if (!processing) setPaymentQuote(null);
          }}
        >
          <section
            className="modal mvp-small-modal"
            onMouseDown={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="simulated-payment-title"
          >
            <div className="modal-head">
              <div>
                <span>PAIEMENT SIMULÉ</span>
                <h2 id="simulated-payment-title">
                  {paymentQuote.eurekaProjectName}
                </h2>
              </div>
              <button
                disabled={processing}
                onClick={() => setPaymentQuote(null)}
                aria-label="Fermer"
              >
                ×
              </button>
            </div>
            <p>
              Montant : CHF {paymentQuote.price?.toLocaleString("fr-CH")}. Aucun
              argent ne sera prélevé ni bloqué. Ne saisissez aucune coordonnée
              bancaire réelle.
            </p>
            <label>
              Nom du payeur
              <input
                value={payerName}
                maxLength={100}
                onChange={(e) => setPayerName(e.target.value)}
              />
            </label>
            <label>
              Moyen de paiement simulé
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
              >
                <option value="transfer">Virement simulé</option>
                <option value="card">Carte simulée</option>
              </select>
            </label>
            {paymentError && <p role="alert">{paymentError}</p>}
            <div className="modal-actions">
              <button
                disabled={processing}
                onClick={() => setPaymentQuote(null)}
              >
                Plus tard
              </button>
              <button
                className="primary"
                disabled={processing || !payerName.trim()}
                onClick={async () => {
                  setPaymentError("");
                  setProcessing(true);
                  try {
                    if (
                      await onConfirmPayment(
                        paymentQuote.id,
                        payerName.trim(),
                        paymentMethod,
                      )
                    )
                      setPaymentQuote(null);
                    else
                      setPaymentError(
                        "Validation impossible. Fermez cette fenêtre pour consulter le message d’erreur.",
                      );
                  } catch {
                    setPaymentError(
                      "Erreur de connexion. Réessayez ou consultez le statut du paiement.",
                    );
                  } finally {
                    setProcessing(false);
                  }
                }}
              >
                {processing
                  ? "Validation en cours…"
                  : "Confirmer le paiement simulé"}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

function AdminShareFlow({
  audience,
  folders,
  onCreateFolder,
  onAddFile,
}: {
  audience: "freelance" | "mandataire";
  folders: SharedFolder[];
  onCreateFolder: MvpSharedProps["onCreateFolder"];
  onAddFile: MvpSharedProps["onAddSharedFile"];
}) {
  const [folder, setFolder] = useState<SharedFolder | null>(null);
  const [folderModal, setFolderModal] = useState(false);
  const [fileModal, setFileModal] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const liveFolder = folder
    ? folders.find((f) => f.id === folder.id) || null
    : null;
  return (
    <section className="mvp-workspace">
      <div className="mvp-board-head">
        <div>
          <span>PARTAGE {audience.toUpperCase()}</span>
          <h3>{liveFolder?.name || "Dossiers partagés"}</h3>
          <p>
            Les éléments ajoutés sont visibles immédiatement dans l’espace{" "}
            {audience}.
          </p>
        </div>
        {liveFolder && (
          <button data-gui-copy="copy0147" onClick={() => setFolder(null)}>
            <GuiCopy id="copy0147.0" />
          </button>
        )}
      </div>
      {!liveFolder ? (
        <div className="mvp-card-grid share-folder-grid">
          {folders.map((f) => (
            <button key={f.id} onClick={() => setFolder(f)}>
              <span data-gui-copy="copy0148">
                <GuiCopy id="copy0148.0" />
              </span>
              <h3>{f.name}</h3>
              <em>
                {f.documents.length} document
                {f.documents.length !== 1 ? "s" : ""}
              </em>
            </button>
          ))}
          <button
            className="mvp-add-card"
            onClick={() => {
              setName("");
              setFolderModal(true);
            }}
          >
            <b data-gui-copy="copy0149">
              <GuiCopy id="copy0149.0" />
            </b>
            <span data-gui-copy="copy0150">
              <GuiCopy id="copy0150.0" />
            </span>
          </button>
        </div>
      ) : (
        <div className="document-template-grid mvp-document-grid">
          {liveFolder.documents.map((d) => (
            <article key={d.id}>
              <div className="template-file-icon">
                <b>{d.fileName.split(".").pop()?.toUpperCase()}</b>
                <i data-gui-copy="copy0151">
                  <GuiCopy id="copy0151.0" />
                </i>
              </div>
              <span data-gui-copy="copy0152">
                <GuiCopy id="copy0152.0" />
              </span>
              <h4>{d.name}</h4>
              <p>{d.description}</p>
              <small>{d.fileName}</small>
              <footer>
                <a
                  data-gui-copy="copy0153"
                  href={d.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  <GuiCopy id="copy0153.0" />
                </a>
              </footer>
            </article>
          ))}
          <button
            className="mvp-add-card document-add"
            onClick={() => {
              setName("");
              setDescription("");
              setFile(null);
              setFileModal(true);
            }}
          >
            <b data-gui-copy="copy0154">
              <GuiCopy id="copy0154.0" />
            </b>
            <span data-gui-copy="copy0155">
              <GuiCopy id="copy0155.0" />
            </span>
          </button>
        </div>
      )}
      {folderModal && (
        <div
          className="modal-backdrop"
          onMouseDown={() => setFolderModal(false)}
        >
          <section
            className="modal mvp-small-modal"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <span data-gui-copy="copy0156">
                  <GuiCopy id="copy0156.0" />
                </span>
                <h2 data-gui-copy="copy0157">
                  <GuiCopy id="copy0157.0" />
                </h2>
              </div>
              <button
                data-gui-copy="copy0158"
                onClick={() => setFolderModal(false)}
              >
                <GuiCopy id="copy0158.0" />
              </button>
            </div>
            <label data-gui-copy="copy1246">
              <GuiCopy id="copy1246.0" />
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <div className="modal-actions">
              <button
                data-gui-copy="copy0159"
                onClick={() => setFolderModal(false)}
              >
                <GuiCopy id="copy0159.0" />
              </button>
              <button
                data-gui-copy="copy0160"
                className="primary"
                disabled={!name.trim()}
                onClick={() => {
                  onCreateFolder(audience, name.trim());
                  setFolderModal(false);
                }}
              >
                <GuiCopy id="copy0160.0" />
              </button>
            </div>
          </section>
        </div>
      )}
      {fileModal && liveFolder && (
        <div className="modal-backdrop" onMouseDown={() => setFileModal(false)}>
          <section
            className="modal mvp-small-modal"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <span>{liveFolder.name}</span>
                <h2 data-gui-copy="copy0161">
                  <GuiCopy id="copy0161.0" />
                </h2>
              </div>
              <button
                data-gui-copy="copy0162"
                onClick={() => setFileModal(false)}
              >
                <GuiCopy id="copy0162.0" />
              </button>
            </div>
            <label data-gui-copy="copy1247">
              <GuiCopy id="copy1247.0" />
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label data-gui-copy="copy1248">
              <GuiCopy id="copy1248.0" />
              <input
                type="file"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
              <small>{file?.name || "Aucun fichier sélectionné"}</small>
            </label>
            <label data-gui-copy="copy1249">
              <GuiCopy id="copy1249.0" />
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            <div className="modal-actions">
              <button
                data-gui-copy="copy0163"
                onClick={() => setFileModal(false)}
              >
                <GuiCopy id="copy0163.0" />
              </button>
              <button
                data-gui-copy="copy0164"
                className="primary"
                disabled={!name.trim() || !description.trim() || !file}
                onClick={() => {
                  if (!file) return;
                  onAddFile(audience, liveFolder.id, {
                    id: `file-${Date.now()}`,
                    name: name.trim(),
                    description: description.trim(),
                    fileName: file.name,
                    url: "",
                    sourceFile: file,
                  });
                  setFileModal(false);
                }}
              >
                <GuiCopy id="copy0164.0" />
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

function SharedDocumentsFlow({ folders }: { folders: SharedFolder[] }) {
  const [folder, setFolder] = useState<SharedFolder | null>(null);
  const live = folder ? folders.find((f) => f.id === folder.id) || null : null;
  const readOnly = live?.name.toLowerCase().includes("normes");
  return (
    <section className="mvp-workspace">
      <div className="mvp-board-head">
        <div>
          <span data-gui-copy="copy0165">
            <GuiCopy id="copy0165.0" />
          </span>
          <h3>{live?.name || "Documents"}</h3>
          <p data-gui-copy="copy0166">
            <GuiCopy id="copy0166.0" />
          </p>
        </div>
        {live && (
          <button data-gui-copy="copy0167" onClick={() => setFolder(null)}>
            <GuiCopy id="copy0167.0" />
          </button>
        )}
      </div>
      {!live ? (
        <div className="mvp-card-grid share-folder-grid">
          {folders.map((f) => (
            <button key={f.id} onClick={() => setFolder(f)}>
              <span data-gui-copy="copy0168">
                <GuiCopy id="copy0168.0" />
              </span>
              <h3>{f.name}</h3>
              <em>
                {f.documents.length} document
                {f.documents.length !== 1 ? "s" : ""}
              </em>
            </button>
          ))}
        </div>
      ) : (
        <div className="document-template-grid mvp-document-grid">
          {live.documents.length ? (
            live.documents.map((d) => (
              <article key={d.id}>
                <div className="template-file-icon">
                  <b>{d.fileName.split(".").pop()?.toUpperCase()}</b>
                  <i data-gui-copy="copy0169">
                    <GuiCopy id="copy0169.0" />
                  </i>
                </div>
                <span data-gui-copy="copy0170">
                  {readOnly ? (
                    <GuiCopy id="copy0170.0" />
                  ) : (
                    <GuiCopy id="copy0170.1" />
                  )}
                </span>
                <h4>{d.name}</h4>
                <p>{d.description}</p>
                <small>{d.fileName}</small>
                <footer>
                  {readOnly ? (
                    <DocumentPreview url={d.url} name={d.fileName}>
                      <GuiCopy id="copy0171.0" />
                    </DocumentPreview>
                  ) : (
                    <a
                      data-gui-copy="copy0171"
                      href={d.url}
                      download={d.fileName}
                    >
                      <GuiCopy id="copy0171.1" />
                    </a>
                  )}
                </footer>
              </article>
            ))
          ) : (
            <p data-gui-copy="copy0172" className="mvp-empty">
              <GuiCopy id="copy0172.0" />
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function LegalLinks() {
  const [opened, setOpened] = useState<{
    title: string;
    content: string;
    status: string;
  } | null>(null);
  const open = async (kind: string) => {
    const response = await fetch("/api/v1/legal");
    if (!response.ok) return;
    const data = await response.json();
    const document = data.documents?.find(
      (item: { kind: string }) => item.kind === kind,
    );
    if (document) setOpened(document);
  };
  return (
    <>
      <div className="legal-links">
        <button
          data-gui-copy="copy0173"
          onClick={() => void open("legal_notice")}
        >
          <GuiCopy id="copy0173.0" />
        </button>
        <button data-gui-copy="copy0174" onClick={() => void open("privacy")}>
          <GuiCopy id="copy0174.0" />
        </button>
        <button
          data-gui-copy="copy0175"
          onClick={() => void open("terms_of_use")}
        >
          <GuiCopy id="copy0175.0" />
        </button>
        <button data-gui-copy="copy0176" onClick={() => void open("support")}>
          <GuiCopy id="copy0176.0" />
        </button>
      </div>
      {opened && (
        <div className="modal-backdrop" onMouseDown={() => setOpened(null)}>
          <section
            className="modal mvp-small-modal"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <span data-gui-copy="copy0177">
                  {opened.status === "draft_legal_review" ? (
                    <GuiCopy id="copy0177.0" />
                  ) : (
                    <GuiCopy id="copy0177.1" />
                  )}
                </span>
                <h2>{opened.title}</h2>
              </div>
              <button data-gui-copy="copy0178" onClick={() => setOpened(null)}>
                <GuiCopy id="copy0178.0" />
              </button>
            </div>
            <p>{opened.content}</p>
            <div className="modal-actions">
              <button
                data-gui-copy="copy0179"
                className="primary"
                onClick={() => setOpened(null)}
              >
                <GuiCopy id="copy0179.0" />
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

function ProductionAccessScreen({
  status,
  identity,
  trades,
  pendingInfo,
  error,
  onRefresh,
}: {
  status: "loading" | "anonymous" | "no-access" | "error";
  identity?: { name: string; email: string };
  trades: PlatformTrade[];
  pendingInfo?: { kind: "admin" | "membership"; label: string };
  error?: string;
  onRefresh: (summary?: any) => Promise<void>;
}) {
  const [mode, setMode] = useState<
    "login" | "register" | "admin-register" | "forgot" | "reset"
  >("login");
  const [emailValue, setEmailValue] = useState("");
  const [emailTouched, setEmailTouched] = useState(false);
  const [loginIdentifierTouched, setLoginIdentifierTouched] = useState(false);
  const [password, setPassword] = useState("");
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [loginPasswordTouched, setLoginPasswordTouched] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState("");
  const [registrationSucceeded, setRegistrationSucceeded] = useState(false);
  const [confirmPasswordTouched, setConfirmPasswordTouched] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [invitationCode, setInvitationCode] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [inviteRefreshToken, setInviteRefreshToken] = useState("");
  const [isInviteActivation, setIsInviteActivation] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [firstNameTouched, setFirstNameTouched] = useState(false);
  const [lastNameTouched, setLastNameTouched] = useState(false);
  const [lastName, setLastName] = useState("");
  const [publicTrades, setPublicTrades] = useState<PlatformTrade[]>(trades);
  const [tradeId, setTradeId] = useState("");
  const [requestedRole, setRequestedRole] = useState<
    "freelance" | "mandataire"
  >("freelance");
  const [message, setMessage] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [emailAvailability, setEmailAvailability] =
    useState<EmailAvailability>("idle");
  const [showAdditionalData, setShowAdditionalData] = useState(false);
  const [freelanceCV, setFreelanceCV] = useState<File | null>(null);

  const [freelanceDiplomas, setFreelanceDiplomas] = useState<File[]>([]);
  const [mandataireCV, setMandataireCV] = useState<File | null>(null);

  const [mandataireDocuments, setMandataireDocuments] = useState<File[]>([]);
  const [additionalData, setAdditionalData] = useState({
    companyName: "",
    professionalStatus: "",
    phone: "",
    address: "",
    experience: "",
    skills: "",
    interventionArea: "",
    services: "",
    availability: "",
  });
  const [registrationDrafts, setRegistrationDrafts] = useState<
    Array<{
      id: string;
      trade_id: string;
      requested_role: "freelance" | "mandataire";
      status: string;
      company_name?: string;
      professional_status?: string;
      phone?: string;
      professional_address?: string;
      experience?: string;
      skills?: string;
      services?: string;
      availability?: string;
      intervention_area?: string;
    }>
  >([]);

  const [selectedRegistrationId, setSelectedRegistrationId] = useState<
    string | null
  >(null);
  const [registrationDocuments, setRegistrationDocuments] = useState<
    Array<{
      id: string;
      document_type: string;
      file_name: string;
      mime_type: string;
      size_bytes: number;
      uploaded_at: string;
    }>
  >([]);
  const [draftCV, setDraftCV] = useState<File | null>(null);

  const [draftDocuments, setDraftDocuments] = useState<File[]>([]);
  useEffect(() => {
    if (!selectedRegistrationId || status !== "no-access") {
      setRegistrationDocuments([]);
      return;
    }

    let cancelled = false;

    const loadRegistrationDocuments = async () => {
      try {
        const response = await fetch(
          `/api/v1/registration-documents?registrationRequestId=${encodeURIComponent(
            selectedRegistrationId,
          )}`,
          {
            method: "GET",
            credentials: "same-origin",
          },
        );

        if (!response.ok) {
          if (!cancelled) setRegistrationDocuments([]);
          return;
        }

        const result = await response.json();

        if (!cancelled) {
          setRegistrationDocuments(
            Array.isArray(result.documents) ? result.documents : [],
          );
        }
      } catch {
        if (!cancelled) {
          setRegistrationDocuments([]);
        }
      }
    };

    void loadRegistrationDocuments();

    return () => {
      cancelled = true;
    };
  }, [selectedRegistrationId, status]);

  useEffect(() => {
    if (status !== "no-access") return;

    let cancelled = false;

    const loadRegistrationDrafts = async () => {
      try {
        const response = await fetch("/api/v1/registration-requests", {
          method: "GET",
          credentials: "same-origin",
        });

        if (!response.ok) return;

        const result = await response.json();

        if (!cancelled) {
          setRegistrationDrafts(
            Array.isArray(result.registrations)
              ? result.registrations.filter(
                  (registration: { status: string }) =>
                    registration.status === "draft",
                )
              : [],
          );
        }
      } catch {
        // Le chargement des brouillons ne doit pas bloquer la connexion.
      }
    };

    void loadRegistrationDrafts();

    return () => {
      cancelled = true;
    };
  }, [status]);

  const emailIsValid = EMAIL_PATTERN.test(emailValue.trim());
  useEffect(() => {
    if (
      (mode !== "register" && mode !== "admin-register") ||
      !emailValue.trim()
    ) {
      setEmailAvailability("idle");
      return;
    }
    const email = emailValue.trim();
    if (!EMAIL_PATTERN.test(email)) {
      setEmailAvailability("invalid");
      return;
    }
    setEmailAvailability("checking");
    let active = true;
    const timer = window.setTimeout(() => {
      void checkEmailAvailability(email)
        .then((status) => {
          if (active) setEmailAvailability(status);
        })
        .catch(() => {
          if (active) setEmailAvailability("idle");
        });
    }, 500);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [emailValue, mode]);
  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const accessToken = fragment.get("access_token");
    const authType = fragment.get("type");
    if ((authType === "recovery" || authType === "invite") && accessToken) {
      setResetCode(accessToken);
      setIsInviteActivation(authType === "invite");
      if (authType === "invite")
        setInviteRefreshToken(fragment.get("refresh_token") || "");
      setMode("reset");
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}`,
      );
      return;
    }
    if (fragment.get("error_code") === "otp_expired") {
      setFeedback(
        "Ce lien d’invitation est expiré ou a déjà été utilisé. Demandez un nouvel e-mail d’invitation.",
      );
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}`,
      );
      return;
    }
    if (authType === "signup" && accessToken) {
      const refreshToken = fragment.get("refresh_token");
      const expiresIn = Number(fragment.get("expires_in"));
      void fetch("/api/v1/auth/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accessToken, refreshToken, expiresIn }),
      })
        .then(async (response) => {
          if (!response.ok) {
            const result = await response.json().catch(() => ({}));
            setFeedback(
              result.error || "Impossible de confirmer votre adresse e-mail.",
            );
            return;
          }
          window.history.replaceState(
            null,
            "",
            `${window.location.pathname}${window.location.search}`,
          );
          onRefresh();
        })
        .catch(() =>
          setFeedback("Le service de confirmation est indisponible."),
        );
    }
  }, [onRefresh]);
  useEffect(() => {
    if (status !== "anonymous") return;
    void fetch("/api/v1/public/trades", { cache: "no-store" })
      .then((response) => response.json())
      .then((data) =>
        setPublicTrades(
          (data.trades || []).map((trade: any) => ({
            id: trade.id,
            name: trade.name,
            adminName: "",
            adhesionDocument: {
              id: "",
              name: "",
              description: "",
              fileName: "",
              url: "#",
            },
          })),
        ),
      )
      .catch(() => undefined);
  }, [status, mode]);
  useEffect(() => {
    if (!publicTrades.some((trade) => trade.id === tradeId))
      setTradeId(publicTrades[0]?.id || "");
  }, [tradeId, publicTrades]);
  const submitMembership = async () => {
    if (!tradeId || !file) return false;
    const form = new FormData();
    form.set("tradeId", tradeId);
    form.set("role", requestedRole);
    form.set("message", message);
    form.set("file", file);
    const response = await fetch("/api/v1/membership-requests", {
      method: "POST",
      body: form,
    });
    const result = await response
      .json()
      .catch(() => ({
        error: "Le service d’adhésion a rencontré un problème.",
      }));
    if (!response.ok) {
      setFeedback(result.error || "Demande impossible.");
      return false;
    }
    return true;
  };
  const uploadRegistrationFile = async (
    registrationId: string,
    file: File,
    documentType: string,
  ) => {
    const form = new FormData();

    form.set("registrationRequestId", registrationId);
    form.set("documentType", documentType);
    form.set("file", file);

    const response = await fetch("/api/v1/registration-documents", {
      method: "POST",
      credentials: "same-origin",
      body: form,
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(result.error || "Impossible d'envoyer le document.");
    }

    return result;
  };
  const authSubmit = async () => {
    if (mode === "register") {
      if (!firstName.trim() || !lastName.trim()) {
        setFeedback("Veuillez renseigner votre prénom et votre nom.");
        return;
      }
      if (password.length < 15 || password.length > 128) {
        setFeedback(
          "Le mot de passe doit contenir entre 15 et 128 caractères.",
        );
        return;
      }

      if (password !== confirmPassword) {
        setFeedback("Les deux mots de passe ne correspondent pas.");
        return;
      }
    }
    if ((mode === "register" || mode === "admin-register") && !emailIsValid) {
      setFeedback("Adresse e-mail invalide.");
      return;
    }
    setSending(true);
    setFeedback("");
    const path =
      mode === "login"
        ? "login"
        : mode === "register" || mode === "admin-register"
          ? "register"
          : mode === "forgot"
            ? "forgot-password"
            : "reset-password";
    const payload =
      mode === "login"
        ? { email: emailValue, password }
        : mode === "register"
          ? {
              email: emailValue,
              password,
              name: `${firstName.trim()} ${lastName.trim()}`.trim(),
            }
          : mode === "admin-register"
            ? { email: emailValue, password, name: displayName, invitationCode }
            : mode === "forgot"
              ? { email: emailValue }
              : { code: resetCode, password: newPassword };
    let requestBody: BodyInit = JSON.stringify(payload);
    let requestHeaders: HeadersInit = { "content-type": "application/json" };
    const response = await fetch(`/api/v1/auth/${path}`, {
      method: "POST",
      headers: requestHeaders,
      body: requestBody,
    });
    const raw = await response.text();
    let result: {
      error?: string;
      resetCode?: string;
      message?: string;
      session?: any;
    } = {};
    try {
      result = raw ? JSON.parse(raw) : {};
    } catch {
      result = {
        error:
          "Le service de connexion a rencontré un problème. Réessayez dans un instant.",
      };
    }
    if (!response.ok) {
      setSending(false);
      setFeedback(result.error || "Action impossible.");
      return;
    }
    if (mode === "forgot") {
      setSending(false);
      setFeedback(
        result.message ||
          "Si ce compte existe, un e-mail de réinitialisation a été envoyé.",
      );
      setMode("reset");
      return;
    }
    if (mode === "reset") {
      if (isInviteActivation && inviteRefreshToken) {
        const sessionResponse = await fetch("/api/v1/auth/session", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            accessToken: resetCode,
            refreshToken: inviteRefreshToken,
            expiresIn: 3600,
          }),
        });
        if (!sessionResponse.ok) {
          const sessionResult = await sessionResponse.json().catch(() => ({}));
          setSending(false);
          setFeedback(
            sessionResult.error ||
              "Mot de passe défini, mais la connexion n’a pas pu être activée. Réessayez de vous connecter.",
          );
          return;
        }
        setSending(false);
        setIsInviteActivation(false);
        setInviteRefreshToken("");
        setNewPassword("");
        onRefresh();
        return;
      }
      setSending(false);
      setFeedback("Mot de passe modifié. Vous pouvez vous connecter.");
      setPassword("");
      setNewPassword("");
      setMode("login");
      return;
    }
    if (mode === "register") {
      setSending(false);
      setRegistrationSucceeded(true);
      setFeedback(
        "Votre compte a été créé. Vérifiez votre adresse e-mail pour l'activer. Vous pourrez ensuite compléter votre inscription professionnelle.",
      );
      setPassword("");
      setConfirmPassword("");
      setFile(null);

      await onRefresh();
      return;
    }
    await onRefresh(result.session);
    setSending(false);
  };
  const saveRegistrationDraft = async () => {
    if (!tradeId || !["freelance", "mandataire"].includes(requestedRole)) {
      setFeedback("Veuillez sélectionner un métier et un type de compte.");
      return;
    }

    setSending(true);
    setFeedback("");

    try {
      const response = await fetch("/api/v1/registration-requests", {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        credentials: "same-origin",
        body: JSON.stringify({
          ...(selectedRegistrationId
            ? { registrationId: selectedRegistrationId }
            : {}),
          tradeId,
          role: requestedRole,

          companyName: additionalData.companyName,
          professionalStatus: additionalData.professionalStatus,
          phone: additionalData.phone,
          address: additionalData.address,
          experience: additionalData.experience,
          skills: additionalData.skills,
          services: additionalData.services,
          availability:
            requestedRole === "freelance" ? additionalData.availability : "",
          interventionArea:
            requestedRole === "mandataire"
              ? additionalData.interventionArea
              : "",
        }),
      });

      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          result.error || "Impossible d'enregistrer le brouillon.",
        );
      }

      if (result.id) {
        setSelectedRegistrationId(result.id);
      }

      setFeedback(
        result.existing
          ? "Votre brouillon a été mis à jour avec succès."
          : "Votre brouillon a été créé avec succès.",
      );
    } catch (error) {
      setFeedback(
        error instanceof Error
          ? error.message
          : "Erreur lors de l'enregistrement.",
      );
    } finally {
      setSending(false);
    }
  };
  const uploadDraftDocuments = async () => {
    if (!selectedRegistrationId) {
      setFeedback("Aucun brouillon sélectionné.");
      return;
    }

    if (!draftCV && draftDocuments.length === 0) {
      setFeedback("Sélectionnez au moins un document.");
      return;
    }

    setSending(true);
    setFeedback("");

    try {
      if (draftCV) {
        await uploadRegistrationFile(selectedRegistrationId, draftCV, "cv");
      }

      for (const document of draftDocuments) {
        await uploadRegistrationFile(
          selectedRegistrationId,
          document,
          requestedRole === "freelance" ? "diploma" : "professional_proof",
        );
      }

      const refreshResponse = await fetch(
        `/api/v1/registration-documents?registrationRequestId=${encodeURIComponent(
          selectedRegistrationId,
        )}`,
        {
          method: "GET",
          credentials: "same-origin",
        },
      );

      if (!refreshResponse.ok) {
        throw new Error(
          "Documents envoyés, mais impossible d'actualiser la liste.",
        );
      }

      const refreshed = await refreshResponse.json();

      setRegistrationDocuments(
        Array.isArray(refreshed.documents) ? refreshed.documents : [],
      );

      setDraftCV(null);
      setDraftDocuments([]);

      setFeedback("Documents enregistrés avec succès.");
    } catch (error) {
      setFeedback(
        error instanceof Error
          ? error.message
          : "Erreur lors du téléversement.",
      );
    } finally {
      setSending(false);
    }
  };
  const submit = async () => {
    setSending(true);
    setFeedback("");
    if (await submitMembership()) {
      setFeedback("Votre demande a été transmise à l’Admin Métier.");
      setFile(null);
      onRefresh();
    }
    setSending(false);
  };
  if (status === "loading")
    return (
      <main className="login-screen">
        <section className="login-card">
          <EurekaLogo />
          <span data-gui-copy="copy0180">
            <GuiCopy id="copy0180.0" />
          </span>
          <h1 data-gui-copy="copy0181">
            <GuiCopy id="copy0181.0" />
          </h1>
          <p data-gui-copy="copy0182">
            <GuiCopy id="copy0182.0" />
          </p>
        </section>
      </main>
    );
    if (status === "anonymous" && registrationSucceeded) {
  return (
    <main className="login-screen">
      <section className="login-card">
        <EurekaLogo />

        <h1>Compte créé avec succès</h1>

        <p>
          Votre compte Eur-ka Group a été créé.
        </p>

        <p>
          Vérifiez votre adresse e-mail pour l'activer.
          Vous pourrez ensuite vous connecter et compléter
          votre inscription professionnelle.
        </p>

        <button
          type="button"
          className="primary login-submit"
          onClick={() => {
            setRegistrationSucceeded(false);
            setMode("login");
            setFeedback("");
          }}
        >
          Retour à la connexion
        </button>
      </section>
    </main>
  );
}
  if (status === "anonymous")
    return (
      <main className="login-screen">
        <section className="login-card">
          <EurekaLogo />
          <span data-gui-copy="copy0183">
            <GuiCopy id="copy0183.0" />
          </span>
          <h1 data-gui-copy="copy0184">
            {mode === "login" ? (
              <GuiCopy id="copy0184.0" />
            ) : mode === "register" ? (
              <GuiCopy id="copy0184.1" />
            ) : mode === "admin-register" ? (
              <GuiCopy id="copy0184.2" />
            ) : mode === "forgot" ? (
              <GuiCopy id="copy0184.3" />
            ) : isInviteActivation ? (
              <GuiCopy id="copy0184.4" />
            ) : (
              <GuiCopy id="copy0184.5" />
            )}
          </h1>
          {mode === "register" && (
            <>
              <label>
                Prénom
                <input
                  type="text"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  onBlur={() => setFirstNameTouched(true)}
                  autoComplete="given-name"
                  required
                  aria-invalid={firstNameTouched && !firstName.trim()}
                  aria-describedby={
                    firstNameTouched && !firstName.trim()
                      ? "first-name-error"
                      : undefined
                  }
                />
                {firstNameTouched && !firstName.trim() && (
                  <small
                    id="first-name-error"
                    role="alert"
                    style={{ color: "#e57373" }}
                  >
                    Ce champ est obligatoire.
                  </small>
                )}
              </label>

              <label>
                Nom
                <input
                  type="text"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  onBlur={() => setLastNameTouched(true)}
                  autoComplete="family-name"
                  required
                  aria-invalid={lastNameTouched && !lastName.trim()}
                  aria-describedby={
                    lastNameTouched && !lastName.trim()
                      ? "last-name-error"
                      : undefined
                  }
                />
                {lastNameTouched && !lastName.trim() && (
                  <small
                    id="last-name-error"
                    role="alert"
                    style={{ color: "#e57373" }}
                  >
                    Ce champ est obligatoire.
                  </small>
                )}
              </label>
            </>
          )}
          {mode === "admin-register" && (
            <label data-gui-copy="copy1250">
              <GuiCopy id="copy1250.0" />
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                autoComplete="name"
              />
            </label>
          )}
          {mode !== "reset" && (
            <label>
              {mode === "login" || mode === "forgot"
                ? "Identifiant Eurêka ou adresse e-mail"
                : "Adresse e-mail personnelle"}
              <input
                type={
                  mode === "register" || mode === "admin-register"
                    ? "email"
                    : "text"
                }
                value={emailValue}
                onChange={(e) => setEmailValue(e.target.value)}
                autoComplete="email"
                onBlur={() => {
                  if (mode === "register") {
                    setEmailTouched(true);
                  }

                  if (mode === "login") {
                    setLoginIdentifierTouched(true);
                  }
                }}
              />
              {mode === "login" &&
                loginIdentifierTouched &&
                !emailValue.trim() && (
                  <small role="alert" style={{ color: "#e57373" }}>
                    Ce champ est obligatoire.
                  </small>
                )}
              {mode === "register" && emailTouched && !emailValue.trim() && (
                <small role="alert" style={{ color: "#e57373" }}>
                  Ce champ est obligatoire.
                </small>
              )}
              {mode === "register" && emailValue.trim() && !emailIsValid && (
                <small role="alert" style={{ color: "#e57373" }}>
                  Cette adresse e-mail ne semble pas correcte. Exemple :
                  prenom.nom@exemple.fr
                </small>
              )}
            </label>
          )}
          {(mode === "login" ||
            mode === "register" ||
            mode === "admin-register") && (
            <label data-gui-copy="copy1251">
              <GuiCopy id="copy1251.0" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                onBlur={() => {
                  if (mode === "register") {
                    setPasswordTouched(true);
                  }

                  if (mode === "login") {
                    setLoginPasswordTouched(true);
                  }
                                }}
              />

              {mode === "login" &&
                loginPasswordTouched &&
                !password && (
                  <small role="alert" style={{ color: "#e57373" }}>
                    Ce champ est obligatoire.
                  </small>
                )}
              {mode === "register" && passwordTouched && !password && (
                <small role="alert" style={{ color: "#e57373" }}>
                  Ce champ est obligatoire.
                </small>
              )}
              {mode === "register" && (
                <small data-gui-copy="copy0185">
                  <GuiCopy id="copy0185.0" />
                </small>
              )}
              {mode === "register" &&
                password.length > 0 &&
                password.length < 15 && (
                  <small role="alert" style={{ color: "#e57373" }}>
                    Votre mot de passe est trop court. Il doit contenir au moins
                    15 caractères.
                  </small>
                )}
            </label>
          )}
          {mode === "register" && (
            <label>
              Confirmer le mot de passe
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                onBlur={() => setConfirmPasswordTouched(true)}
              />
              {confirmPasswordTouched && !confirmPassword && (
                <small role="alert" style={{ color: "#e57373" }}>
                  Ce champ est obligatoire.
                </small>
              )}
              {confirmPassword.length > 0 && password !== confirmPassword && (
                <small role="alert" style={{ color: "#e57373" }}>
                  Les deux mots de passe ne correspondent pas.
                </small>
              )}
            </label>
          )}
          {false && (
            <label>
              Type de compte
              <select
                value={requestedRole}
                onChange={(e) =>
                  setRequestedRole(e.target.value as "freelance" | "mandataire")
                }
              >
                <option value="freelance">Freelance</option>
                <option value="mandataire">Mandataire</option>
              </select>
            </label>
          )}

          {false && (
            <label>
              Métier
              <select
                value={tradeId}
                onChange={(e) => setTradeId(e.target.value)}
              >
                {publicTrades.map((trade) => (
                  <option key={trade.id} value={trade.id}>
                    {trade.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {false && mode === "register" && (
            <div className="additional-data-section">
              <button
                type="button"
                className="login-membership"
                onClick={() => setShowAdditionalData(!showAdditionalData)}
                aria-expanded={showAdditionalData}
              >
                {showAdditionalData
                  ? "Masquer les données complémentaires"
                  : "Données complémentaires"}
              </button>

              {mode === "register" && showAdditionalData && (
                <div className="additional-data-form">
                  <h3>
                    {requestedRole === "freelance"
                      ? "Informations complémentaires Freelance"
                      : "Informations complémentaires Mandataire"}
                  </h3>

                  <p>
                    <label>
                      Téléphone professionnel
                      <input
                        type="tel"
                        value={additionalData.phone}
                        onChange={(e) =>
                          setAdditionalData({
                            ...additionalData,
                            phone: e.target.value,
                          })
                        }
                      />
                    </label>

                    <label>
                      Entreprise ou nom commercial
                      <input
                        type="text"
                        value={additionalData.companyName}
                        onChange={(e) =>
                          setAdditionalData({
                            ...additionalData,
                            companyName: e.target.value,
                          })
                        }
                      />
                    </label>

                    <label>
                      Statut professionnel
                      <input
                        type="text"
                        value={additionalData.professionalStatus}
                        onChange={(e) =>
                          setAdditionalData({
                            ...additionalData,
                            professionalStatus: e.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      Adresse professionnelle
                      <input
                        type="text"
                        value={additionalData.address}
                        onChange={(e) =>
                          setAdditionalData({
                            ...additionalData,
                            address: e.target.value,
                          })
                        }
                      />
                    </label>
                    {requestedRole === "freelance" && (
                      <>
                        <label>
                          Compétences professionnelles
                          <textarea
                            value={additionalData.skills}
                            onChange={(e) =>
                              setAdditionalData({
                                ...additionalData,
                                skills: e.target.value,
                              })
                            }
                          />
                        </label>

                        <label>
                          Prestations proposées
                          <textarea
                            value={additionalData.services}
                            onChange={(e) =>
                              setAdditionalData({
                                ...additionalData,
                                services: e.target.value,
                              })
                            }
                          />
                        </label>

                        <label>
                          Disponibilités
                          <input
                            type="text"
                            value={additionalData.availability}
                            onChange={(e) =>
                              setAdditionalData({
                                ...additionalData,
                                availability: e.target.value,
                              })
                            }
                          />
                        </label>
                      </>
                    )}

                    {requestedRole === "mandataire" && (
                      <>
                        <label>
                          Activité professionnelle
                          <textarea
                            value={additionalData.services}
                            onChange={(e) =>
                              setAdditionalData({
                                ...additionalData,
                                services: e.target.value,
                              })
                            }
                          />
                        </label>

                        <label>
                          Compétences commerciales
                          <textarea
                            value={additionalData.skills}
                            onChange={(e) =>
                              setAdditionalData({
                                ...additionalData,
                                skills: e.target.value,
                              })
                            }
                          />
                        </label>

                        <label>
                          Zone géographique d'intervention
                          <input
                            type="text"
                            value={additionalData.interventionArea}
                            onChange={(e) =>
                              setAdditionalData({
                                ...additionalData,
                                interventionArea: e.target.value,
                              })
                            }
                          />
                        </label>
                      </>
                    )}
                    <label>
                      Expérience professionnelle
                      <textarea
                        value={additionalData.experience}
                        onChange={(e) =>
                          setAdditionalData({
                            ...additionalData,
                            experience: e.target.value,
                          })
                        }
                        placeholder="Présentez votre expérience professionnelle."
                      />
                    </label>

                    {requestedRole === "freelance" && (
                      <>
                        <label>
                          Compétences professionnelles
                          <textarea
                            value={additionalData.skills}
                            onChange={(e) =>
                              setAdditionalData({
                                ...additionalData,
                                skills: e.target.value,
                              })
                            }
                            placeholder="Ex. : SQL, PostgreSQL, administration de bases de données..."
                          />
                        </label>

                        <label>
                          Prestations proposées
                          <textarea
                            value={additionalData.services}
                            onChange={(e) =>
                              setAdditionalData({
                                ...additionalData,
                                services: e.target.value,
                              })
                            }
                            placeholder="Décrivez les prestations que vous proposez."
                          />
                        </label>

                        <label>
                          Disponibilités
                          <input
                            type="text"
                            value={additionalData.availability}
                            onChange={(e) =>
                              setAdditionalData({
                                ...additionalData,
                                availability: e.target.value,
                              })
                            }
                            placeholder="Ex. : Immédiate, temps partiel, selon les missions..."
                          />
                        </label>

                        <label>
                          CV professionnel (obligatoire)
                          <input
                            type="file"
                            accept=".pdf,.doc,.docx"
                            onChange={(e) =>
                              setFreelanceCV(e.target.files?.[0] || null)
                            }
                          />
                          <small>
                            {freelanceCV?.name || "Aucun CV sélectionné"}
                          </small>
                        </label>

                        <label>
                          Diplômes ou certifications (obligatoires)
                          <input
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png"
                            multiple
                            onChange={(e) =>
                              setFreelanceDiplomas(
                                Array.from(e.target.files || []),
                              )
                            }
                          />
                          <small>
                            {freelanceDiplomas.length > 0
                              ? `${freelanceDiplomas.length} document(s) sélectionné(s)`
                              : "Aucun diplôme sélectionné"}
                          </small>
                        </label>
                      </>
                    )}
                    {requestedRole === "mandataire" && (
                      <>
                        <label>
                          Activité professionnelle
                          <textarea
                            value={additionalData.services}
                            onChange={(e) =>
                              setAdditionalData({
                                ...additionalData,
                                services: e.target.value,
                              })
                            }
                            placeholder="Décrivez votre activité professionnelle."
                          />
                        </label>

                        <label>
                          Compétences commerciales
                          <textarea
                            value={additionalData.skills}
                            onChange={(e) =>
                              setAdditionalData({
                                ...additionalData,
                                skills: e.target.value,
                              })
                            }
                            placeholder="Prospection, négociation, gestion de clientèle..."
                          />
                        </label>

                        <label>
                          Zone géographique d'intervention
                          <input
                            type="text"
                            value={additionalData.interventionArea}
                            onChange={(e) =>
                              setAdditionalData({
                                ...additionalData,
                                interventionArea: e.target.value,
                              })
                            }
                            placeholder="Ex. : Paris, Île-de-France, France entière..."
                          />
                        </label>

                        <label>
                          CV professionnel (facultatif)
                          <input
                            type="file"
                            accept=".pdf,.doc,.docx"
                            onChange={(e) =>
                              setMandataireCV(e.target.files?.[0] || null)
                            }
                          />
                          <small>
                            {mandataireCV?.name || "Aucun CV sélectionné"}
                          </small>
                        </label>

                        <label>
                          Justificatifs professionnels (facultatifs)
                          <input
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png"
                            multiple
                            onChange={(e) =>
                              setMandataireDocuments(
                                Array.from(e.target.files || []),
                              )
                            }
                          />
                          <small>
                            {mandataireDocuments.length > 0
                              ? `${mandataireDocuments.length} document(s) sélectionné(s)`
                              : "Aucun justificatif sélectionné"}
                          </small>
                        </label>
                      </>
                    )}
                  </p>
                </div>
              )}
            </div>
          )}

          {mode === "admin-register" && (
            <label data-gui-copy="copy1256">
              <GuiCopy id="copy1256.0" />
              <input
                type="password"
                value={invitationCode}
                onChange={(e) => setInvitationCode(e.target.value)}
                autoComplete="off"
              />
              <small data-gui-copy="copy0186">
                <GuiCopy id="copy0186.0" />
              </small>
            </label>
          )}
          {mode === "reset" && (
            <label data-gui-copy="copy1257">
              <GuiCopy id="copy1257.0" />
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
              />
              <small>
                {isInviteActivation
                  ? "Choisissez un mot de passe pour votre compte. "
                  : ""}
                10 caractères minimum, dont un chiffre.
              </small>
            </label>
          )}
          {feedback && <p className="auth-feedback">{feedback}</p>}
          {sending && (
            <p
              data-gui-copy="copy0187"
              className="auth-feedback"
              role="status"
              aria-live="polite"
            >
              {mode === "login" ? (
                <GuiCopy id="copy0187.0" />
              ) : mode === "register" ? (
                <GuiCopy id="copy0187.1" />
              ) : (
                <GuiCopy id="copy0187.2" />
              )}
            </p>
          )}
          {mode === "register" &&
            (!firstName.trim() ||
              !lastName.trim() ||
              !emailIsValid ||
              password.length < 15 ||
              password.length > 128 ||
              !confirmPassword ||
              password !== confirmPassword) && (
              <p className="auth-feedback" role="status" aria-live="polite">
                Veuillez compléter correctement tous les champs pour créer votre
                compte.
              </p>
            )}
          <button
            data-gui-copy="copy0188"
            className="primary login-submit"
            disabled={
              sending ||
              (mode !== "reset" && !emailValue) ||
              (mode === "login" && !password) ||
              (mode === "register" &&
                (!firstName.trim() ||
                  !lastName.trim() ||
                  !emailIsValid ||
                  password.length < 15 ||
                  password.length > 128 ||
                  !confirmPassword ||
                  password !== confirmPassword)) ||
              (mode === "admin-register" &&
                (!displayName || !password || !invitationCode)) ||
              (mode === "reset" &&
                (!resetCode ||
                  newPassword.length < 10 ||
                  !/\d/.test(newPassword)))
            }
            onClick={authSubmit}
          >
            {sending ? (
              mode === "login" ? (
                <GuiCopy id="copy0188.0" />
              ) : (
                <GuiCopy id="copy0188.1" />
              )
            ) : mode === "login" ? (
              <GuiCopy id="copy0188.2" />
            ) : mode === "register" ? (
              <GuiCopy id="copy0188.3" />
            ) : mode === "admin-register" ? (
              <GuiCopy id="copy0188.4" />
            ) : mode === "forgot" ? (
              <GuiCopy id="copy0188.5" />
            ) : isInviteActivation ? (
              <GuiCopy id="copy0188.6" />
            ) : (
              <GuiCopy id="copy0188.7" />
            )}
          </button>
          <div className="auth-links">
            {mode !== "login" && (
              <button
                data-gui-copy="copy0189"
                onClick={() => {
                  setMode("login");
                  setFeedback("");
                }}
              >
                <GuiCopy id="copy0189.0" />
              </button>
            )}
            {mode === "login" && (
              <>
                <button
                  data-gui-copy="copy0190"
                  onClick={() => {
                    setMode("register");
                    setFeedback("");
                  }}
                >
                  <GuiCopy id="copy0190.0" />
                </button>
                <button
                  data-gui-copy="copy0191"
                  onClick={() => {
                    setMode("admin-register");
                    setFeedback("");
                  }}
                >
                  <GuiCopy id="copy0191.0" />
                </button>
                <button
                  data-gui-copy="copy0192"
                  onClick={() => {
                    setMode("forgot");
                    setFeedback("");
                  }}
                >
                  <GuiCopy id="copy0192.0" />
                </button>
              </>
            )}
          </div>
          <LegalLinks />
        </section>
      </main>
    );
  if (status === "error")
    return (
      <main className="login-screen">
        <section className="login-card">
          <EurekaLogo />
          <span data-gui-copy="copy0193">
            <GuiCopy id="copy0193.0" />
          </span>
          <h1 data-gui-copy="copy0194">
            <GuiCopy id="copy0194.0" />
          </h1>
          <p>{error || "Impossible de charger la plateforme."}</p>
          <button
            data-gui-copy="copy0195"
            className="primary login-submit"
            onClick={onRefresh}
          >
            <GuiCopy id="copy0195.0" />
          </button>
        </section>
      </main>
    );
  if (pendingInfo)
    return (
      <main className="login-screen">
        <section className="login-card">
          <EurekaLogo />
          <span data-gui-copy="copy0196">
            <GuiCopy id="copy0196.0" />
          </span>
          <h1>Bonjour {identity?.name}</h1>
          <p data-gui-copy="copy0197">
            {pendingInfo.kind === "admin" ? (
              <GuiCopy id="copy0197.0" />
            ) : (
              <GuiCopy id="copy0197.1" />
            )}
          </p>
          <small>{pendingInfo.label}</small>
          <button
            data-gui-copy="copy0198"
            className="login-membership"
            onClick={async () => {
              await fetch("/api/v1/auth/logout", { method: "POST" });
              location.reload();
            }}
          >
            <GuiCopy id="copy0198.0" />
          </button>
        </section>
      </main>
    );
  return (
    <main className="login-screen">
      <section className="login-card">
        <EurekaLogo />
        <span data-gui-copy="copy0199">
          <GuiCopy id="copy0199.0" />
        </span>
        <h1>Bonjour {identity?.name}</h1>
        {registrationDrafts.length > 0 && (
          <div className="registration-drafts">
            <h3>Mes inscriptions en cours</h3>

            {registrationDrafts.map((draft) => (
              <div key={draft.id} className="registration-draft">
                <p>
                  <strong>Type de compte :</strong>{" "}
                  {draft.requested_role === "freelance"
                    ? "Freelance"
                    : "Mandataire"}
                </p>

                <p>
                  <strong>Métier :</strong>{" "}
                  {trades.find((trade) => trade.id === draft.trade_id)?.name ||
                    draft.trade_id}
                </p>
                <div className="additional-data-form">
                  <label>
                    Téléphone professionnel
                    <input
                      type="tel"
                      value={additionalData.phone}
                      onChange={(e) =>
                        setAdditionalData({
                          ...additionalData,
                          phone: e.target.value,
                        })
                      }
                    />
                  </label>

                  <label>
                    Entreprise ou nom commercial
                    <input
                      type="text"
                      value={additionalData.companyName}
                      onChange={(e) =>
                        setAdditionalData({
                          ...additionalData,
                          companyName: e.target.value,
                        })
                      }
                    />
                  </label>

                  <label>
                    Statut professionnel
                    <input
                      type="text"
                      value={additionalData.professionalStatus}
                      onChange={(e) =>
                        setAdditionalData({
                          ...additionalData,
                          professionalStatus: e.target.value,
                        })
                      }
                    />
                  </label>
                  <label>
                    Adresse professionnelle
                    <input
                      type="text"
                      value={additionalData.address}
                      onChange={(e) =>
                        setAdditionalData({
                          ...additionalData,
                          address: e.target.value,
                        })
                      }
                    />
                  </label>

                  <label>
                    Expérience professionnelle
                    <textarea
                      value={additionalData.experience}
                      onChange={(e) =>
                        setAdditionalData({
                          ...additionalData,
                          experience: e.target.value,
                        })
                      }
                      placeholder="Présentez votre expérience professionnelle."
                    />
                  </label>
                </div>
                <p>
                  <strong>Statut :</strong> Brouillon
                </p>
                <button
                  type="button"
                  className="login-membership"
                  onClick={() => {
                    setTradeId(draft.trade_id);
                    setRequestedRole(draft.requested_role);
                    setSelectedRegistrationId(draft.id);

                    setAdditionalData({
                      companyName: draft.company_name || "",
                      professionalStatus: draft.professional_status || "",
                      phone: draft.phone || "",
                      address: draft.professional_address || "",
                      experience: draft.experience || "",
                      skills: draft.skills || "",
                      services: draft.services || "",
                      availability: draft.availability || "",
                      interventionArea: draft.intervention_area || "",
                    });

                    setShowAdditionalData(true);
                    setFeedback(
                      "Brouillon chargé. Vous pouvez compléter votre inscription.",
                    );
                  }}
                >
                  Reprendre mon inscription
                </button>
              </div>
            ))}
          </div>
        )}
        {!selectedRegistrationId && (
          <button
            type="button"
            className="primary login-submit"
            disabled={sending || !tradeId}
            onClick={saveRegistrationDraft}
          >
            {sending
              ? "Création du brouillon..."
              : "Commencer mon inscription professionnelle"}
          </button>
        )}
        {selectedRegistrationId && (
          <div className="additional-data-section">
            <h3>Reprendre mon inscription</h3>

            <p>
              Dossier sélectionné. Vous pouvez maintenant compléter vos
              informations professionnelles.
            </p>

            <p>
              <strong>Type de compte :</strong>{" "}
              {requestedRole === "freelance" ? "Freelance" : "Mandataire"}
            </p>

            <p>
              <strong>Métier :</strong>{" "}
              {trades.find((trade) => trade.id === tradeId)?.name || tradeId}
            </p>
            <div className="registration-documents">
              <h3>Documents déjà déposés</h3>

              {registrationDocuments.length === 0 ? (
                <p>Aucun document enregistré pour ce dossier.</p>
              ) : (
                <ul>
                  {registrationDocuments.map((document) => (
                    <li key={document.id}>
                      <strong>{document.file_name}</strong> (
                      {document.document_type}) -{" "}
                      {(document.size_bytes / 1024 / 1024).toFixed(2)} Mo
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="additional-data-form">
              <h3>Ajouter des documents</h3>

              <label>
                CV professionnel
                <input
                  type="file"
                  accept=".pdf,.doc,.docx"
                  onChange={(e) => setDraftCV(e.target.files?.[0] || null)}
                />
                <small>{draftCV?.name || "Aucun CV sélectionné"}</small>
              </label>

              <label>
                {requestedRole === "freelance"
                  ? "Diplômes ou certifications"
                  : "Justificatifs professionnels"}

                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png"
                  multiple
                  onChange={(e) =>
                    setDraftDocuments(Array.from(e.target.files || []))
                  }
                />

                <small>
                  {draftDocuments.length > 0
                    ? `${draftDocuments.length} document(s) sélectionné(s)`
                    : "Aucun document sélectionné"}
                </small>
              </label>
            </div>

            <button
              type="button"
              className="primary login-submit"
              disabled={
                sending ||
                !selectedRegistrationId ||
                (!draftCV && draftDocuments.length === 0)
              }
              onClick={uploadDraftDocuments}
            >
              {sending ? "Envoi en cours..." : "Envoyer les documents"}
            </button>

            <button
              type="button"
              className="primary login-submit"
              disabled={sending}
              onClick={saveRegistrationDraft}
            >
              {sending
                ? "Enregistrement en cours..."
                : "Enregistrer mon brouillon"}
            </button>
          </div>
        )}
        <p data-gui-copy="copy0200">
          <GuiCopy id="copy0200.0" />
        </p>
        <label data-gui-copy="copy1258">
          <GuiCopy id="copy1258.0" />
          <select value={tradeId} onChange={(e) => setTradeId(e.target.value)}>
            {trades.map((trade) => (
              <option key={trade.id} value={trade.id}>
                {trade.name}
              </option>
            ))}
          </select>
        </label>
        <label data-gui-copy="copy1259">
          <GuiCopy id="copy1259.0" />
          <select
            value={requestedRole}
            onChange={(e) =>
              setRequestedRole(e.target.value as "freelance" | "mandataire")
            }
          >
            <option value="freelance">Freelance</option>
            <option value="mandataire">Mandataire</option>
          </select>
        </label>
        <label data-gui-copy="copy1260">
          <GuiCopy id="copy1260.0" />
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Présentez brièvement votre demande."
          />
        </label>
        <label data-gui-copy="copy1261">
          <GuiCopy id="copy1261.0" />
          <input
            type="file"
            accept=".doc,.docx,.xls,.xlsx,.pdf"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
          />
          <small>{file?.name || "Aucun fichier sélectionné"}</small>
        </label>
        {feedback && <p>{feedback}</p>}
        <button
          data-gui-copy="copy0201"
          className="primary login-submit"
          disabled={sending || !tradeId || !file}
          onClick={submit}
        >
          {sending ? <GuiCopy id="copy0201.0" /> : <GuiCopy id="copy0201.1" />}
        </button>
        <button
          data-gui-copy="copy0202"
          className="login-membership"
          onClick={async () => {
            await fetch("/api/v1/auth/logout", { method: "POST" });
            location.reload();
          }}
        >
          <GuiCopy id="copy0202.0" />
        </button>
      </section>
    </main>
  );
}

function GlobalProjectsBoard({
  shared,
  requestedProjectId,
  onConsumeRequestedProject,
}: {
  shared: MvpSharedProps;
  requestedProjectId?: string | null;
  onConsumeRequestedProject?: () => void;
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [projectNumber, setProjectNumber] = useState("");
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [participantIds, setParticipantIds] = useState<string[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    null,
  );
  const [projectTab, setProjectTab] = useState("Vue d’ensemble");
  const [saving, setSaving] = useState(false);
  const [creatingExample, setCreatingExample] = useState(false);
  const isGlobalAdmin = shared.currentUser.role === "Admin Eurêka";
  const selectableUsers = [
    ...new Map(
      shared.users
        .filter(
          (user) =>
            user.status !== "suspended" &&
            user.role !== "En attente" &&
            user.id !== shared.currentUser.id,
        )
        .map((user) => [user.id, user]),
    ).values(),
  ].sort((a, b) => a.name.localeCompare(b.name, "fr"));
  const selectedProject =
    shared.globalProjects.find((project) => project.id === selectedProjectId) ||
    null;
  const detailProject =
    shared.globalProjects.find(
      (project) => project.id === requestedProjectId,
    ) || selectedProject;
  useEffect(() => {
    if (requestedProjectId) {
      setSelectedProjectId(requestedProjectId);
      setProjectTab("Vue d’ensemble");
      onConsumeRequestedProject?.();
    }
  }, [requestedProjectId, onConsumeRequestedProject]);
  const createProject = async () => {
    setSaving(true);
    try {
      if (
        await shared.onCreateGlobalProject(
          projectNumber.trim(),
          title.trim(),
          summary.trim(),
          participantIds,
        )
      ) {
        setCreateOpen(false);
        setProjectNumber("");
        setTitle("");
        setSummary("");
        setParticipantIds([]);
      }
    } finally {
      setSaving(false);
    }
  };
  const tabs = [
    "Vue d’ensemble",
    "Cahier des charges",
    "Tâches",
    "Documents",
    "Boîte à outils",
    "Suivi",
  ];
  if (detailProject?.isExample) tabs.push("Apparence du site");
  const openExample = async () => {
    setCreatingExample(true);
    try {
      const projectId = await shared.onCreateGlobalExample();
      if (projectId) {
        setSelectedProjectId(projectId);
        setProjectTab("Vue d’ensemble");
      }
    } finally {
      setCreatingExample(false);
    }
  };
  return (
    <section className="mvp-workspace global-projects-board">
      <div className="mvp-board-head">
        <div>
          <span data-gui-copy="copy0203">
            <GuiCopy id="copy0203.0" />
          </span>
          <h3 data-gui-copy="copy0204">
            <GuiCopy id="copy0204.0" />
          </h3>
          <p data-gui-copy="copy0205">
            <GuiCopy id="copy0205.0" />
          </p>
        </div>
        {isGlobalAdmin && (
          <button
            data-gui-copy="copy0206"
            type="button"
            onClick={() => setCreateOpen(true)}
          >
            <GuiCopy id="copy0206.0" />
          </button>
        )}
      </div>
      {!shared.globalProjects.length ? (
        <p data-gui-copy="copy0207" className="mvp-empty">
          {isGlobalAdmin ? (
            <GuiCopy id="copy0207.0" />
          ) : (
            <GuiCopy id="copy0207.1" />
          )}
        </p>
      ) : (
        <div className="global-project-list">
          {shared.globalProjects.map((project) => (
            <button
              type="button"
              className={`global-project-card${project.isExample ? " example" : ""}`}
              key={project.id}
              onClick={() => {
                setSelectedProjectId(project.id);
                setProjectTab("Vue d’ensemble");
              }}
            >
              <span
                data-gui-copy="copy0208"
                className={`global-project-status ${project.status}`}
              >
                {project.isExample ? (
                  <GuiCopy id="copy0208.0" />
                ) : project.status === "active" ? (
                  <GuiCopy id="copy0208.1" />
                ) : project.status === "archived" ? (
                  <GuiCopy id="copy0208.2" />
                ) : (
                  <GuiCopy id="copy0208.3" />
                )}
              </span>
              <strong>{project.title}</strong>
              <span>{project.summary}</span>
              <small>
                {
                  project.participants.filter(
                    (person) => person.status === "accepted",
                  ).length
                }{" "}
                / {project.participants.length} participants confirmés · Créé
                par {project.creatorName}
              </small>
              <b data-gui-copy="copy0209">
                <GuiCopy id="copy0209.0" />
              </b>
            </button>
          ))}
        </div>
      )}
      {!shared.globalProjects.some((project) => project.isExample) && (
        <button
          type="button"
          className="global-project-example-launch"
          disabled={creatingExample}
          onClick={() => void openExample()}
        >
          <span data-gui-copy="copy0210">
            <GuiCopy id="copy0210.0" />
          </span>
          <strong data-gui-copy="copy0211">
            {creatingExample ? (
              <GuiCopy id="copy0211.0" />
            ) : (
              <GuiCopy id="copy0211.1" />
            )}
          </strong>
          <small data-gui-copy="copy0212">
            <GuiCopy id="copy0212.0" />
          </small>
        </button>
      )}
      {createOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={() => !saving && setCreateOpen(false)}
        >
          <section
            className="modal global-project-create-modal"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <span data-gui-copy="copy0213">
                  <GuiCopy id="copy0213.0" />
                </span>
                <h2 data-gui-copy="copy0214">
                  <GuiCopy id="copy0214.0" />
                </h2>
              </div>
              <button
                data-gui-copy="copy0215"
                type="button"
                aria-label="Fermer"
                onClick={() => setCreateOpen(false)}
              >
                <GuiCopy id="copy0215.0" />
              </button>
            </div>
            <label data-gui-copy="copy1262">
              <GuiCopy id="copy1262.0" />
              <input
                required
                autoFocus
                maxLength={80}
                value={projectNumber}
                onChange={(event) => setProjectNumber(event.target.value)}
                placeholder="Ex. EUR-2026-001"
              />
            </label>
            <label data-gui-copy="copy1263">
              <GuiCopy id="copy1263.0" />
              <input
                required
                maxLength={160}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Ex. Refonte de la plateforme"
              />
            </label>
            <label data-gui-copy="copy1264">
              <GuiCopy id="copy1264.0" />
              <textarea
                required
                maxLength={3000}
                rows={4}
                value={summary}
                onChange={(event) => setSummary(event.target.value)}
                placeholder="Présentez brièvement l’objectif et le périmètre du projet."
              />
            </label>
            <fieldset className="global-project-people">
              <legend data-gui-copy="copy0216">
                <GuiCopy id="copy0216.0" />
              </legend>
              {selectableUsers.length ? (
                selectableUsers.map((user) => (
                  <label key={user.id}>
                    <input
                      type="checkbox"
                      checked={participantIds.includes(user.id)}
                      onChange={(event) =>
                        setParticipantIds((current) =>
                          event.target.checked
                            ? [...current, user.id]
                            : current.filter((id) => id !== user.id),
                        )
                      }
                    />
                    <span>
                      <b>{user.name}</b>
                      <small>
                        {user.role} · {user.tradeName}
                      </small>
                    </span>
                  </label>
                ))
              ) : (
                <p data-gui-copy="copy0217">
                  <GuiCopy id="copy0217.0" />
                </p>
              )}
            </fieldset>
            <p data-gui-copy="copy0218" className="global-project-hint">
              <GuiCopy id="copy0218.0" />
            </p>
            <div className="modal-actions">
              <button
                data-gui-copy="copy0219"
                type="button"
                disabled={saving}
                onClick={() => setCreateOpen(false)}
              >
                <GuiCopy id="copy0219.0" />
              </button>
              <button
                data-gui-copy="copy0220"
                type="button"
                className="primary"
                disabled={
                  saving ||
                  !projectNumber.trim() ||
                  !title.trim() ||
                  !summary.trim() ||
                  !participantIds.length
                }
                onClick={() => void createProject()}
              >
                {saving ? (
                  <GuiCopy id="copy0220.0" />
                ) : (
                  <GuiCopy id="copy0220.1" />
                )}
              </button>
            </div>
          </section>
        </div>
      )}
      {detailProject && (
        <GlobalProjectDetailModal
          key={detailProject.id}
          project={detailProject}
          allProjects={shared.globalProjects}
          currentUserId={shared.currentUser.id}
          isGlobalAdmin={isGlobalAdmin}
          tabs={tabs}
          activeTab={projectTab}
          onTabChange={setProjectTab}
          onClose={() => setSelectedProjectId(null)}
          onAccept={() => shared.onAcceptGlobalProject(detailProject.id)}
          onCreateMilestone={shared.onCreateGlobalMilestone}
          onCreateNote={shared.onCreateGlobalNote}
          onCreateTask={shared.onCreateGlobalTask}
          onCreateTaskSubject={shared.onCreateGlobalTaskSubject}
          onClaimTask={shared.onClaimGlobalTask}
          onUpdateTask={shared.onUpdateGlobalTask}
          onDeleteTask={shared.onDeleteGlobalTask}
          onUpdatePermissions={shared.onUpdateGlobalPermissions}
          availableParticipants={shared.users.filter(
            (user) =>
              user.status !== "suspended" &&
              user.role !== "En attente" &&
              !detailProject.participants.some(
                (person) => person.userId === user.id,
              ),
          )}
          onInviteParticipants={shared.onInviteGlobalExampleParticipants}
          onSaveSpecification={shared.onSaveGlobalSpecification}
          onSetSpecificationLock={shared.onSetGlobalSpecificationLock}
          onMoveTask={shared.onMoveGlobalTask}
          globalTypography={shared.globalTypography}
          onUpdateTypography={shared.onUpdateGlobalTypography}
          onUpdateNote={shared.onUpdateGlobalNote}
          onMoveNote={shared.onMoveGlobalNote}
          onDeleteNote={shared.onDeleteGlobalNote}
          onMoveTaskSubject={shared.onMoveGlobalTaskSubject}
          onDeleteTaskSubject={shared.onDeleteGlobalTaskSubject}
          onCreateFolder={shared.onCreateGlobalFolder}
          onRenameFolder={shared.onRenameGlobalFolder}
          onDeleteFolder={shared.onDeleteGlobalFolder}
          onUploadDocument={shared.onUploadGlobalDocument}
          onMoveDocument={shared.onMoveGlobalDocument}
          onDeleteDocument={shared.onDeleteGlobalDocument}
          onCreateSession={shared.onCreateGlobalSession}
          onUpdateSession={shared.onUpdateGlobalSession}
          onSaveSessionReport={shared.onSaveGlobalSessionReport}
          onUploadSessionDocument={shared.onUploadGlobalSessionDocument}
          onCreateTimeEntry={shared.onCreateGlobalTimeEntry}
          onAddTaskComment={shared.onAddGlobalTaskComment}
          onUploadTaskDocument={shared.onUploadGlobalTaskDocument}
        />
      )}
    </section>
  );
}

function GlobalItemMenu({
  label,
  canMove,
  canDelete,
  onMove,
  onDelete,
  deleteConfirmation,
}: {
  label: string;
  canMove: boolean;
  canDelete: boolean;
  onMove: () => void;
  onDelete: () => void;
  deleteConfirmation?: string;
}) {
  if (!canMove && !canDelete) return null;
  return (
    <details
      className="global-item-actions"
      onClick={(event) => event.stopPropagation()}
    >
      <summary
        data-gui-copy="copy0221"
        aria-label={`Actions pour ${label}`}
        title="Actions"
      >
        <GuiCopy id="copy0221.0" />
      </summary>
      <div role="menu">
        {canMove && (
          <button
            data-gui-copy="copy0222"
            type="button"
            role="menuitem"
            onClick={(event) => {
              event.currentTarget.closest("details")?.removeAttribute("open");
              onMove();
            }}
          >
            <GuiCopy id="copy0222.0" />
          </button>
        )}
        {canDelete && (
          <button
            data-gui-copy="copy0223"
            type="button"
            role="menuitem"
            onClick={(event) => {
              event.currentTarget.closest("details")?.removeAttribute("open");
              if (
                window.confirm(deleteConfirmation || `Supprimer « ${label} » ?`)
              )
                onDelete();
            }}
          >
            <GuiCopy id="copy0223.0" />
          </button>
        )}
      </div>
    </details>
  );
}

function GlobalMoveBrowser({
  request,
  projects,
  currentUserId,
  isGlobalAdmin,
  onMove,
  onClose,
}: {
  request: GlobalMoveRequest;
  projects: GlobalProject[];
  currentUserId: string;
  isGlobalAdmin: boolean;
  onMove: (
    request: GlobalMoveRequest,
    destination: GlobalMoveDestination,
  ) => Promise<boolean>;
  onClose: () => void;
}) {
  const [projectId, setProjectId] = useState<string | null>(null);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [contextTarget, setContextTarget] =
    useState<GlobalMoveDestination | null>(null);
  const [moving, setMoving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [search, setSearch] = useState("");
  const destinations = projects.filter(
    (project) =>
      project.status !== "archived" &&
      project.myStatus === "accepted" &&
      (isGlobalAdmin ||
        project.createdBy === currentUserId ||
        project.permissions?.some(
          (permission) =>
            permission.userId === currentUserId && permission.canMove,
        )),
  );
  const project = destinations.find((item) => item.id === projectId) || null;
  const folders = project?.folders || [];
  const folderTrail: GlobalProjectFolder[] = [];
  let cursor = folders.find((folder) => folder.id === folderId);
  while (cursor) {
    folderTrail.unshift(cursor);
    cursor = folders.find((folder) => folder.id === cursor?.parentId);
  }
  const currentFolders = folders.filter(
    (folder) => (folder.parentId || null) === folderId,
  );
  const currentDocuments = (project?.documents || []).filter(
    (document) => (document.folderId || null) === folderId,
  );
  const setTarget = (destination: GlobalMoveDestination) =>
    setContextTarget(destination);
  const moveHere = async (destination: GlobalMoveDestination) => {
    setMoving(true);
    setFeedback("");
    try {
      if (await onMove(request, destination)) onClose();
      else setFeedback("Le déplacement n’a pas pu être effectué.");
    } catch (error) {
      setFeedback(
        error instanceof Error
          ? error.message
          : "Le déplacement n’a pas pu être effectué.",
      );
    } finally {
      setMoving(false);
    }
  };
  const chooseProject = (targetProject: GlobalProject) => {
    setProjectId(targetProject.id);
    setFolderId(null);
    setContextTarget(null);
    setFeedback("");
    if (request.kind === "note" || request.kind === "subject")
      setTarget({ projectId: targetProject.id });
  };
  return (
    <div className="global-project-submodal-backdrop" onMouseDown={onClose}>
      <section
        className="global-project-submodal global-move-explorer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="global-move-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <span data-gui-copy="copy0224">
              <GuiCopy id="copy0224.0" />
            </span>
            <h3 id="global-move-title">Déplacer « {request.label} »</h3>
          </div>
          <button
            data-gui-copy="copy0225"
            type="button"
            aria-label="Fermer"
            onClick={onClose}
          >
            <GuiCopy id="copy0225.0" />
          </button>
        </header>
        <nav className="global-move-breadcrumb" aria-label="Destination">
          <button
            data-gui-copy="copy0226"
            type="button"
            onClick={() => {
              setProjectId(null);
              setFolderId(null);
              setContextTarget(null);
            }}
          >
            <GuiCopy id="copy0226.0" />
          </button>
          {project && (
            <>
              <span data-gui-copy="copy0227">
                <GuiCopy id="copy0227.0" />
              </span>
              <button
                type="button"
                onClick={() => {
                  setFolderId(null);
                  setContextTarget({ projectId: project.id });
                }}
              >
                {project.title}
              </button>
            </>
          )}
          {project &&
            folderTrail.map((folder) => (
              <Fragment key={folder.id}>
                <span data-gui-copy="copy0228">
                  <GuiCopy id="copy0228.0" />
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFolderId(folder.id);
                    setContextTarget({
                      projectId: project.id,
                      folderId: folder.id,
                    });
                  }}
                >
                  {folder.name}
                </button>
              </Fragment>
            ))}
        </nav>
        {!project ? (
          <div className="global-move-target-list">
            {request.kind === "note" && request.allowPersonal && (
              <article
                onContextMenu={(event) => {
                  event.preventDefault();
                  setTarget({ projectId: "" });
                }}
              >
                <button
                  type="button"
                  className="global-move-target-open"
                  onClick={() => setTarget({ projectId: "" })}
                >
                  <span data-gui-copy="copy0229">
                    <GuiCopy id="copy0229.0" />
                  </span>
                  <strong data-gui-copy="copy0230">
                    <GuiCopy id="copy0230.0" />
                  </strong>
                  <small data-gui-copy="copy0231">
                    <GuiCopy id="copy0231.0" />
                  </small>
                </button>
                <button
                  data-gui-copy="copy0232"
                  type="button"
                  className="global-move-here"
                  disabled={moving}
                  onClick={() => void moveHere({ projectId: "" })}
                >
                  <GuiCopy id="copy0232.0" />
                </button>
              </article>
            )}
            {destinations.length ? (
              destinations.map((targetProject) => (
                <article
                  key={targetProject.id}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setTarget({ projectId: targetProject.id });
                  }}
                >
                  <button
                    type="button"
                    className="global-move-target-open"
                    onClick={() => chooseProject(targetProject)}
                  >
                    <span data-gui-copy="copy0233">
                      <GuiCopy id="copy0233.0" />
                    </span>
                    <strong>{targetProject.title}</strong>
                    <small>{targetProject.summary}</small>
                  </button>
                  {(request.kind === "subject" || request.kind === "note") && (
                    <button
                      data-gui-copy="copy0234"
                      type="button"
                      className="global-move-here"
                      disabled={moving}
                      onClick={() =>
                        void moveHere({ projectId: targetProject.id })
                      }
                    >
                      <GuiCopy id="copy0234.0" />
                    </button>
                  )}
                </article>
              ))
            ) : (
              <p data-gui-copy="copy0235">
                <GuiCopy id="copy0235.0" />
              </p>
            )}
          </div>
        ) : (
          <div className="global-move-target-list">
            {(request.kind === "subject" || request.kind === "note") && (
              <article
                onContextMenu={(event) => {
                  event.preventDefault();
                  setTarget({ projectId: project.id });
                }}
              >
                <button
                  type="button"
                  className="global-move-target-open"
                  onClick={() => setTarget({ projectId: project.id })}
                >
                  <span data-gui-copy="copy0236">
                    <GuiCopy id="copy0236.0" />
                  </span>
                  <strong data-gui-copy="copy0237">
                    {request.kind === "subject" ? (
                      <GuiCopy id="copy0237.0" />
                    ) : (
                      <GuiCopy id="copy0237.1" />
                    )}
                  </strong>
                  <small>{project.title}</small>
                </button>
                <button
                  data-gui-copy="copy0238"
                  type="button"
                  className="global-move-here"
                  disabled={moving}
                  onClick={() => void moveHere({ projectId: project.id })}
                >
                  <GuiCopy id="copy0238.0" />
                </button>
              </article>
            )}
            {request.kind === "note" && request.allowPersonal && (
              <article
                onContextMenu={(event) => {
                  event.preventDefault();
                  setTarget({ projectId: "" });
                }}
              >
                <button
                  type="button"
                  className="global-move-target-open"
                  onClick={() => setTarget({ projectId: "" })}
                >
                  <span data-gui-copy="copy0239">
                    <GuiCopy id="copy0239.0" />
                  </span>
                  <strong data-gui-copy="copy0240">
                    <GuiCopy id="copy0240.0" />
                  </strong>
                  <small data-gui-copy="copy0241">
                    <GuiCopy id="copy0241.0" />
                  </small>
                </button>
                <button
                  data-gui-copy="copy0242"
                  type="button"
                  className="global-move-here"
                  disabled={moving}
                  onClick={() => void moveHere({ projectId: "" })}
                >
                  <GuiCopy id="copy0242.0" />
                </button>
              </article>
            )}
            {request.kind === "task" &&
              project.taskSubjects.map((subject) => (
                <article
                  key={subject.id}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setTarget({ projectId: project.id, subjectId: subject.id });
                  }}
                >
                  <button
                    type="button"
                    className="global-move-target-open"
                    onClick={() =>
                      setTarget({
                        projectId: project.id,
                        subjectId: subject.id,
                      })
                    }
                  >
                    <span data-gui-copy="copy0243">
                      <GuiCopy id="copy0243.0" />
                    </span>
                    <strong>{subject.name}</strong>
                    <small>
                      {
                        project.tasks.filter(
                          (task) =>
                            task.subject.toLocaleLowerCase("fr") ===
                            subject.name.toLocaleLowerCase("fr"),
                        ).length
                      }{" "}
                      tâche(s)
                    </small>
                  </button>
                  <button
                    data-gui-copy="copy0244"
                    type="button"
                    className="global-move-here"
                    disabled={moving}
                    onClick={() =>
                      void moveHere({
                        projectId: project.id,
                        subjectId: subject.id,
                      })
                    }
                  >
                    <GuiCopy id="copy0244.0" />
                  </button>
                </article>
              ))}
            {request.kind === "document" && (
              <article
                onContextMenu={(event) => {
                  event.preventDefault();
                  setTarget({
                    projectId: project.id,
                    folderId: folderId || undefined,
                  });
                }}
              >
                <button
                  type="button"
                  className="global-move-target-open"
                  onClick={() =>
                    setTarget({
                      projectId: project.id,
                      folderId: folderId || undefined,
                    })
                  }
                >
                  <span data-gui-copy="copy0245">
                    <GuiCopy id="copy0245.0" />
                  </span>
                  <strong>
                    {folderId
                      ? folderTrail[folderTrail.length - 1]?.name
                      : "Racine du projet"}
                  </strong>
                  <small>{project.title}</small>
                </button>
                <button
                  data-gui-copy="copy0246"
                  type="button"
                  className="global-move-here"
                  disabled={moving}
                  onClick={() =>
                    void moveHere({
                      projectId: project.id,
                      folderId: folderId || undefined,
                    })
                  }
                >
                  <GuiCopy id="copy0246.0" />
                </button>
              </article>
            )}
            {request.kind === "document" &&
              currentFolders.map((folder) => (
                <article
                  key={folder.id}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setTarget({ projectId: project.id, folderId: folder.id });
                  }}
                >
                  <button
                    type="button"
                    className="global-move-target-open"
                    onClick={() => {
                      setFolderId(folder.id);
                      setContextTarget({
                        projectId: project.id,
                        folderId: folder.id,
                      });
                    }}
                  >
                    <span data-gui-copy="copy0247">
                      <GuiCopy id="copy0247.0" />
                    </span>
                    <strong>{folder.name}</strong>
                    <small>
                      {
                        folders.filter((child) => child.parentId === folder.id)
                          .length
                      }{" "}
                      sous-dossier(s) ·{" "}
                      {
                        (project.documents || []).filter(
                          (document) => document.folderId === folder.id,
                        ).length
                      }{" "}
                      document(s)
                    </small>
                  </button>
                  <button
                    data-gui-copy="copy0248"
                    type="button"
                    className="global-move-here"
                    disabled={moving}
                    onClick={() =>
                      void moveHere({
                        projectId: project.id,
                        folderId: folder.id,
                      })
                    }
                  >
                    <GuiCopy id="copy0248.0" />
                  </button>
                </article>
              ))}
            {request.kind === "document" && currentDocuments.length > 0 && (
              <p className="global-move-current-files">
                {currentDocuments.length} document(s) présent(s) à cet
                emplacement.
              </p>
            )}
          </div>
        )}
        {contextTarget && (
          <div className="global-move-context" role="menu">
            <span data-gui-copy="copy0249">
              <GuiCopy id="copy0249.0" />
            </span>
            <button
              data-gui-copy="copy0250"
              type="button"
              disabled={moving}
              onClick={() => void moveHere(contextTarget)}
            >
              {moving ? (
                <GuiCopy id="copy0250.0" />
              ) : (
                <GuiCopy id="copy0250.1" />
              )}
            </button>
          </div>
        )}
        {feedback && (
          <p className="global-move-feedback" role="alert">
            {feedback}
          </p>
        )}
        <footer>
          <small data-gui-copy="copy0251">
            <GuiCopy id="copy0251.0" />
          </small>
          <button data-gui-copy="copy0252" type="button" onClick={onClose}>
            <GuiCopy id="copy0252.0" />
          </button>
        </footer>
      </section>
    </div>
  );
}

function GlobalNoteCard({
  note,
  projectLabel,
}: {
  note: GlobalProjectNote;
  projectLabel?: string;
}) {
  const date = new Date(note.createdAt);
  const publicationDate = Number.isNaN(date.getTime())
    ? note.createdAt
    : date.toLocaleDateString("fr-CH", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
  return (
    <article className="global-project-note-card">
      <header>
        <time dateTime={note.createdAt}>{publicationDate}</time>
        <em>{projectLabel || note.projectTitle || "Note personnelle"}</em>
      </header>
      <span>{note.subject}</span>
      <h4>{note.title}</h4>
      <p>{note.description}</p>
      <small>Ajoutée par {note.authorName}</small>
    </article>
  );
}

function GlobalProjectTimeTracking({
  project,
  canTrack,
  isDemo,
  onCreate,
  now,
}: {
  project: GlobalProject;
  canTrack: boolean;
  isDemo: boolean;
  onCreate: MvpSharedProps["onCreateGlobalTimeEntry"];
  now: number;
}) {
  const toDateTimeInput = (date: Date) =>
    new Date(date.getTime() - date.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
  const [subject, setSubject] = useState(
    project.taskSubjects[0]?.name || "Travail du projet",
  );
  const [taskId, setTaskId] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [startedAt, setStartedAt] = useState(() =>
    toDateTimeInput(new Date(Date.now() - 60 * 60 * 1000)),
  );
  const [endedAt, setEndedAt] = useState(() => toDateTimeInput(new Date()));
  const [period, setPeriod] = useState<"7" | "30" | "90" | "all">("30");
  const [timerStartedAt, setTimerStartedAt] = useState<Date | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const availableEntries = (project.timeEntries || []).filter(
    (entry) =>
      Number.isFinite(new Date(entry.startedAt).getTime()) && entry.minutes > 0,
  );
  const cutoff =
    period === "all" ? 0 : now - Number(period) * 24 * 60 * 60 * 1000;
  const visibleEntries = availableEntries.filter(
    (entry) => new Date(entry.startedAt).getTime() >= cutoff,
  );
  const totalMinutes = visibleEntries.reduce(
    (total, entry) => total + entry.minutes,
    0,
  );
  const hoursLabel = `${(totalMinutes / 60).toFixed(1)} h`;
  const oldestEntryTime = visibleEntries.length
    ? Math.min(
        ...visibleEntries.map((entry) => new Date(entry.startedAt).getTime()),
      )
    : now;
  const monthlyChart =
    period === "all" && now - oldestEntryTime > 90 * 24 * 60 * 60 * 1000;
  const chartRangeCount =
    period === "7"
      ? 7
      : period === "30"
        ? 30
        : period === "90"
          ? 90
          : monthlyChart
            ? Math.min(
                120,
                Math.max(
                  1,
                  Math.ceil(
                    (now - oldestEntryTime) / (30.44 * 24 * 60 * 60 * 1000),
                  ),
                ),
              )
            : Math.max(
                30,
                Math.ceil((now - oldestEntryTime) / (24 * 60 * 60 * 1000)) + 1,
              );
  const dateBucket = (date: Date) =>
    monthlyChart
      ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`
      : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const people = new Map<string, { name: string; minutes: number }>();
  const subjects = new Map<string, number>();
  const daily = new Map<string, number>();
  for (const entry of visibleEntries) {
    const person = people.get(entry.personId) || {
      name: entry.personName,
      minutes: 0,
    };
    person.minutes += entry.minutes;
    people.set(entry.personId, person);
    subjects.set(
      entry.subject,
      (subjects.get(entry.subject) || 0) + entry.minutes,
    );
    const bucket = dateBucket(new Date(entry.startedAt));
    daily.set(bucket, (daily.get(bucket) || 0) + entry.minutes);
  }
  const chartDays = Array.from({ length: chartRangeCount }, (_, index) => {
    const date = new Date(now);
    date.setHours(0, 0, 0, 0);
    if (monthlyChart) {
      date.setDate(1);
      date.setMonth(date.getMonth() - (chartRangeCount - index - 1));
    } else date.setDate(date.getDate() - (chartRangeCount - index - 1));
    const key = dateBucket(date);
    return {
      key,
      label: date.toLocaleDateString(
        "fr-CH",
        monthlyChart
          ? { month: "short", year: "2-digit" }
          : { weekday: "short", day: "2-digit" },
      ),
      minutes: daily.get(key) || 0,
    };
  });
  const maxDay = Math.max(60, ...chartDays.map((day) => day.minutes));
  const submitEntry = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const start = new Date(startedAt);
    const end = new Date(endedAt);
    const minutes = Math.round((end.getTime() - start.getTime()) / 60000);
    if (
      !subject.trim() ||
      !Number.isFinite(minutes) ||
      minutes < 1 ||
      minutes > 1440
    ) {
      setFeedback(
        "Choisissez un sujet et une période valide, de 1 minute à 24 heures.",
      );
      return;
    }
    setSaving(true);
    setFeedback("");
    try {
      const saved = await onCreate(project.id, {
        subject: subject.trim(),
        taskId: taskId || undefined,
        sessionId: sessionId || undefined,
        minutes,
        startedAt: start.toISOString(),
        endedAt: end.toISOString(),
      });
      if (saved) {
        setStartedAt(toDateTimeInput(end));
        setEndedAt(toDateTimeInput(new Date()));
        setFeedback("Temps de travail enregistré.");
      } else setFeedback("Le temps de travail n’a pas pu être enregistré.");
    } catch (error) {
      setFeedback(
        error instanceof Error
          ? error.message
          : "Le temps de travail n’a pas pu être enregistré.",
      );
    } finally {
      setSaving(false);
    }
  };
  const toggleTimer = async () => {
    if (!timerStartedAt) {
      setFeedback("");
      setTimerStartedAt(new Date());
      return;
    }
    const ended = new Date();
    const minutes = Math.max(
      1,
      Math.round((ended.getTime() - timerStartedAt.getTime()) / 60000),
    );
    setSaving(true);
    try {
      const saved = await onCreate(project.id, {
        subject: subject.trim() || "Travail du projet",
        taskId: taskId || undefined,
        sessionId: sessionId || undefined,
        minutes,
        startedAt: timerStartedAt.toISOString(),
        endedAt: ended.toISOString(),
      });
      if (saved) {
        setTimerStartedAt(null);
        setFeedback(`Chronométrage enregistré · ${minutes} min.`);
      } else setFeedback("Le temps chronométré n’a pas pu être enregistré.");
    } catch (error) {
      setFeedback(
        error instanceof Error
          ? error.message
          : "Le temps chronométré n’a pas pu être enregistré.",
      );
    } finally {
      setSaving(false);
    }
  };
  const formatDuration = (minutes: number) =>
    `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  const sortedPeople = [...people.values()].sort(
    (a, b) => b.minutes - a.minutes,
  );
  const sortedSubjects = [...subjects.entries()].sort((a, b) => b[1] - a[1]);
  const maxPerson = Math.max(
    1,
    ...sortedPeople.map((person) => person.minutes),
  );
  const maxSubject = Math.max(
    1,
    ...sortedSubjects.map(([, minutes]) => minutes),
  );
  return (
    <section className="global-project-hours global-project-time-tracking">
      {isDemo && (
        <p data-gui-copy="copy0253" className="global-project-demo-note">
          <GuiCopy id="copy0253.0" />
        </p>
      )}
      <header className="global-project-time-toolbar">
        <div>
          <span data-gui-copy="copy0254">
            <GuiCopy id="copy0254.0" />
          </span>
          <strong>{hoursLabel}</strong>
        </div>
        <label data-gui-copy="copy1265">
          <GuiCopy id="copy1265.0" />
          <select
            value={period}
            onChange={(event) => setPeriod(event.target.value as typeof period)}
          >
            <option value="7">7 derniers jours</option>
            <option value="30">30 derniers jours</option>
            <option value="90">90 derniers jours</option>
            <option value="all">Depuis le début</option>
          </select>
        </label>
      </header>
      <div className="global-project-time-metrics">
        <article>
          <span data-gui-copy="copy0255">
            <GuiCopy id="copy0255.0" />
          </span>
          <strong>{hoursLabel}</strong>
        </article>
        <article>
          <span data-gui-copy="copy0256">
            <GuiCopy id="copy0256.0" />
          </span>
          <strong>{people.size}</strong>
        </article>
        <article>
          <span data-gui-copy="copy0257">
            <GuiCopy id="copy0257.0" />
          </span>
          <strong>{visibleEntries.length}</strong>
        </article>
      </div>
      <section className="global-project-time-chart">
        <header>
          <div>
            <span data-gui-copy="copy0258">
              <GuiCopy id="copy0258.0" />
            </span>
            <h4 data-gui-copy="copy0259">
              {monthlyChart ? (
                <GuiCopy id="copy0259.0" />
              ) : (
                <GuiCopy id="copy0259.1" />
              )}
            </h4>
          </div>
          <small data-gui-copy="copy0260">
            {monthlyChart ? (
              <GuiCopy id="copy0260.0" />
            ) : (
              <GuiCopy id="copy0260.1" />
            )}
          </small>
        </header>
        {visibleEntries.length ? (
          <div
            className="global-project-bar-chart"
            role="img"
            aria-label={`Évolution du temps de travail sur ${period === "all" ? "la période complète" : `${chartRangeCount} jours`}`}
            style={{ overflowX: "auto" }}
          >
            {chartDays.map((day) => (
              <div
                className="global-project-bar-row"
                key={day.key}
                title={`${day.label}: ${formatDuration(day.minutes)}`}
              >
                <strong>
                  {day.minutes ? (day.minutes / 60).toFixed(1) : "—"}
                </strong>
                <i>
                  <b
                    style={{
                      height: `${Math.max(day.minutes ? 4 : 0, (day.minutes / maxDay) * 100)}%`,
                    }}
                  />
                </i>
                <span>{day.label}</span>
              </div>
            ))}
          </div>
        ) : (
          <p data-gui-copy="copy0261" className="global-project-empty">
            <GuiCopy id="copy0261.0" />
          </p>
        )}
      </section>
      <div className="global-project-time-distributions">
        <section className="global-project-time-by-task">
          <header>
            <div>
              <span data-gui-copy="copy0262">
                <GuiCopy id="copy0262.0" />
              </span>
              <h4 data-gui-copy="copy0263">
                <GuiCopy id="copy0263.0" />
              </h4>
            </div>
          </header>
          {sortedPeople.length ? (
            sortedPeople.map((person) => (
              <article key={person.name}>
                <span>{person.name}</span>
                <i>
                  <b
                    style={{
                      width: `${Math.max(3, (person.minutes / maxPerson) * 100)}%`,
                    }}
                  />
                </i>
                <strong>{formatDuration(person.minutes)}</strong>
              </article>
            ))
          ) : (
            <p data-gui-copy="copy0264">
              <GuiCopy id="copy0264.0" />
            </p>
          )}
        </section>
        <section className="global-project-time-by-task">
          <header>
            <div>
              <span data-gui-copy="copy0265">
                <GuiCopy id="copy0265.0" />
              </span>
              <h4 data-gui-copy="copy0266">
                <GuiCopy id="copy0266.0" />
              </h4>
            </div>
          </header>
          {sortedSubjects.length ? (
            sortedSubjects.map(([name, minutes]) => (
              <article key={name}>
                <span>{name}</span>
                <i>
                  <b
                    style={{
                      width: `${Math.max(3, (minutes / maxSubject) * 100)}%`,
                    }}
                  />
                </i>
                <strong>{formatDuration(minutes)}</strong>
              </article>
            ))
          ) : (
            <p data-gui-copy="copy0267">
              <GuiCopy id="copy0267.0" />
            </p>
          )}
        </section>
      </div>
      <section className="global-project-time-entry-section">
        <header>
          <div>
            <span data-gui-copy="copy0268">
              <GuiCopy id="copy0268.0" />
            </span>
            <h4 data-gui-copy="copy0269">
              <GuiCopy id="copy0269.0" />
            </h4>
          </div>
          <small data-gui-copy="copy0270">
            <GuiCopy id="copy0270.0" />
          </small>
        </header>
        {visibleEntries.length ? (
          <ol>
            {[...visibleEntries]
              .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
              .map((entry) => (
                <li key={entry.id}>
                  <b>{entry.subject}</b>
                  <span>{entry.personName}</span>
                  <time>
                    {new Date(entry.startedAt).toLocaleString("fr-CH")} –{" "}
                    {new Date(entry.endedAt).toLocaleTimeString("fr-CH", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                  <strong>{formatDuration(entry.minutes)}</strong>
                </li>
              ))}
          </ol>
        ) : (
          <p data-gui-copy="copy0271">
            <GuiCopy id="copy0271.0" />
          </p>
        )}
      </section>
      {canTrack && (
        <section className="global-project-time-entry-form">
          <header>
            <div>
              <span data-gui-copy="copy0272">
                <GuiCopy id="copy0272.0" />
              </span>
              <h4 data-gui-copy="copy0273">
                <GuiCopy id="copy0273.0" />
              </h4>
            </div>
            <button
              data-gui-copy="copy0274"
              type="button"
              className={timerStartedAt ? "danger-action" : "primary"}
              disabled={saving}
              onClick={() => void toggleTimer()}
            >
              {timerStartedAt ? (
                <GuiCopy id="copy0274.0" />
              ) : (
                <GuiCopy id="copy0274.1" />
              )}
            </button>
          </header>
          {timerStartedAt && (
            <p className="global-project-timer-running" role="status">
              Chronomètre en cours depuis{" "}
              {timerStartedAt.toLocaleTimeString("fr-CH", {
                hour: "2-digit",
                minute: "2-digit",
              })}{" "}
              · sujet « {subject} ».
            </p>
          )}
          <form onSubmit={(event) => void submitEntry(event)}>
            <label data-gui-copy="copy1266">
              <GuiCopy id="copy1266.0" />
              <input
                list={`global-project-subjects-${project.id}`}
                maxLength={120}
                value={subject}
                disabled={saving || Boolean(timerStartedAt)}
                onChange={(event) => setSubject(event.target.value)}
                required
              />
              <datalist id={`global-project-subjects-${project.id}`}>
                {project.taskSubjects.map((item) => (
                  <option key={item.id} value={item.name} />
                ))}
              </datalist>
            </label>
            <label data-gui-copy="copy1267">
              <GuiCopy id="copy1267.0" />
              <select
                value={taskId}
                disabled={saving || Boolean(timerStartedAt)}
                onChange={(event) => setTaskId(event.target.value)}
              >
                <option value="">Aucune tâche</option>
                {project.tasks.map((task) => (
                  <option key={task.id} value={task.id}>
                    {task.title}
                  </option>
                ))}
              </select>
            </label>
            <label data-gui-copy="copy1268">
              <GuiCopy id="copy1268.0" />
              <select
                value={sessionId}
                disabled={saving || Boolean(timerStartedAt)}
                onChange={(event) => setSessionId(event.target.value)}
              >
                <option value="">Aucune séance</option>
                {(project.sessions || [])
                  .filter((session) => session.status !== "cancelled")
                  .map((session) => (
                    <option key={session.id} value={session.id}>
                      {session.title}
                    </option>
                  ))}
              </select>
            </label>
            <label data-gui-copy="copy1269">
              <GuiCopy id="copy1269.0" />
              <input
                type="datetime-local"
                value={startedAt}
                disabled={saving || Boolean(timerStartedAt)}
                onChange={(event) => setStartedAt(event.target.value)}
                required
              />
            </label>
            <label data-gui-copy="copy1270">
              <GuiCopy id="copy1270.0" />
              <input
                type="datetime-local"
                value={endedAt}
                disabled={saving || Boolean(timerStartedAt)}
                onChange={(event) => setEndedAt(event.target.value)}
                required
              />
            </label>
            <button
              data-gui-copy="copy0275"
              type="submit"
              className="primary"
              disabled={saving || Boolean(timerStartedAt) || !canTrack}
            >
              {saving ? (
                <GuiCopy id="copy0275.0" />
              ) : (
                <GuiCopy id="copy0275.1" />
              )}
            </button>
          </form>
          {feedback && (
            <p role="status" className="global-project-time-feedback">
              {feedback}
            </p>
          )}
        </section>
      )}
    </section>
  );
}

function GlobalProjectDocumentsExplorer({
  project,
  canImport,
  canExport,
  canMove,
  canDelete,
  canModify,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onUploadDocument,
  onRequestMove,
  onDeleteDocument,
}: {
  project: GlobalProject;
  canImport: boolean;
  canExport: boolean;
  canMove: boolean;
  canDelete: boolean;
  canModify: boolean;
  onCreateFolder: MvpSharedProps["onCreateGlobalFolder"];
  onRenameFolder: MvpSharedProps["onRenameGlobalFolder"];
  onDeleteFolder: MvpSharedProps["onDeleteGlobalFolder"];
  onUploadDocument: MvpSharedProps["onUploadGlobalDocument"];
  onRequestMove: (request: GlobalMoveRequest) => void;
  onDeleteDocument: MvpSharedProps["onDeleteGlobalDocument"];
}) {
  const [folderId, setFolderId] = useState<string | null>(null);
  const [folderDialog, setFolderDialog] = useState<{
    id?: string;
    name: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [search, setSearch] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const folders = project.folders || [];
  const documents = project.documents || [];
  const folderTrail: GlobalProjectFolder[] = [];
  let cursor = folders.find((folder) => folder.id === folderId);
  while (cursor) {
    folderTrail.unshift(cursor);
    cursor = folders.find((folder) => folder.id === cursor?.parentId);
  }
  const normalizedSearch = search.trim().toLocaleLowerCase("fr");
  const folderLinkMatch = normalizedSearch.match(
    /(?:folders?|dossiers?)[\/:?#_-]*([a-z0-9_-]+)$/i,
  );
  const pastedFolder = folderLinkMatch
    ? folders.find(
        (folder) =>
          folder.id === folderLinkMatch[1] ||
          folder.id.endsWith(folderLinkMatch[1]),
      )
    : null;
  const openFolder = (id: string | null) => {
    setFolderId(id);
    setSearch("");
    setFeedback("");
  };
  const currentFolders = folders.filter((folder) =>
    !normalizedSearch
      ? (folder.parentId || null) === folderId
      : folder.name.toLocaleLowerCase("fr").includes(normalizedSearch) ||
        pastedFolder?.id === folder.id,
  );
  const currentDocuments = documents.filter((document) =>
    !normalizedSearch
      ? (document.folderId || null) === folderId
      : document.originalName
          .toLocaleLowerCase("fr")
          .includes(normalizedSearch) || pastedFolder?.id === document.folderId,
  );
  const contextFor = (document: GlobalProjectDocument) => {
    if (document.sourceKind === "task")
      return (
        project.tasks.find((task) => task.id === document.sourceId)?.title ||
        "Document de tâche"
      );
    if (document.sourceKind === "session")
      return (
        (project.sessions || []).find(
          (session) => session.id === document.sourceId,
        )?.title || "Document de séance"
      );
    return "Document du projet";
  };
  const saveFolder = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!folderDialog?.name.trim()) return;
    setSaving(true);
    setFeedback("");
    try {
      const saved = folderDialog.id
        ? await onRenameFolder(
            project.id,
            folderDialog.id,
            folderDialog.name.trim(),
          )
        : await onCreateFolder(
            project.id,
            folderId || undefined,
            folderDialog.name.trim(),
          );
      if (saved) setFolderDialog(null);
      else setFeedback("Le dossier n’a pas pu être enregistré.");
    } catch (error) {
      setFeedback(
        error instanceof Error
          ? error.message
          : "Le dossier n’a pas pu être enregistré.",
      );
    } finally {
      setSaving(false);
    }
  };
  const uploadFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setSaving(true);
    setFeedback("");
    try {
      if (!(await onUploadDocument(project.id, folderId || undefined, file)))
        setFeedback("Le document n’a pas pu être importé.");
    } catch (error) {
      setFeedback(
        error instanceof Error
          ? error.message
          : "Le document n’a pas pu être importé.",
      );
    } finally {
      setSaving(false);
    }
  };
  return (
    <section
      className="global-project-document-explorer"
      aria-label="Explorateur de documents du projet"
    >
      <header className="global-project-document-toolbar">
        <div>
          <span data-gui-copy="copy0276">
            <GuiCopy id="copy0276.0" />
          </span>
          <h3 data-gui-copy="copy0277">
            <GuiCopy id="copy0277.0" />
          </h3>
          <p data-gui-copy="copy0278">
            <GuiCopy id="copy0278.0" />
          </p>
        </div>
        <div className="global-project-document-tools">
          {canImport && (
            <>
              <button
                data-gui-copy="copy0279"
                type="button"
                disabled={saving}
                onClick={() => setFolderDialog({ name: "" })}
              >
                <GuiCopy id="copy0279.0" />
              </button>
              <button
                data-gui-copy="copy0280"
                type="button"
                disabled={saving}
                onClick={() => fileInput.current?.click()}
              >
                <GuiCopy id="copy0280.0" />
              </button>
              <input
                ref={fileInput}
                type="file"
                hidden
                onChange={(event) => void uploadFile(event)}
              />
            </>
          )}
        </div>
      </header>
      <nav
        className="global-project-document-breadcrumb"
        aria-label="Chemin du dossier"
      >
        <button
          data-gui-copy="copy0281"
          type="button"
          className={!folderId ? "active" : ""}
          onClick={() => openFolder(null)}
        >
          <GuiCopy id="copy0281.0" />
        </button>
        {folderTrail.map((folder) => (
          <Fragment key={folder.id}>
            <span data-gui-copy="copy0282">
              <GuiCopy id="copy0282.0" />
            </span>
            <button
              type="button"
              className={folder.id === folderId ? "active" : ""}
              onClick={() => openFolder(folder.id)}
            >
              {folder.name}
            </button>
          </Fragment>
        ))}
      </nav>
      <div className="global-project-document-search">
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Rechercher un dossier ou coller un lien de dossier"
        />
        {pastedFolder && (
          <button
            data-gui-copy="copy0283"
            type="button"
            onClick={() => openFolder(pastedFolder.id)}
          >
            <GuiCopy id="copy0283.0" />
          </button>
        )}
      </div>
      <div className="global-project-document-list">
        {currentFolders.map((folder) => {
          const children =
            folders.some((child) => child.parentId === folder.id) ||
            documents.some((document) => document.folderId === folder.id);
          return (
            <article className="global-project-folder-row" key={folder.id}>
              <button
                type="button"
                className="global-project-folder-open"
                onClick={() => openFolder(folder.id)}
              >
                <span data-gui-copy="copy0284">
                  <GuiCopy id="copy0284.0" />
                </span>
                <strong>{folder.name}</strong>
                <small>
                  {
                    folders.filter((child) => child.parentId === folder.id)
                      .length
                  }{" "}
                  dossier(s) ·{" "}
                  {
                    documents.filter(
                      (document) => document.folderId === folder.id,
                    ).length
                  }{" "}
                  document(s)
                </small>
              </button>
              <details className="global-item-actions">
                <summary
                  data-gui-copy="copy0285"
                  aria-label={`Actions pour le dossier ${folder.name}`}
                >
                  <GuiCopy id="copy0285.0" />
                </summary>
                <div role="menu">
                  <button
                    data-gui-copy="copy0286"
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      void navigator.clipboard?.writeText(
                        `${window.location.origin}/global-projects/${project.id}/folders/${folder.id}`,
                      );
                    }}
                  >
                    <GuiCopy id="copy0286.0" />
                  </button>
                  {canModify && (
                    <button
                      data-gui-copy="copy0287"
                      type="button"
                      role="menuitem"
                      onClick={() =>
                        setFolderDialog({ id: folder.id, name: folder.name })
                      }
                    >
                      <GuiCopy id="copy0287.0" />
                    </button>
                  )}
                  {canDelete && (
                    <button
                      data-gui-copy="copy0288"
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        if (
                          window.confirm(
                            `Supprimer le dossier « ${folder.name} » ?`,
                          )
                        ) {
                          if (children)
                            setFeedback(
                              "Le dossier doit être vide avant sa suppression.",
                            );
                          else void onDeleteFolder(project.id, folder.id);
                        }
                      }}
                    >
                      <GuiCopy id="copy0288.0" />
                    </button>
                  )}
                </div>
              </details>
            </article>
          );
        })}
        {currentDocuments.map((document) => (
          <article className="global-project-file-row" key={document.id}>
            <span className="global-project-file-icon">
              {document.originalName.split(".").pop()?.toUpperCase() || "FILE"}
            </span>
            <div>
              <strong>{document.originalName}</strong>
              <small>
                {contextFor(document)} · {document.uploadedBy || "Participant"}{" "}
                · {new Date(document.createdAt).toLocaleDateString("fr-CH")}
              </small>
            </div>
            {canExport ? (
              <DocumentPreview
                className="global-project-file-consult"
                url={document.downloadUrl}
                name={document.originalName}
              >
                <GuiCopy id="copy0289.0" />
              </DocumentPreview>
            ) : (
              <span
                data-gui-copy="copy0290"
                className="global-project-file-readonly"
              >
                <GuiCopy id="copy0290.0" />
              </span>
            )}
            {canExport && (
              <a
                data-gui-copy="copy0291"
                className="global-project-file-download"
                href={document.downloadUrl}
                download={document.originalName}
              >
                <GuiCopy id="copy0291.0" />
              </a>
            )}
            <GlobalItemMenu
              label={document.originalName}
              canMove={canMove}
              canDelete={canDelete}
              onMove={() =>
                onRequestMove({
                  kind: "document",
                  id: document.id,
                  sourceProjectId: project.id,
                  label: document.originalName,
                })
              }
              onDelete={() => void onDeleteDocument(project.id, document.id)}
            />
          </article>
        ))}
        {!currentFolders.length && !currentDocuments.length && (
          <div className="global-project-empty">
            <b data-gui-copy="copy0292">
              <GuiCopy id="copy0292.0" />
            </b>
            <p data-gui-copy="copy0293">
              <GuiCopy id="copy0293.0" />
            </p>
          </div>
        )}
      </div>
      {feedback && (
        <p className="global-project-file-feedback" role="alert">
          {feedback}
        </p>
      )}
      {folderDialog && (
        <div
          className="global-project-submodal-backdrop"
          onMouseDown={() => !saving && setFolderDialog(null)}
        >
          <form
            className="global-project-submodal global-project-item-form"
            onSubmit={(event) => void saveFolder(event)}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header>
              <div>
                <span data-gui-copy="copy0294">
                  <GuiCopy id="copy0294.0" />
                </span>
                <h3 data-gui-copy="copy0295">
                  {folderDialog.id ? (
                    <GuiCopy id="copy0295.0" />
                  ) : (
                    <GuiCopy id="copy0295.1" />
                  )}
                </h3>
              </div>
              <button
                data-gui-copy="copy0296"
                type="button"
                aria-label="Fermer"
                onClick={() => setFolderDialog(null)}
              >
                <GuiCopy id="copy0296.0" />
              </button>
            </header>
            <label data-gui-copy="copy1271">
              <GuiCopy id="copy1271.0" />
              <input
                autoFocus
                required
                maxLength={120}
                value={folderDialog.name}
                onChange={(event) =>
                  setFolderDialog((current) =>
                    current
                      ? { ...current, name: event.target.value }
                      : current,
                  )
                }
              />
            </label>
            <footer>
              <button
                data-gui-copy="copy0297"
                type="button"
                disabled={saving}
                onClick={() => setFolderDialog(null)}
              >
                <GuiCopy id="copy0297.0" />
              </button>
              <button
                data-gui-copy="copy0298"
                type="submit"
                className="primary"
                disabled={saving || !folderDialog.name.trim()}
              >
                {saving ? (
                  <GuiCopy id="copy0298.0" />
                ) : (
                  <GuiCopy id="copy0298.1" />
                )}
              </button>
            </footer>
          </form>
        </div>
      )}
    </section>
  );
}

type GlobalProjectChecklistItem = { id: string; label: string; done: boolean };
type GlobalProjectChecklist = {
  id: string;
  name: string;
  location: string;
  items: GlobalProjectChecklistItem[];
};
type GlobalProjectBoardBlock = {
  id: string;
  type: "text" | "image";
  content: string;
  caption?: string;
  x: number;
  y: number;
  width: number;
};
type GlobalProjectBoardStroke = {
  id: string;
  color: string;
  width: number;
  points: { x: number; y: number }[];
};
type GlobalProjectBoardPage = {
  id: string;
  title: string;
  blocks: GlobalProjectBoardBlock[];
  strokes?: GlobalProjectBoardStroke[];
};
type GlobalProjectBoard = {
  id: string;
  name: string;
  summary: string;
  pages: GlobalProjectBoardPage[];
};

function GlobalProjectBoard({ projectId }: { projectId: string }) {
  const storageKey = `eureka-project-boards:${projectId}`;
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const historyRef = useRef<GlobalProjectBoard[][]>([]);
  const futureRef = useRef<GlobalProjectBoard[][]>([]);
  const clipboardRef = useRef<GlobalProjectBoardBlock | null>(null);
  const dragRef = useRef<{ id: string; x: number; y: number } | null>(null);
  const activeStrokeRef = useRef<{
    pointerId: number;
    boardId: string;
    pageId: string;
    stroke: GlobalProjectBoardStroke;
  } | null>(null);
  const [boards, setBoards] = useState<GlobalProjectBoard[]>([]);
  const [selectedBoardId, setSelectedBoardId] = useState<string | null>(null);
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [summary, setSummary] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const [storageError, setStorageError] = useState("");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [drawingColor, setDrawingColor] = useState("#222222");
  const [drawingWidth, setDrawingWidth] = useState(3);
  const [strokePreview, setStrokePreview] =
    useState<GlobalProjectBoardStroke | null>(null);
  useEffect(() => {
    const syncFullscreen = () =>
      setIsFullscreen(document.fullscreenElement === workspaceRef.current);
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () =>
      document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(storageKey);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (!Array.isArray(parsed))
          throw new Error("Format des boards invalide.");
        setBoards(
          parsed.map((board: GlobalProjectBoard) => ({
            ...board,
            pages: board.pages.map((page) => ({
              ...page,
              blocks: (page.blocks || []).map((block, index) => ({
                ...block,
                x:
                  typeof block.x === "number" ? block.x : 80 + (index % 4) * 70,
                y:
                  typeof block.y === "number" ? block.y : 80 + (index % 5) * 90,
                width:
                  typeof block.width === "number"
                    ? block.width
                    : block.type === "image"
                      ? 280
                      : 260,
              })),
            })),
          })),
        );
      }
      setStorageError("");
      setHydrated(true);
    } catch {
      setStorageError(
        "Impossible de charger les boards enregistrés dans ce navigateur.",
      );
    }
  }, [storageKey]);
  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(boards));
      setStorageError("");
    } catch {
      setStorageError(
        "Enregistrement du board impossible dans ce navigateur. Vérifiez l’espace de stockage disponible.",
      );
    }
  }, [hydrated, boards, storageKey]);
  const selectedBoard =
    boards.find((board) => board.id === selectedBoardId) || null;
  const selectedPage =
    selectedBoard?.pages.find((page) => page.id === selectedPageId) ||
    selectedBoard?.pages[0] ||
    null;
  const createBoard = () => {
    if (!name.trim()) return;
    const board: GlobalProjectBoard = {
      id: `board-${Date.now()}`,
      name: name.trim(),
      summary: summary.trim(),
      pages: [{ id: `page-${Date.now()}`, title: "Première page", blocks: [] }],
    };
    setBoardsWithHistory((current) => [...current, board]);
    setSelectedBoardId(board.id);
    setSelectedPageId(board.pages[0].id);
    setName("");
    setSummary("");
    setCreateOpen(false);
  };
  const pushHistory = () => {
    historyRef.current = [
      ...historyRef.current.slice(-49),
      structuredClone(boards),
    ];
    futureRef.current = [];
  };
  const setBoardsWithHistory = (
    update: (current: GlobalProjectBoard[]) => GlobalProjectBoard[],
  ) => {
    pushHistory();
    setBoards(update);
  };
  const undo = () => {
    const previous = historyRef.current.pop();
    if (!previous) return;
    futureRef.current = [...futureRef.current, structuredClone(boards)];
    setBoards(previous);
  };
  const redo = () => {
    const next = futureRef.current.pop();
    if (!next) return;
    historyRef.current = [...historyRef.current, structuredClone(boards)];
    setBoards(next);
  };
  const updateBoard = (
    boardId: string,
    update: (board: GlobalProjectBoard) => GlobalProjectBoard,
  ) =>
    setBoardsWithHistory((current) =>
      current.map((board) => (board.id === boardId ? update(board) : board)),
    );
  const strokePoint = (event: React.PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(6000, Math.max(0, event.clientX - rect.left)),
      y: Math.min(6000, Math.max(0, event.clientY - rect.top)),
    };
  };
  const beginStroke = (event: React.PointerEvent<SVGSVGElement>) => {
    if (
      !drawing ||
      !selectedBoard ||
      !selectedPage ||
      activeStrokeRef.current ||
      (event.pointerType === "mouse" && event.button !== 0)
    )
      return;
    event.preventDefault();
    const stroke = {
      id: crypto.randomUUID(),
      color: drawingColor,
      width: drawingWidth,
      points: [strokePoint(event)],
    };
    activeStrokeRef.current = {
      pointerId: event.pointerId,
      boardId: selectedBoard.id,
      pageId: selectedPage.id,
      stroke,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setStrokePreview(stroke);
  };
  const continueStroke = (event: React.PointerEvent<SVGSVGElement>) => {
    const active = activeStrokeRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    event.preventDefault();
    const point = strokePoint(event),
      last = active.stroke.points[active.stroke.points.length - 1];
    if (point.x === last.x && point.y === last.y) return;
    active.stroke = {
      ...active.stroke,
      points: [...active.stroke.points, point],
    };
    setStrokePreview(active.stroke);
  };
  const endStroke = (
    event: React.PointerEvent<SVGSVGElement>,
    cancelled = false,
  ) => {
    const active = activeStrokeRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    if (!cancelled) continueStroke(event);
    activeStrokeRef.current = null;
    setStrokePreview(null);
    if (!cancelled)
      updateBoard(active.boardId, (board) => ({
        ...board,
        pages: board.pages.map((page) =>
          page.id === active.pageId
            ? { ...page, strokes: [...(page.strokes || []), active.stroke] }
            : page,
        ),
      }));
  };
  const addPage = () => {
    if (!selectedBoard) return;
    const page: GlobalProjectBoardPage = {
      id: `page-${Date.now()}`,
      title: "Nouvelle page",
      blocks: [],
    };
    updateBoard(selectedBoard.id, (board) => ({
      ...board,
      pages: [...board.pages, page],
    }));
    setSelectedPageId(page.id);
  };
  const deleteBoard = (boardId: string) => {
    if (!window.confirm("Supprimer ce board ?")) return;
    setBoardsWithHistory((current) =>
      current.filter((board) => board.id !== boardId),
    );
    if (selectedBoardId === boardId) {
      setSelectedBoardId(null);
      setSelectedPageId(null);
    }
  };
  const deletePage = () => {
    if (!selectedBoard || !selectedPage || selectedBoard.pages.length === 1)
      return;
    if (!window.confirm(`Supprimer la page « ${selectedPage.title} » ?`))
      return;
    const remaining = selectedBoard.pages.filter(
      (page) => page.id !== selectedPage.id,
    );
    updateBoard(selectedBoard.id, (board) => ({ ...board, pages: remaining }));
    setSelectedPageId(remaining[0]?.id || null);
  };
  const addBlock = (type: "text" | "image", content = "", x = 80, y = 80) => {
    if (!selectedBoard || !selectedPage) return;
    const block: GlobalProjectBoardBlock = {
      id: `block-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type,
      content,
      x,
      y,
      width: type === "image" ? 280 : 260,
    };
    updateBoard(selectedBoard.id, (board) => ({
      ...board,
      pages: board.pages.map((page) =>
        page.id === selectedPage.id
          ? { ...page, blocks: [...page.blocks, block] }
          : page,
      ),
    }));
    setSelectedBlockId(block.id);
  };
  const updateBlock = (
    blockId: string,
    changes: Partial<GlobalProjectBoardBlock>,
  ) => {
    if (!selectedBoard || !selectedPage) return;
    updateBoard(selectedBoard.id, (board) => ({
      ...board,
      pages: board.pages.map((page) =>
        page.id === selectedPage.id
          ? {
              ...page,
              blocks: page.blocks.map((block) =>
                block.id === blockId ? { ...block, ...changes } : block,
              ),
            }
          : page,
      ),
    }));
  };
  const removeBlock = (blockId: string) => {
    if (!selectedBoard || !selectedPage) return;
    updateBoard(selectedBoard.id, (board) => ({
      ...board,
      pages: board.pages.map((page) =>
        page.id === selectedPage.id
          ? {
              ...page,
              blocks: page.blocks.filter((block) => block.id !== blockId),
            }
          : page,
      ),
    }));
    if (selectedBlockId === blockId) setSelectedBlockId(null);
  };
  const moveBlock = (blockId: string, direction: -1 | 1) => {
    if (!selectedBoard || !selectedPage) return;
    updateBoard(selectedBoard.id, (board) => ({
      ...board,
      pages: board.pages.map((page) => {
        if (page.id !== selectedPage.id) return page;
        const index = page.blocks.findIndex((block) => block.id === blockId);
        const target = index + direction;
        if (index < 0 || target < 0 || target >= page.blocks.length)
          return page;
        const blocks = [...page.blocks];
        [blocks[index], blocks[target]] = [blocks[target], blocks[index]];
        return { ...page, blocks };
      }),
    }));
  };
  const moveBlockTo = (blockId: string, targetId: string) => {
    if (!selectedBoard || !selectedPage || blockId === targetId) return;
    updateBoard(selectedBoard.id, (board) => ({
      ...board,
      pages: board.pages.map((page) => {
        if (page.id !== selectedPage.id) return page;
        const sourceIndex = page.blocks.findIndex(
          (block) => block.id === blockId,
        );
        const targetIndex = page.blocks.findIndex(
          (block) => block.id === targetId,
        );
        if (sourceIndex < 0 || targetIndex < 0) return page;
        const blocks = [...page.blocks];
        const [block] = blocks.splice(sourceIndex, 1);
        blocks.splice(targetIndex, 0, block);
        return { ...page, blocks };
      }),
    }));
  };
  const readImage = (file: File, x = 80, y = 80) => {
    if (!file.type.startsWith("image/")) return;
    if (file.size > 2_000_000) {
      window.alert("Choisissez une image de moins de 2 Mo.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => addBlock("image", String(reader.result || ""), x, y);
    reader.readAsDataURL(file);
  };
  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement === workspaceRef.current)
        await document.exitFullscreen();
      else await workspaceRef.current?.requestFullscreen();
    } catch {}
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!selectedBoard || !selectedPage) return;
      const target = event.target as HTMLElement;
      const editing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target.isContentEditable;
      const command = event.ctrlKey || event.metaKey;
      if (event.key === "Escape") {
        event.preventDefault();
        setSelectedBlockId(null);
        setDrawing(false);
        if (document.fullscreenElement === workspaceRef.current)
          void document.exitFullscreen();
        return;
      }
      if (command && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (command && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redo();
        return;
      }
      if (command && event.key.toLowerCase() === "c") {
        if (selectedBlockId) {
          const block = selectedPage.blocks.find(
            (item) => item.id === selectedBlockId,
          );
          if (block) {
            clipboardRef.current = structuredClone(block);
            event.preventDefault();
          }
        }
        return;
      }
      if (command && event.key.toLowerCase() === "v") {
        if (editing) return;
        event.preventDefault();
        const pasted = clipboardRef.current;
        if (pasted) {
          const block = {
            ...structuredClone(pasted),
            id: `block-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            x: (pasted.x ?? 80) + 30,
            y: (pasted.y ?? 80) + 30,
          };
          setBoardsWithHistory((current) =>
            current.map((board) =>
              board.id === selectedBoard.id
                ? {
                    ...board,
                    pages: board.pages.map((page) =>
                      page.id === selectedPage.id
                        ? { ...page, blocks: [...page.blocks, block] }
                        : page,
                    ),
                  }
                : board,
            ),
          );
          setSelectedBlockId(block.id);
        } else {
          void navigator.clipboard
            ?.readText()
            .then((text) => {
              if (text) addBlock("text", text, 120, 120);
            })
            .catch(() => {});
        }
        return;
      }
      if (event.key === "Delete" && selectedBlockId && !editing) {
        event.preventDefault();
        removeBlock(selectedBlockId);
        setSelectedBlockId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [boards, selectedBoard, selectedPage, selectedBlockId, isFullscreen]);
  return (
    <section className="global-project-board-tool">
      <header>
        <div>
          <span data-gui-copy="copy0299">
            <GuiCopy id="copy0299.0" />
          </span>
          <h3 data-gui-copy="copy0300">
            <GuiCopy id="copy0300.0" />
          </h3>
        </div>
        {!selectedBoard && (
          <button
            data-gui-copy="copy0301"
            type="button"
            className="primary"
            onClick={() => setCreateOpen(true)}
          >
            <GuiCopy id="copy0301.0" />
          </button>
        )}
        {selectedBoard && (
          <button
            data-gui-copy="copy0302"
            type="button"
            onClick={() => setSelectedBoardId(null)}
          >
            <GuiCopy id="copy0302.0" />
          </button>
        )}
      </header>
      {storageError && <p role="alert">{storageError}</p>}
      {!selectedBoard && (
        <>
          {boards.length ? (
            <div className="global-project-board-card-grid">
              {boards.map((board) => (
                <article className="global-project-board-card" key={board.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedBoardId(board.id);
                      setSelectedPageId(board.pages[0]?.id || null);
                    }}
                  >
                    <i data-gui-copy="copy0303">
                      <GuiCopy id="copy0303.0" />
                    </i>
                    <span>
                      <small>
                        BOARD · {board.pages.length} onglet
                        {board.pages.length > 1 ? "s" : ""}
                      </small>
                      <strong>{board.name}</strong>
                      <em>{board.summary || "Sans résumé"}</em>
                    </span>
                    <b data-gui-copy="copy0304">
                      <GuiCopy id="copy0304.0" />
                    </b>
                  </button>
                  <details className="global-item-actions">
                    <summary
                      data-gui-copy="copy0305"
                      aria-label={`Actions pour ${board.name}`}
                      title="Actions"
                    >
                      <GuiCopy id="copy0305.0" />
                    </summary>
                    <div>
                      <button
                        data-gui-copy="copy0306"
                        type="button"
                        onClick={() => deleteBoard(board.id)}
                      >
                        <GuiCopy id="copy0306.0" />
                      </button>
                    </div>
                  </details>
                </article>
              ))}
            </div>
          ) : (
            <div className="global-project-board-empty">
              <i data-gui-copy="copy0307">
                <GuiCopy id="copy0307.0" />
              </i>
              <b data-gui-copy="copy0308">
                <GuiCopy id="copy0308.0" />
              </b>
              <p data-gui-copy="copy0309">
                <GuiCopy id="copy0309.0" />
              </p>
              <button
                data-gui-copy="copy0310"
                type="button"
                onClick={() => setCreateOpen(true)}
              >
                <GuiCopy id="copy0310.0" />
              </button>
            </div>
          )}
        </>
      )}
      {selectedBoard && selectedPage && (
        <div
          ref={workspaceRef}
          className={`global-project-board-workspace${isFullscreen ? " is-fullscreen" : ""}`}
        >
          <aside>
            <div>
              <span data-gui-copy="copy0311">
                <GuiCopy id="copy0311.0" />
              </span>
              <strong>{selectedBoard.name}</strong>
              <p>{selectedBoard.summary || "Sans résumé"}</p>
            </div>
            <nav aria-label="Pages du board">
              {selectedBoard.pages.map((page, index) => (
                <button
                  type="button"
                  className={selectedPage.id === page.id ? "active" : ""}
                  key={page.id}
                  title={page.title}
                  onClick={() => setSelectedPageId(page.id)}
                >
                  <small>{String(index + 1).padStart(2, "0")}</small>
                  <span>{page.title}</span>
                </button>
              ))}
            </nav>
            <button
              data-gui-copy="copy0312"
              type="button"
              className="global-project-board-add-page"
              onClick={addPage}
            >
              <GuiCopy id="copy0312.0" />
            </button>
          </aside>
          <article className="global-project-board-canvas">
            <header>
              <input
                value={selectedPage.title}
                maxLength={120}
                aria-label="Titre de l’onglet"
                onChange={(event) =>
                  updateBoard(selectedBoard.id, (board) => ({
                    ...board,
                    pages: board.pages.map((page) =>
                      page.id === selectedPage.id
                        ? { ...page, title: event.target.value }
                        : page,
                    ),
                  }))
                }
              />
              <div>
                <label data-gui-copy="copy1272">
                  <GuiCopy id="copy1272.0" />
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = "";
                      if (file) readImage(file, 80, 80);
                    }}
                  />
                </label>
                <button
                  data-gui-copy="copy0313"
                  type="button"
                  onClick={() => addBlock("text", "", 80, 80)}
                >
                  <GuiCopy id="copy0313.0" />
                </button>
                <button
                  data-gui-copy="copy0314"
                  type="button"
                  aria-pressed={drawing}
                  className={
                    drawing
                      ? "global-project-board-pencil active"
                      : "global-project-board-pencil"
                  }
                  onClick={() => setDrawing(!drawing)}
                >
                  <GuiCopy id="copy0314.0" />
                </button>
                {drawing && (
                  <div className="global-project-board-pencil-options">
                    <label data-gui-copy="copy1273">
                      <GuiCopy id="copy1273.0" />
                      <input
                        aria-label="Couleur du crayon"
                        type="color"
                        value={drawingColor}
                        onChange={(event) =>
                          setDrawingColor(event.target.value)
                        }
                      />
                    </label>
                    <label data-gui-copy="copy1274">
                      <GuiCopy id="copy1274.0" />
                      <input
                        aria-label="Taille du trait"
                        type="range"
                        min="1"
                        max="32"
                        value={drawingWidth}
                        onChange={(event) =>
                          setDrawingWidth(Number(event.target.value))
                        }
                      />
                      <output>{drawingWidth}px</output>
                    </label>
                  </div>
                )}
                <button
                  data-gui-copy="copy0315"
                  type="button"
                  disabled={selectedBoard.pages.length === 1}
                  onClick={deletePage}
                >
                  <GuiCopy id="copy0315.0" />
                </button>
                <button
                  data-gui-copy="copy0316"
                  type="button"
                  className="global-project-board-fullscreen"
                  onClick={() => void toggleFullscreen()}
                >
                  {isFullscreen ? (
                    <GuiCopy id="copy0316.0" />
                  ) : (
                    <GuiCopy id="copy0316.1" />
                  )}
                </button>
              </div>
            </header>
            <div
              className="global-project-board-free-canvas"
              onClick={(event) => {
                if (event.target === event.currentTarget)
                  setSelectedBlockId(null);
              }}
              onDragOver={(event) => event.preventDefault()}
              onDoubleClick={(event) => {
                if (event.target !== event.currentTarget) return;
                const rect = event.currentTarget.getBoundingClientRect();
                const { x, y } = boardDropPosition(
                  { x: event.clientX, y: event.clientY },
                  { x: rect.left, y: rect.top },
                  { x: 0, y: 0 },
                );
                addBlock("text", "", x, y);
              }}
              onDrop={(event) => {
                event.preventDefault();
                const rect = event.currentTarget.getBoundingClientRect();
                const blockId =
                  event.dataTransfer.getData("text/x-board-block");
                const grab =
                  dragRef.current?.id === blockId
                    ? dragRef.current
                    : { x: 0, y: 0 };
                const { x, y } = boardDropPosition(
                  { x: event.clientX, y: event.clientY },
                  { x: rect.left, y: rect.top },
                  grab,
                );
                dragRef.current = null;
                if (blockId) updateBlock(blockId, { x, y });
                else {
                  const file = Array.from(event.dataTransfer.files)[0];
                  if (file) readImage(file, x, y);
                }
              }}
            >
              <svg
                className={`global-project-board-drawing${drawing ? " active" : ""}`}
                width="6000"
                height="6000"
                aria-label="Dessin du board"
                onPointerDown={beginStroke}
                onPointerMove={continueStroke}
                onPointerUp={(event) => endStroke(event)}
                onPointerCancel={(event) => endStroke(event, true)}
                onLostPointerCapture={(event) => endStroke(event, true)}
              >
                {[
                  ...(selectedPage.strokes || []),
                  ...(strokePreview ? [strokePreview] : []),
                ].map((stroke) =>
                  stroke.points.length === 1 ? (
                    <circle
                      key={stroke.id}
                      cx={stroke.points[0].x}
                      cy={stroke.points[0].y}
                      r={stroke.width / 2}
                      fill={stroke.color}
                    />
                  ) : (
                    <polyline
                      key={stroke.id}
                      points={stroke.points
                        .map((point) => `${point.x},${point.y}`)
                        .join(" ")}
                      fill="none"
                      stroke={stroke.color}
                      strokeWidth={stroke.width}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ),
                )}
              </svg>
              {selectedPage.blocks.map((block, index) => (
                <section
                  className={`global-project-board-block ${block.type}${selectedBlockId === block.id ? " selected" : ""}`}
                  key={block.id}
                  draggable
                  style={{
                    left: block.x ?? 80,
                    top: block.y ?? 80,
                    width: block.width || 260,
                  }}
                  onClick={(event) => {
                    event.stopPropagation();
                    setSelectedBlockId(block.id);
                  }}
                  onDragStart={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    dragRef.current = {
                      id: block.id,
                      x: event.clientX - rect.left,
                      y: event.clientY - rect.top,
                    };
                    event.dataTransfer.setData("text/x-board-block", block.id);
                  }}
                  onDragEnd={() => {
                    dragRef.current = null;
                  }}
                  onDragOver={(event) => event.preventDefault()}
                >
                  <nav>
                    <button
                      data-gui-copy="copy0317"
                      type="button"
                      draggable={false}
                      onClick={() =>
                        updateBlock(block.id, {
                          width: Math.min(520, (block.width || 260) + 40),
                        })
                      }
                      aria-label="Élargir"
                    >
                      <GuiCopy id="copy0317.0" />
                    </button>
                    <button
                      data-gui-copy="copy0318"
                      type="button"
                      draggable={false}
                      onClick={() => removeBlock(block.id)}
                      aria-label="Supprimer le bloc"
                    >
                      <GuiCopy id="copy0318.0" />
                    </button>
                  </nav>
                  {block.type === "text" ? (
                    <textarea
                      value={block.content}
                      rows={5}
                      maxLength={12000}
                      placeholder="Écrivez ici…"
                      onChange={(event) =>
                        updateBlock(block.id, { content: event.target.value })
                      }
                    />
                  ) : (
                    <>
                      <img
                        src={block.content}
                        alt={block.caption || "Image du board"}
                        draggable={false}
                      />
                      <input
                        value={block.caption || ""}
                        maxLength={180}
                        placeholder="Description de l’image"
                        onChange={(event) =>
                          updateBlock(block.id, { caption: event.target.value })
                        }
                      />
                    </>
                  )}
                </section>
              ))}
              {!selectedPage.blocks.length && (
                <button
                  data-gui-copy="copy0319"
                  type="button"
                  className="global-project-board-add-block"
                  onClick={() => addBlock("text")}
                >
                  <GuiCopy id="copy0319.0" />
                </button>
              )}
            </div>
          </article>
        </div>
      )}
      {createOpen && (
        <div
          className="global-project-submodal-backdrop"
          onMouseDown={() => setCreateOpen(false)}
        >
          <section
            className="global-project-submodal global-project-board-create"
            role="dialog"
            aria-modal="true"
            aria-label="Créer un board"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header>
              <div>
                <span data-gui-copy="copy0320">
                  <GuiCopy id="copy0320.0" />
                </span>
                <h3 data-gui-copy="copy0321">
                  <GuiCopy id="copy0321.0" />
                </h3>
              </div>
              <button
                data-gui-copy="copy0322"
                type="button"
                aria-label="Fermer"
                onClick={() => setCreateOpen(false)}
              >
                <GuiCopy id="copy0322.0" />
              </button>
            </header>
            <label data-gui-copy="copy1275">
              <GuiCopy id="copy1275.0" />
              <input
                autoFocus
                value={name}
                maxLength={120}
                placeholder="Ex. Étude du produit"
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label data-gui-copy="copy1276">
              <GuiCopy id="copy1276.0" />
              <textarea
                value={summary}
                rows={4}
                maxLength={500}
                placeholder="Présentez brièvement l’objectif du board."
                onChange={(event) => setSummary(event.target.value)}
              />
            </label>
            <footer>
              <button
                data-gui-copy="copy0323"
                type="button"
                onClick={() => setCreateOpen(false)}
              >
                <GuiCopy id="copy0323.0" />
              </button>
              <button
                data-gui-copy="copy0324"
                type="button"
                className="primary"
                disabled={!name.trim()}
                onClick={createBoard}
              >
                <GuiCopy id="copy0324.0" />
              </button>
            </footer>
          </section>
        </div>
      )}
    </section>
  );
}

function GlobalProjectToolbox({
  project,
  projectId,
  currentUserId,
  tabs,
  canManage,
  canModify,
  canMove,
  canDelete,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
  onMoveNote,
}: {
  project: GlobalProject;
  projectId: string;
  currentUserId: string;
  tabs: string[];
  canManage: boolean;
  canModify: boolean;
  canMove: boolean;
  canDelete: boolean;
  onCreateNote: MvpSharedProps["onCreateGlobalNote"];
  onUpdateNote: MvpSharedProps["onUpdateGlobalNote"];
  onDeleteNote: MvpSharedProps["onDeleteGlobalNote"];
  onMoveNote: MvpSharedProps["onMoveGlobalNote"];
}) {
  const [tool, setTool] = useState<"Checklist" | "Board" | "Bloc Note" | null>(
    null,
  );
  const [readOnly, setReadOnly] = useState(false);
  useEffect(
    () =>
      setReadOnly(
        ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname),
      ),
    [],
  );
  const [noteTitle, setNoteTitle] = useState("");
  const [noteSubject, setNoteSubject] = useState("");
  const [noteDescription, setNoteDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const saveNote = async () => {
    if (!noteTitle.trim()) return;
    setSaving(true);
    try {
      if (
        await onCreateNote({
          projectId,
          title: noteTitle.trim(),
          subject: noteSubject.trim(),
          description: noteDescription.trim(),
        })
      ) {
        setNoteTitle("");
        setNoteSubject("");
        setNoteDescription("");
      }
    } finally {
      setSaving(false);
    }
  };
  if (tool === "Checklist")
    return (
      <section className="global-project-toolbox">
        <header>
          <button
            data-gui-copy="copy0325"
            type="button"
            className="global-project-tool-back"
            onClick={() => setTool(null)}
          >
            <GuiCopy id="copy0325.0" />
          </button>
        </header>
        <MyPersonalChecklists
          projectId={projectId}
          readOnly={readOnly}
          showLegacy
          canCreate={canManage}
          canModify={canModify}
          canDelete={canDelete}
        />
      </section>
    );
  if (tool === "Board")
    return (
      <section className="global-project-toolbox">
        <header>
          <button
            data-gui-copy="copy0326"
            type="button"
            className="global-project-tool-back"
            onClick={() => setTool(null)}
          >
            <GuiCopy id="copy0326.0" />
          </button>
        </header>
        <GlobalProjectBoard projectId={projectId} />
      </section>
    );
  if (tool === "Bloc Note")
    return (
      <section className="global-project-toolbox global-project-note-tool">
        <header>
          <button
            data-gui-copy="copy0327"
            type="button"
            className="global-project-tool-back"
            onClick={() => setTool(null)}
          >
            <GuiCopy id="copy0327.0" />
          </button>
          <div>
            <span data-gui-copy="copy0328">
              <GuiCopy id="copy0328.0" />
            </span>
            <h3 data-gui-copy="copy0329">
              <GuiCopy id="copy0329.0" />
            </h3>
          </div>
        </header>
        <ProjectNotebooks
          projectId={projectId}
          currentUserId={currentUserId}
          readOnly={readOnly}
          canCreate={canManage}
          canModify={canModify}
          canDelete={canDelete}
        />
        <h3 data-gui-copy="copy0330">
          <GuiCopy id="copy0330.0" />
        </h3>
        {canManage && (
          <div className="global-project-tool-note-form">
            <input
              value={noteTitle}
              maxLength={160}
              placeholder="Titre de la note"
              onChange={(event) => setNoteTitle(event.target.value)}
            />
            <input
              value={noteSubject}
              maxLength={160}
              placeholder="Sujet"
              onChange={(event) => setNoteSubject(event.target.value)}
            />
            <textarea
              value={noteDescription}
              rows={3}
              maxLength={3000}
              placeholder="Description"
              onChange={(event) => setNoteDescription(event.target.value)}
            />
            <button
              data-gui-copy="copy0331"
              type="button"
              className="primary"
              disabled={saving || !noteTitle.trim()}
              onClick={() => void saveNote()}
            >
              {saving ? (
                <GuiCopy id="copy0331.0" />
              ) : (
                <GuiCopy id="copy0331.1" />
              )}
            </button>
          </div>
        )}
        {project.notes?.length ? (
          <div className="global-project-note-grid">
            {project.notes.map((note) => (
              <article className="global-project-note-card" key={note.id}>
                <GlobalNoteCard note={note} projectLabel={project.title} />
                <label data-gui-copy="copy1277">
                  <GuiCopy id="copy1277.0" />
                  <select
                    value={note.status || "todo"}
                    disabled={!canModify}
                    onChange={(event) =>
                      void onUpdateNote(
                        projectId,
                        note.id,
                        event.target.value as
                          | "todo"
                          | "in_progress"
                          | "treated",
                      )
                    }
                  >
                    <option value="todo">À traiter</option>
                    <option value="in_progress">En cours</option>
                    <option value="treated">Traité</option>
                  </select>
                </label>
                <GlobalItemMenu
                  label={note.title}
                  canMove={canMove}
                  canDelete={canDelete}
                  onMove={() => {}}
                  onDelete={() => void onDeleteNote(projectId, note.id)}
                />
              </article>
            ))}
          </div>
        ) : (
          <p data-gui-copy="copy0332" className="global-project-overview-empty">
            <GuiCopy id="copy0332.0" />
          </p>
        )}
      </section>
    );
  return (
    <section className="global-project-toolbox">
      <header>
        <div>
          <span data-gui-copy="copy0333">
            <GuiCopy id="copy0333.0" />
          </span>
          <h3 data-gui-copy="copy0334">
            <GuiCopy id="copy0334.0" />
          </h3>
        </div>
      </header>
      <div className="global-project-tool-grid">
        <button
          type="button"
          className="global-project-tool-square"
          onClick={() => setTool("Checklist")}
        >
          <i data-gui-copy="copy0335">
            <GuiCopy id="copy0335.0" />
          </i>
          <strong data-gui-copy="copy0336">
            <GuiCopy id="copy0336.0" />
          </strong>
          <small data-gui-copy="copy0337">
            <GuiCopy id="copy0337.0" />
          </small>
          <b data-gui-copy="copy0338">
            <GuiCopy id="copy0338.0" />
          </b>
        </button>
        <button
          type="button"
          className="global-project-tool-square"
          onClick={() => setTool("Board")}
        >
          <i data-gui-copy="copy0339">
            <GuiCopy id="copy0339.0" />
          </i>
          <strong data-gui-copy="copy0340">
            <GuiCopy id="copy0340.0" />
          </strong>
          <small data-gui-copy="copy0341">
            <GuiCopy id="copy0341.0" />
          </small>
          <b data-gui-copy="copy0342">
            <GuiCopy id="copy0342.0" />
          </b>
        </button>
        <button
          type="button"
          className="global-project-tool-square"
          onClick={() => setTool("Bloc Note")}
        >
          <i data-gui-copy="copy0343">
            <GuiCopy id="copy0343.0" />
          </i>
          <strong data-gui-copy="copy0344">
            <GuiCopy id="copy0344.0" />
          </strong>
          <small data-gui-copy="copy0345">
            <GuiCopy id="copy0345.0" />
          </small>
          <b data-gui-copy="copy0346">
            <GuiCopy id="copy0346.0" />
          </b>
        </button>
      </div>
    </section>
  );
}

function GlobalProjectChecklist({
  projectId,
  location,
  tabs,
  activeTabOnly = false,
}: {
  projectId: string;
  location: string;
  tabs: string[];
  activeTabOnly?: boolean;
}) {
  const storageKey = `eureka-project-checklists:${projectId}`;
  const draftStorageKey = `eureka-project-checklist-draft:${projectId}`;
  const [checklists, setChecklists] = useState<GlobalProjectChecklist[]>([]);
  const [name, setName] = useState("");
  const [draft, setDraft] = useState<GlobalProjectChecklistItem[]>([]);
  const [placement, setPlacement] = useState(
    location === "Boîte à outils" ? location : location,
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(storageKey);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) setChecklists(parsed);
      }
      const storedDraft = window.localStorage.getItem(draftStorageKey);
      if (storedDraft) {
        const parsed = JSON.parse(storedDraft);
        if (parsed && typeof parsed === "object") {
          setName(parsed.name || "");
          setDraft(Array.isArray(parsed.items) ? parsed.items : []);
          setPlacement(parsed.location || location);
          setEditingId(parsed.editingId || null);
        }
      }
    } catch {}
    setHydrated(true);
  }, [storageKey, draftStorageKey, location]);

  useEffect(() => {
    if (hydrated)
      window.localStorage.setItem(storageKey, JSON.stringify(checklists));
  }, [hydrated, checklists, storageKey]);
  useEffect(() => {
    if (hydrated)
      window.localStorage.setItem(
        draftStorageKey,
        JSON.stringify({ name, items: draft, location: placement, editingId }),
      );
  }, [hydrated, name, draft, placement, editingId, draftStorageKey]);

  const visible = checklists.filter(
    (checklist) => checklist.location === location,
  );
  const allValidated =
    name.trim().length > 0 &&
    draft.length > 0 &&
    draft.every((item) => item.done && item.label.trim());
  const openNew = () => {
    if (draft.length && editingId === null) {
      setOpen(true);
      return;
    }
    setEditingId(null);
    setName("");
    setDraft([{ id: `line-${Date.now()}`, label: "", done: false }]);
    setPlacement(location === "Boîte à outils" ? location : location);
    setOpen(true);
  };
  const openEdit = (checklist: GlobalProjectChecklist) => {
    if (editingId === checklist.id && draft.length) {
      setOpen(true);
      return;
    }
    setEditingId(checklist.id);
    setName(checklist.name);
    setDraft(checklist.items.map((item) => ({ ...item, done: false })));
    setPlacement(checklist.location);
    setOpen(true);
  };
  const addDraftLine = () =>
    setDraft((current) => [
      ...current,
      { id: `line-${Date.now()}`, label: "", done: false },
    ]);
  const removeDraftLine = (id: string) =>
    setDraft((current) => current.filter((item) => item.id !== id));
  const validateDraftLine = (id: string) =>
    setDraft((current) =>
      current.map((item) =>
        item.id === id && item.label.trim() ? { ...item, done: true } : item,
      ),
    );
  const cancelChecklist = () => {
    setName("");
    setDraft([]);
    setPlacement(location === "Boîte à outils" ? location : location);
    setEditingId(null);
    window.localStorage.removeItem(draftStorageKey);
    setOpen(false);
  };
  const validateChecklist = () => {
    if (!allValidated) return;
    const saved: GlobalProjectChecklist = {
      id: editingId || `checklist-${Date.now()}`,
      name: name.trim(),
      location: placement,
      items: draft.map((item) => ({ ...item, done: false })),
    };
    setChecklists((current) =>
      editingId
        ? current.map((checklist) =>
            checklist.id === editingId ? saved : checklist,
          )
        : [...current, saved],
    );
    setName("");
    setDraft([]);
    setEditingId(null);
    setPlacement(location);
    window.localStorage.removeItem(draftStorageKey);
    setOpen(false);
  };
  const deleteChecklist = (id: string) =>
    setChecklists((current) =>
      current.filter((checklist) => checklist.id !== id),
    );

  return (
    <>
      {location === "Boîte à outils" && (
        <section className="global-project-toolbox">
          <header>
            <div>
              <span data-gui-copy="copy0347">
                <GuiCopy id="copy0347.0" />
              </span>
              <h3 data-gui-copy="copy0348">
                <GuiCopy id="copy0348.0" />
              </h3>
            </div>
            <button
              data-gui-copy="copy0349"
              type="button"
              className="primary"
              onClick={openNew}
            >
              <GuiCopy id="copy0349.0" />
            </button>
          </header>
          {checklists.length ? (
            <div className="global-project-checklist-card-grid">
              {checklists.map((checklist) => {
                const completed = checklist.items.filter(
                  (item) => item.done,
                ).length;
                const progress = checklist.items.length
                  ? Math.round((completed / checklist.items.length) * 100)
                  : 0;
                return (
                  <article
                    className="global-project-checklist-card"
                    key={checklist.id}
                  >
                    <button
                      type="button"
                      className="global-project-checklist-card-open"
                      onClick={() => openEdit(checklist)}
                    >
                      <i data-gui-copy="copy0350">
                        <GuiCopy id="copy0350.0" />
                      </i>
                      <span>
                        <small>CHECKLIST · {checklist.location}</small>
                        <strong>{checklist.name}</strong>
                        <em>
                          {completed}/{checklist.items.length} validées
                        </em>
                      </span>
                    </button>
                    <details className="global-item-actions">
                      <summary
                        data-gui-copy="copy0351"
                        aria-label={`Actions pour ${checklist.name}`}
                        title="Actions"
                      >
                        <GuiCopy id="copy0351.0" />
                      </summary>
                      <div>
                        <button
                          data-gui-copy="copy0352"
                          type="button"
                          onClick={() => openEdit(checklist)}
                        >
                          <GuiCopy id="copy0352.0" />
                        </button>
                        <button
                          data-gui-copy="copy0353"
                          type="button"
                          onClick={() => deleteChecklist(checklist.id)}
                        >
                          <GuiCopy id="copy0353.0" />
                        </button>
                      </div>
                    </details>
                    <div className="global-project-checklist-progress">
                      <span style={{ width: `${progress}%` }}></span>
                    </div>
                    <div className="global-project-checklist-saved">
                      {checklist.items.map((item) => (
                        <label
                          key={item.id}
                          className={item.done ? "done" : ""}
                        >
                          <input
                            type="checkbox"
                            checked={item.done}
                            onChange={(event) =>
                              setChecklists((current) =>
                                current.map((line) =>
                                  line.id === checklist.id
                                    ? {
                                        ...line,
                                        items: line.items.map((saved) =>
                                          saved.id === item.id
                                            ? {
                                                ...saved,
                                                done: event.target.checked,
                                              }
                                            : saved,
                                        ),
                                      }
                                    : line,
                                ),
                              )
                            }
                          />
                          <span>{item.label}</span>
                        </label>
                      ))}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <p
              data-gui-copy="copy0354"
              className="global-project-overview-empty"
            >
              <GuiCopy id="copy0354.0" />
            </p>
          )}
        </section>
      )}
      {location !== "Boîte à outils" && visible.length > 0 && (
        <section className="global-project-checklists-at-location">
          {visible.map((checklist) => {
            const completed = checklist.items.filter(
              (item) => item.done,
            ).length;
            const progress = checklist.items.length
              ? Math.round((completed / checklist.items.length) * 100)
              : 0;
            return (
              <article
                className="global-project-checklist-card"
                key={checklist.id}
              >
                <button
                  type="button"
                  className="global-project-checklist-card-open"
                  onClick={() => openEdit(checklist)}
                >
                  <i data-gui-copy="copy0355">
                    <GuiCopy id="copy0355.0" />
                  </i>
                  <span>
                    <small data-gui-copy="copy0356">
                      <GuiCopy id="copy0356.0" />
                    </small>
                    <strong>{checklist.name}</strong>
                    <em>
                      {completed}/{checklist.items.length} validées
                    </em>
                  </span>
                </button>
                <details className="global-item-actions">
                  <summary
                    data-gui-copy="copy0357"
                    aria-label={`Actions pour ${checklist.name}`}
                    title="Actions"
                  >
                    <GuiCopy id="copy0357.0" />
                  </summary>
                  <div>
                    <button
                      data-gui-copy="copy0358"
                      type="button"
                      onClick={() => openEdit(checklist)}
                    >
                      <GuiCopy id="copy0358.0" />
                    </button>
                    <button
                      data-gui-copy="copy0359"
                      type="button"
                      onClick={() => deleteChecklist(checklist.id)}
                    >
                      <GuiCopy id="copy0359.0" />
                    </button>
                  </div>
                </details>
                <div className="global-project-checklist-progress">
                  <span style={{ width: `${progress}%` }}></span>
                </div>
                <div className="global-project-checklist-saved">
                  {checklist.items.map((item) => (
                    <label key={item.id} className={item.done ? "done" : ""}>
                      <input
                        type="checkbox"
                        checked={item.done}
                        onChange={(event) =>
                          setChecklists((current) =>
                            current.map((line) =>
                              line.id === checklist.id
                                ? {
                                    ...line,
                                    items: line.items.map((saved) =>
                                      saved.id === item.id
                                        ? {
                                            ...saved,
                                            done: event.target.checked,
                                          }
                                        : saved,
                                    ),
                                  }
                                : line,
                            ),
                          )
                        }
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>
              </article>
            );
          })}
        </section>
      )}
      {open && (
        <div
          className="global-project-submodal-backdrop"
          onMouseDown={() => setOpen(false)}
        >
          <section
            className="global-project-checklist-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Checklist du projet"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header>
              <div>
                <span data-gui-copy="copy0360">
                  <GuiCopy id="copy0360.0" />
                </span>
                <h3 data-gui-copy="copy0361">
                  {editingId ? (
                    <GuiCopy id="copy0361.0" />
                  ) : (
                    <GuiCopy id="copy0361.1" />
                  )}
                </h3>
              </div>
              <button
                data-gui-copy="copy0362"
                type="button"
                aria-label="Fermer"
                onClick={() => setOpen(false)}
              >
                <GuiCopy id="copy0362.0" />
              </button>
            </header>
            <div className="global-project-checklist-draft">
              <label
                data-gui-copy="copy1278"
                className="global-project-checklist-name"
              >
                <GuiCopy id="copy1278.0" />
                <input
                  autoFocus
                  value={name}
                  maxLength={120}
                  placeholder="Ex. Contrôle qualité"
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <label
                data-gui-copy="copy1279"
                className="global-project-checklist-placement"
              >
                <GuiCopy id="copy1279.0" />
                <select
                  value={placement}
                  onChange={(event) => setPlacement(event.target.value)}
                >
                  {tabs.map((tab) => (
                    <option key={tab} value={tab}>
                      {tab}
                    </option>
                  ))}
                </select>
              </label>
              {draft.map((item, index) => (
                <div
                  className={`global-project-checklist-line${item.done ? " validated" : ""}`}
                  key={item.id}
                >
                  <small>{String(index + 1).padStart(2, "0")}</small>
                  <input
                    value={item.label}
                    maxLength={180}
                    placeholder={`Nouvelle ligne ${index + 1}`}
                    onChange={(event) =>
                      setDraft((current) =>
                        current.map((line) =>
                          line.id === item.id
                            ? {
                                ...line,
                                label: event.target.value,
                                done: false,
                              }
                            : line,
                        ),
                      )
                    }
                  />
                  <button
                    data-gui-copy="copy0363"
                    type="button"
                    disabled={!item.label.trim()}
                    className={item.done ? "validated" : ""}
                    onClick={() => validateDraftLine(item.id)}
                  >
                    {item.done ? (
                      <GuiCopy id="copy0363.0" />
                    ) : (
                      <GuiCopy id="copy0363.1" />
                    )}
                  </button>
                  <button
                    data-gui-copy="copy0364"
                    type="button"
                    className="global-project-checklist-remove"
                    aria-label={`Supprimer la ligne ${index + 1}`}
                    onClick={() => removeDraftLine(item.id)}
                  >
                    <GuiCopy id="copy0364.0" />
                  </button>
                </div>
              ))}
              <button
                data-gui-copy="copy0365"
                type="button"
                className="global-project-checklist-add"
                onClick={addDraftLine}
              >
                <GuiCopy id="copy0365.0" />
              </button>
            </div>
            <footer>
              <button
                data-gui-copy="copy0366"
                type="button"
                onClick={cancelChecklist}
              >
                <GuiCopy id="copy0366.0" />
              </button>
              <button
                data-gui-copy="copy0367"
                type="button"
                className="primary"
                disabled={!allValidated}
                onClick={validateChecklist}
              >
                <GuiCopy id="copy0367.0" />
              </button>
            </footer>
          </section>
        </div>
      )}
    </>
  );
}

function GlobalProjectDetailModal({
  project,
  allProjects,
  currentUserId,
  isGlobalAdmin,
  tabs,
  activeTab,
  onTabChange,
  onClose,
  onAccept,
  onCreateMilestone,
  onCreateNote,
  onCreateTask,
  onCreateTaskSubject,
  onClaimTask,
  onUpdateTask,
  onDeleteTask,
  onUpdatePermissions,
  availableParticipants,
  onInviteParticipants,
  onUpdateNote,
  onMoveNote,
  onDeleteNote,
  onMoveTask,
  onMoveTaskSubject,
  onDeleteTaskSubject,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onUploadDocument,
  onMoveDocument,
  onDeleteDocument,
  onCreateSession,
  onUpdateSession,
  onSaveSessionReport,
  onUploadSessionDocument,
  onCreateTimeEntry,
  onAddTaskComment,
  onUploadTaskDocument,
  onSaveSpecification,
  onSetSpecificationLock,
  globalTypography,
  onUpdateTypography,
}: {
  project: GlobalProject;
  allProjects: GlobalProject[];
  currentUserId: string;
  isGlobalAdmin: boolean;
  tabs: string[];
  activeTab: string;
  onTabChange: (tab: string) => void;
  onClose: () => void;
  onAccept: () => Promise<boolean>;
  onCreateMilestone: MvpSharedProps["onCreateGlobalMilestone"];
  onCreateNote: MvpSharedProps["onCreateGlobalNote"];
  onCreateTask: MvpSharedProps["onCreateGlobalTask"];
  onCreateTaskSubject: MvpSharedProps["onCreateGlobalTaskSubject"];
  onClaimTask: MvpSharedProps["onClaimGlobalTask"];
  onUpdateTask: MvpSharedProps["onUpdateGlobalTask"];
  onDeleteTask: MvpSharedProps["onDeleteGlobalTask"];
  onUpdatePermissions: MvpSharedProps["onUpdateGlobalPermissions"];
  availableParticipants: PlatformUser[];
  onInviteParticipants: MvpSharedProps["onInviteGlobalExampleParticipants"];
  onUpdateNote: MvpSharedProps["onUpdateGlobalNote"];
  onMoveNote: MvpSharedProps["onMoveGlobalNote"];
  onDeleteNote: MvpSharedProps["onDeleteGlobalNote"];
  onMoveTaskSubject: MvpSharedProps["onMoveGlobalTaskSubject"];
  onDeleteTaskSubject: MvpSharedProps["onDeleteGlobalTaskSubject"];
  onCreateFolder: MvpSharedProps["onCreateGlobalFolder"];
  onRenameFolder: MvpSharedProps["onRenameGlobalFolder"];
  onDeleteFolder: MvpSharedProps["onDeleteGlobalFolder"];
  onUploadDocument: MvpSharedProps["onUploadGlobalDocument"];
  onMoveDocument: MvpSharedProps["onMoveGlobalDocument"];
  onDeleteDocument: MvpSharedProps["onDeleteGlobalDocument"];
  onCreateSession: MvpSharedProps["onCreateGlobalSession"];
  onUpdateSession: MvpSharedProps["onUpdateGlobalSession"];
  onSaveSessionReport: MvpSharedProps["onSaveGlobalSessionReport"];
  onUploadSessionDocument: MvpSharedProps["onUploadGlobalSessionDocument"];
  onCreateTimeEntry: MvpSharedProps["onCreateGlobalTimeEntry"];
  onAddTaskComment: MvpSharedProps["onAddGlobalTaskComment"];
  onUploadTaskDocument: MvpSharedProps["onUploadGlobalTaskDocument"];
  onSaveSpecification: MvpSharedProps["onSaveGlobalSpecification"];
  onSetSpecificationLock: MvpSharedProps["onSetGlobalSpecificationLock"];
  onMoveTask: MvpSharedProps["onMoveGlobalTask"];
  globalTypography: GlobalTypography;
  onUpdateTypography: MvpSharedProps["onUpdateGlobalTypography"];
}) {
  const [currentTime, setCurrentTime] = useState(0);
  useEffect(() => {
    const timeout = window.setTimeout(() => setCurrentTime(Date.now()), 0);
    const interval = window.setInterval(
      () => setCurrentTime(Date.now()),
      60_000,
    );
    return () => {
      window.clearTimeout(timeout);
      window.clearInterval(interval);
    };
  }, []);
  const [participantsOpen, setParticipantsOpen] = useState(false);
  const [selectedParticipantId, setSelectedParticipantId] = useState<
    string | null
  >(null);
  const [inviteParticipantId, setInviteParticipantId] = useState("");
  const [invitingParticipant, setInvitingParticipant] = useState(false);
  const [moveRequest, setMoveRequest] = useState<GlobalMoveRequest | null>(
    null,
  );
  const [milestoneOpen, setMilestoneOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [subjectOpen, setSubjectOpen] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selectedSubjectName, setSelectedSubjectName] = useState<string | null>(
    null,
  );
  const [saving, setSaving] = useState(false);
  const [milestoneTitle, setMilestoneTitle] = useState("");
  const [milestoneDueAt, setMilestoneDueAt] = useState("");
  const [noteTitle, setNoteTitle] = useState("");
  const [noteSubject, setNoteSubject] = useState("");
  const [noteDescription, setNoteDescription] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskSubject, setTaskSubject] = useState("");
  const [taskPriority, setTaskPriority] =
    useState<GlobalProjectTaskPriority>("normal");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskDueAt, setTaskDueAt] = useState("");
  const [taskAssigneeId, setTaskAssigneeId] = useState("");
  const [newSubjectName, setNewSubjectName] = useState("");
  const [organizationMode, setOrganizationMode] = useState(false);
  const [noteFilter, setNoteFilter] = useState<
    "Tous" | "À traiter" | "En cours" | "Traités"
  >("Tous");
  const [taskFilter, setTaskFilter] = useState<
    "Tous" | "À traiter" | "En cours" | "Traités"
  >("Tous");
  const [sessionOpen, setSessionOpen] = useState(false);
  const [sessionTitle, setSessionTitle] = useState("");
  const [sessionObjective, setSessionObjective] = useState("");
  const [sessionDate, setSessionDate] = useState("");
  const [sessionType, setSessionType] = useState<"session" | "milestone">(
    "session",
  );
  const [sessionParticipantIds, setSessionParticipantIds] = useState<string[]>(
    [],
  );
  const [sessionFeedback, setSessionFeedback] = useState("");
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    null,
  );
  const [selectedSessionTab, setSelectedSessionTab] = useState("Documents");
  const sessionTrackRef = useRef<HTMLDivElement>(null);
  const nextSessionCardRef = useRef<HTMLElement>(null);
  const [sessionReportDraft, setSessionReportDraft] =
    useState<GlobalProjectSessionReport>({
      ...emptyGlobalProjectSessionReport,
    });
  const [sessionReportSaving, setSessionReportSaving] = useState(false);
  const [sessionDocumentSaving, setSessionDocumentSaving] = useState(false);
  const [sessionStatusSaving, setSessionStatusSaving] = useState(false);
  const [sessionDetailFeedback, setSessionDetailFeedback] = useState("");
  const [specification, setSpecification] = useState<Record<string, string>>(
    () =>
      project.specification?.content || {
        projectName: project.title,
        version: "1.0",
      },
  );
  const [specificationSaving, setSpecificationSaving] = useState(false);
  const [typographyDraft, setTypographyDraft] =
    useState<GlobalTypography>(globalTypography);
  const [typographySaving, setTypographySaving] = useState(false);
  const canManage =
    project.status !== "archived" &&
    (isGlobalAdmin ||
      project.createdBy === currentUserId ||
      project.myStatus === "accepted");
  const participantPermission = project.permissions?.find(
    (permission) => permission.userId === currentUserId,
  );
  const canModify =
    project.status !== "archived" &&
    (isGlobalAdmin ||
      project.createdBy === currentUserId ||
      participantPermission?.canModify === true);
  const canDelete =
    project.status !== "archived" &&
    (isGlobalAdmin ||
      project.createdBy === currentUserId ||
      participantPermission?.canDelete === true);
  const canMove =
    project.status !== "archived" &&
    (isGlobalAdmin ||
      project.createdBy === currentUserId ||
      participantPermission?.canMove === true);
  const canImport =
    project.status !== "archived" &&
    (isGlobalAdmin ||
      project.createdBy === currentUserId ||
      participantPermission?.canImport === true);
  const canExport =
    isGlobalAdmin ||
    project.createdBy === currentUserId ||
    participantPermission?.canExport === true;
  const canLockSpecification =
    isGlobalAdmin || project.createdBy === currentUserId;
  const specificationLocked = project.specification?.locked === true;
  const acceptedParticipants = project.participants.filter(
    (person) => person.status === "accepted",
  );
  const formatDate = (date?: string) =>
    date
      ? new Date(`${date}T00:00:00`).toLocaleDateString("fr-CH")
      : "Sans échéance";
  const getTaskSubject = (task: GlobalProjectTask) =>
    task.subject?.trim() || "Général";
  const taskSubjects = [
    ...new Map(
      [
        ...project.tasks.map((task) => ({
          id: getTaskSubject(task),
          name: getTaskSubject(task),
        })),
        ...project.taskSubjects,
      ].map((subject) => [subject.name.toLocaleLowerCase("fr"), subject]),
    ).values(),
  ];
  const selectedSubject =
    taskSubjects.find(
      (subject) =>
        subject.name.toLocaleLowerCase("fr") ===
        selectedSubjectName?.toLocaleLowerCase("fr"),
    ) || null;
  const selectedSubjectTasks = selectedSubject
    ? project.tasks.filter(
        (task) =>
          getTaskSubject(task).toLocaleLowerCase("fr") ===
            selectedSubject.name.toLocaleLowerCase("fr") &&
          (taskFilter === "Tous" ||
            (taskFilter === "À traiter" && task.status === "todo") ||
            (taskFilter === "En cours" && task.status === "in_progress") ||
            (taskFilter === "Traités" && task.status === "done")),
      )
    : [];
  const selectedTask =
    project.tasks.find((task) => task.id === selectedTaskId) || null;
  const selectedSession =
    (project.sessions || []).find(
      (session) => session.id === selectedSessionId,
    ) || null;
  const projectNow = currentTime || Date.parse(project.createdAt);
  const canEditSessionReport =
    canModify &&
    project.status !== "archived" &&
    (!selectedSession?.reportStatus ||
      selectedSession.reportStatus === "draft");
  const canValidateSessionReport =
    (isGlobalAdmin || project.createdBy === currentUserId) &&
    project.status !== "archived" &&
    selectedSession?.reportStatus === "submitted";
  useEffect(() => {
    if (!selectedSession) return;
    setSessionReportDraft({
      ...emptyGlobalProjectSessionReport,
      ...selectedSession.report,
    });
    setSelectedSessionTab("Documents");
    setSessionDetailFeedback("");
  }, [selectedSessionId, selectedSession]);
  const globalToday = new Date(projectNow);
  const globalTimelineStart = new Date(project.createdAt);
  const datedMilestones = project.milestones
    .flatMap((milestone) =>
      milestone.dueAt ? [new Date(`${milestone.dueAt}T12:00:00`)] : [],
    )
    .filter((date) => Number.isFinite(date.getTime()));
  const timelineEventDates = [
    ...datedMilestones,
    ...(project.sessions || [])
      .filter((session) => session.status !== "cancelled")
      .map((session) => new Date(session.scheduledAt)),
  ].filter((date) => Number.isFinite(date.getTime()));
  const globalTimelineHasScheduledEnd = timelineEventDates.some(
    (date) => date.getTime() > globalToday.getTime(),
  );
  const globalTimelineEnd = new Date(
    Math.max(
      globalTimelineStart.getTime(),
      globalToday.getTime(),
      ...timelineEventDates.map((date) => date.getTime()),
    ),
  );
  const globalTimelineDuration = Math.max(
    1,
    globalTimelineEnd.getTime() - globalTimelineStart.getTime(),
  );
  const globalTimelineProgress =
    project.status === "archived"
      ? 100
      : Math.max(
          0,
          Math.min(
            100,
            ((globalToday.getTime() - globalTimelineStart.getTime()) /
              globalTimelineDuration) *
              100,
          ),
        );
  const formatGlobalTimelineDate = (date: Date) =>
    date
      .toLocaleDateString("fr-CH", { day: "2-digit", month: "short" })
      .replace(".", "");
  const globalTimelineMilestones = project.milestones.flatMap((milestone) => {
    if (!milestone.dueAt) return [];
    const date = new Date(`${milestone.dueAt}T12:00:00`);
    if (!Number.isFinite(date.getTime())) return [];
    const position = Math.max(
      2,
      Math.min(
        98,
        ((date.getTime() - globalTimelineStart.getTime()) /
          globalTimelineDuration) *
          100,
      ),
    );
    return [{ ...milestone, date, position }];
  });
  const timelineLanes: number[][] = [];
  const timelineMarkerLanes = globalTimelineMilestones.map((milestone) => {
    let lane = timelineLanes.findIndex((positions) =>
      positions.every(
        (position) => Math.abs(position - milestone.position) >= 10,
      ),
    );
    if (lane === -1) {
      lane = timelineLanes.length;
      timelineLanes.push([]);
    }
    timelineLanes[lane].push(milestone.position);
    return lane;
  });
  const upcomingSessions = (project.sessions || [])
    .filter(
      (session) =>
        session.sessionType === "session" &&
        session.status === "planned" &&
        new Date(session.scheduledAt).getTime() >= projectNow,
    )
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const nextProjectSession = upcomingSessions[0] || null;
  const sessionCount = (project.sessions || []).length;
  useEffect(() => {
    const track = sessionTrackRef.current;
    const nextCard = nextSessionCardRef.current;
    if (activeTab === "Suivi" && track && nextCard)
      track.scrollLeft =
        nextCard.offsetLeft - track.clientWidth / 2 + nextCard.clientWidth / 2;
  }, [activeTab, nextProjectSession?.id, sessionCount]);
  const moveSessionCarousel = (direction: number) =>
    sessionTrackRef.current?.scrollBy({
      left: direction * 300,
      behavior: "smooth",
    });
  const priorityRank: Record<GlobalProjectTaskPriority, number> = {
    urgent: 0,
    high: 1,
    normal: 2,
    low: 3,
  };
  const priorityTasks = [...project.tasks]
    .filter((task) => task.status !== "done")
    .sort(
      (a, b) =>
        priorityRank[a.priority] - priorityRank[b.priority] ||
        (a.dueAt || "9999").localeCompare(b.dueAt || "9999"),
    )
    .slice(0, 3);
  const saveMilestone = async () => {
    setSaving(true);
    try {
      if (
        await onCreateMilestone(
          project.id,
          milestoneTitle.trim(),
          milestoneDueAt || undefined,
        )
      ) {
        setMilestoneOpen(false);
        setMilestoneTitle("");
        setMilestoneDueAt("");
      }
    } finally {
      setSaving(false);
    }
  };
  const saveProjectNote = async () => {
    setSaving(true);
    try {
      if (
        await onCreateNote({
          projectId: project.id,
          title: noteTitle.trim(),
          subject: noteSubject.trim(),
          description: noteDescription.trim(),
        })
      ) {
        setNoteOpen(false);
        setNoteTitle("");
        setNoteSubject("");
        setNoteDescription("");
      }
    } finally {
      setSaving(false);
    }
  };
  const saveTask = async () => {
    setSaving(true);
    try {
      if (
        await onCreateTask(project.id, {
          title: taskTitle.trim(),
          subject: taskSubject,
          description: taskDescription.trim(),
          priority: taskPriority,
          dueAt: taskDueAt || undefined,
          assigneeUserId: taskAssigneeId || undefined,
        })
      ) {
        setTaskOpen(false);
        setTaskTitle("");
        setTaskSubject("");
        setTaskPriority("normal");
        setTaskDescription("");
        setTaskDueAt("");
        setTaskAssigneeId("");
      }
    } finally {
      setSaving(false);
    }
  };
  const saveTaskSubject = async () => {
    setSaving(true);
    try {
      if (await onCreateTaskSubject(project.id, newSubjectName.trim())) {
        setSubjectOpen(false);
        setTaskSubject(newSubjectName.trim());
        setNewSubjectName("");
      }
    } finally {
      setSaving(false);
    }
  };
  const saveSpecification = async () => {
    setSpecificationSaving(true);
    try {
      await onSaveSpecification(project.id, specification);
    } finally {
      setSpecificationSaving(false);
    }
  };
  const toggleSpecificationLock = async () => {
    setSpecificationSaving(true);
    try {
      await onSetSpecificationLock(project.id, !specificationLocked);
    } finally {
      setSpecificationSaving(false);
    }
  };
  const saveTypography = async (settings: GlobalTypography) => {
    setTypographySaving(true);
    try {
      if (await onUpdateTypography(settings)) setTypographyDraft(settings);
    } finally {
      setTypographySaving(false);
    }
  };
  const moveItem = async (
    request: GlobalMoveRequest,
    destination: GlobalMoveDestination,
  ) => {
    if (
      request.kind === "task" &&
      request.sourceProjectId &&
      destination.subjectId
    )
      return onMoveTask(
        request.sourceProjectId,
        request.id,
        destination.projectId,
        destination.subjectId,
      );
    if (request.kind === "subject" && request.sourceProjectId)
      return onMoveTaskSubject(
        request.sourceProjectId,
        request.id,
        destination.projectId,
      );
    if (request.kind === "note")
      return onMoveNote(
        request.sourceProjectId,
        request.id,
        destination.projectId || undefined,
      );
    if (request.kind === "document" && request.sourceProjectId)
      return onMoveDocument(
        request.sourceProjectId,
        request.id,
        destination.projectId,
        destination.folderId,
      );
    return false;
  };
  const openNewTask = () => {
    setTaskSubject(selectedSubject?.name || "");
    setTaskOpen(true);
  };
  const saveSessionReport = async (
    status: "draft" | "submitted" | "validated",
  ) => {
    if (!selectedSession) return;
    setSessionReportSaving(true);
    setSessionDetailFeedback("");
    try {
      const report =
        status === "validated"
          ? selectedSession.report || emptyGlobalProjectSessionReport
          : sessionReportDraft;
      const saved = await onSaveSessionReport(
        project.id,
        selectedSession.id,
        report,
        status,
      );
      if (!saved)
        setSessionDetailFeedback("Le compte rendu n’a pas pu être enregistré.");
      else if (status === "draft")
        setSessionDetailFeedback("Brouillon enregistré.");
    } catch (error) {
      setSessionDetailFeedback(
        error instanceof Error
          ? error.message
          : "Le compte rendu n’a pas pu être enregistré.",
      );
    } finally {
      setSessionReportSaving(false);
    }
  };
  const uploadSessionDocument = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || !selectedSession) return;
    setSessionDocumentSaving(true);
    setSessionDetailFeedback("");
    try {
      if (
        !(await onUploadSessionDocument(project.id, selectedSession.id, file))
      )
        setSessionDetailFeedback("Le document n’a pas pu être ajouté.");
    } catch (error) {
      setSessionDetailFeedback(
        error instanceof Error
          ? error.message
          : "Le document n’a pas pu être ajouté.",
      );
    } finally {
      setSessionDocumentSaving(false);
    }
  };
  const updateSessionStatus = async (
    status: "planned" | "held" | "cancelled",
  ) => {
    if (!selectedSession) return;
    setSessionStatusSaving(true);
    setSessionDetailFeedback("");
    try {
      if (!(await onUpdateSession(project.id, selectedSession.id, status)))
        setSessionDetailFeedback(
          "L’état de la séance n’a pas pu être modifié.",
        );
    } catch (error) {
      setSessionDetailFeedback(
        error instanceof Error
          ? error.message
          : "L’état de la séance n’a pas pu être modifié.",
      );
    } finally {
      setSessionStatusSaving(false);
    }
  };
  return (
    <>
      <div
        className="modal-backdrop global-project-backdrop"
        onMouseDown={onClose}
      >
        <section
          className="modal global-project-detail-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="global-project-title"
          onMouseDown={(event) => event.stopPropagation()}
        >
          <div className="modal-head">
            <div>
              <span>
                PROJET EURÊKA GROUP ·{" "}
                {project.status === "active"
                  ? "CONFIRMÉ"
                  : project.status === "archived"
                    ? "ARCHIVÉ"
                    : "EN ATTENTE"}
              </span>
              <h2 id="global-project-title">{project.title}</h2>
              <p>Créé par {project.creatorName}</p>
            </div>
            <button
              data-gui-copy="copy0368"
              type="button"
              aria-label="Fermer la fiche projet"
              onClick={onClose}
            >
              <GuiCopy id="copy0368.0" />
            </button>
          </div>
          <div className="global-project-mode-bar">
            <nav
              className="global-project-tabs"
              aria-label="Informations du projet"
            >
              {tabs.map((tab) => (
                <button
                  type="button"
                  className={activeTab === tab ? "active" : ""}
                  key={tab}
                  onClick={() => onTabChange(tab)}
                >
                  {tab}
                </button>
              ))}
            </nav>
            {isGlobalAdmin || project.createdBy === currentUserId ? (
              <button
                data-gui-copy="copy0369"
                type="button"
                className={`global-project-organization-toggle ${organizationMode ? "active" : ""}`}
                onClick={() => setOrganizationMode((value) => !value)}
              >
                {organizationMode ? (
                  <GuiCopy id="copy0369.0" />
                ) : (
                  <GuiCopy id="copy0369.1" />
                )}
              </button>
            ) : null}
          </div>
          <div
            className={`global-project-detail-content${activeTab === "Cahier des charges" ? " global-project-detail-specification" : ""}`}
          >
            {activeTab === "Vue d’ensemble" && (
              <>
                <section
                  className="project-timeline global-project-overview-timeline"
                  aria-label="Chronologie du projet"
                >
                  <div className="timeline-heading">
                    <div>
                      <span data-gui-copy="copy0370">
                        <GuiCopy id="copy0370.0" />
                      </span>
                      <h3 data-gui-copy="copy0371">
                        <GuiCopy id="copy0371.0" />
                      </h3>
                    </div>
                    <strong data-gui-copy="copy0372">
                      {project.status === "archived" ? (
                        <GuiCopy id="copy0372.0" />
                      ) : globalTimelineHasScheduledEnd ? (
                        <GuiCopy id="copy0372.1" />
                      ) : (
                        <GuiCopy id="copy0372.2" />
                      )}
                    </strong>
                  </div>
                  <div
                    className="global-project-timeline-scroll"
                    tabIndex={0}
                    role="region"
                    aria-label="Frise chronologique défilante"
                  >
                    <div
                      className="timeline-scale"
                      style={{
                        height:
                          130 + Math.max(0, timelineLanes.length - 1) * 46,
                      }}
                    >
                      <div className="timeline-arrow">
                        <i style={{ width: `${globalTimelineProgress}%` }}></i>
                      </div>
                      <div
                        className={`timeline-today ${project.status === "archived" ? "closed" : ""}`}
                        style={{ left: `${globalTimelineProgress}%` }}
                      >
                        <b data-gui-copy="copy0373">
                          {project.status === "archived" ? (
                            <GuiCopy id="copy0373.0" />
                          ) : (
                            <GuiCopy id="copy0373.1" />
                          )}
                        </b>
                        <span>
                          {formatGlobalTimelineDate(
                            project.status === "archived"
                              ? globalTimelineEnd
                              : globalToday,
                          )}
                        </span>
                      </div>
                      {globalTimelineMilestones.map((milestone, index) => (
                        <div
                          className={`timeline-milestone ${globalTimelineProgress >= milestone.position ? "passed" : ""}`}
                          style={{
                            left: `${milestone.position}%`,
                            top: 49 + timelineMarkerLanes[index] * 46,
                          }}
                          key={milestone.id}
                          aria-hidden="true"
                        >
                          <i>{index + 1}</i>
                        </div>
                      ))}
                      <div className="timeline-bound start">
                        <b data-gui-copy="copy0374">
                          <GuiCopy id="copy0374.0" />
                        </b>
                        <span>
                          {formatGlobalTimelineDate(globalTimelineStart)}
                        </span>
                      </div>
                      <div className="timeline-bound end">
                        <b data-gui-copy="copy0375">
                          {globalTimelineHasScheduledEnd ? (
                            <GuiCopy id="copy0375.0" />
                          ) : (
                            <GuiCopy id="copy0375.1" />
                          )}
                        </b>
                        <span>
                          {formatGlobalTimelineDate(globalTimelineEnd)}
                        </span>
                      </div>
                    </div>
                  </div>
                  {globalTimelineMilestones.length > 0 && (
                    <ol className="global-project-timeline-legend">
                      {globalTimelineMilestones.map((milestone, index) => (
                        <li key={milestone.id}>
                          <i>{index + 1}</i>
                          <span>
                            <b>{milestone.title}</b>
                            <time>
                              {formatGlobalTimelineDate(milestone.date)}
                            </time>
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                  {!project.milestones.length && (
                    <p
                      data-gui-copy="copy0376"
                      className="global-project-timeline-empty"
                    >
                      <GuiCopy id="copy0376.0" />
                    </p>
                  )}
                </section>
                <div className="global-project-overview-sections">
                  <section className="global-project-overview-card global-project-overview-next">
                    <header>
                      <div>
                        <span data-gui-copy="copy0377">
                          <GuiCopy id="copy0377.0" />
                        </span>
                        <h3 data-gui-copy="copy0378">
                          <GuiCopy id="copy0378.0" />
                        </h3>
                      </div>
                      <button
                        data-gui-copy="copy0379"
                        type="button"
                        onClick={() => onTabChange("Suivi")}
                      >
                        <GuiCopy id="copy0379.0" />
                      </button>
                    </header>
                    {nextProjectSession ? (
                      <div className="sessions-track global-project-overview-next-track">
                        <article
                          className="next"
                          tabIndex={0}
                          role="button"
                          aria-label={`Ouvrir la prochaine séance ${nextProjectSession.title}`}
                          onClick={() =>
                            setSelectedSessionId(nextProjectSession.id)
                          }
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              setSelectedSessionId(nextProjectSession.id);
                            }
                          }}
                        >
                          <div
                            data-gui-copy="copy0380"
                            className="session-index"
                          >
                            <GuiCopy id="copy0380.0" />
                          </div>
                          <span className="session-state">
                            Prochaine séance ·{" "}
                            {nextProjectSession.participantIds.length}{" "}
                            participant
                            {nextProjectSession.participantIds.length === 1
                              ? ""
                              : "s"}
                          </span>
                          <h4>{nextProjectSession.title}</h4>
                          <small data-gui-copy="copy0381">
                            <GuiCopy id="copy0381.0" />
                          </small>
                          <p>
                            {nextProjectSession.objective ||
                              "Aucun objectif détaillé."}
                          </p>
                          <time>
                            {new Date(
                              nextProjectSession.scheduledAt,
                            ).toLocaleString("fr-CH", {
                              dateStyle: "medium",
                              timeStyle: "short",
                            })}
                          </time>
                          <button
                            data-gui-copy="copy0382"
                            type="button"
                            className="session-open"
                            onClick={(event) => {
                              event.stopPropagation();
                              setSelectedSessionId(nextProjectSession.id);
                            }}
                          >
                            <GuiCopy id="copy0382.0" />
                          </button>
                        </article>
                      </div>
                    ) : (
                      <div className="global-project-overview-empty">
                        <b data-gui-copy="copy0383">
                          <GuiCopy id="copy0383.0" />
                        </b>
                        <p data-gui-copy="copy0384">
                          <GuiCopy id="copy0384.0" />
                        </p>
                        {canManage && (
                          <button
                            data-gui-copy="copy0385"
                            type="button"
                            onClick={() => {
                              setSessionType("session");
                              setSessionOpen(true);
                            }}
                          >
                            <GuiCopy id="copy0385.0" />
                          </button>
                        )}
                      </div>
                    )}
                  </section>
                  <section className="global-project-overview-card global-project-overview-priorities">
                    <header>
                      <div>
                        <span data-gui-copy="copy0386">
                          <GuiCopy id="copy0386.0" />
                        </span>
                        <h3 data-gui-copy="copy0387">
                          <GuiCopy id="copy0387.0" />
                        </h3>
                      </div>
                      <button
                        data-gui-copy="copy0388"
                        type="button"
                        onClick={() => onTabChange("Tâches")}
                      >
                        <GuiCopy id="copy0388.0" />
                      </button>
                    </header>
                    {priorityTasks.length ? (
                      <div className="global-project-task-tiles global-project-overview-task-tiles">
                        {priorityTasks.map((task) => (
                          <article
                            className="global-project-task-tile"
                            key={task.id}
                          >
                            <button
                              type="button"
                              className="global-project-task-open"
                              onClick={() => setSelectedTaskId(task.id)}
                            >
                              <span className="global-project-task-tile-heading">
                                <i className={`priority ${task.priority}`}>
                                  {globalTaskPriorityLabels[task.priority]}
                                </i>
                                <i className={task.status}>
                                  {globalTaskStatusLabels[task.status]}
                                </i>
                              </span>
                              <strong>{task.title}</strong>
                              {task.description && <p>{task.description}</p>}
                              <small className="global-project-task-assignee">
                                {task.assigneeUserId
                                  ? `Attribuée à ${task.assigneeName || "un participant"}`
                                  : "Non attribuée"}
                              </small>
                              <small>{formatDate(task.dueAt)}</small>
                            </button>
                            {canManage &&
                              !task.assigneeUserId &&
                              task.status !== "done" && (
                                <button
                                  data-gui-copy="copy0389"
                                  type="button"
                                  className="global-project-task-claim"
                                  disabled={saving}
                                  onClick={() =>
                                    void onClaimTask(project.id, task.id)
                                  }
                                >
                                  <GuiCopy id="copy0389.0" />
                                </button>
                              )}
                            <GlobalItemMenu
                              label={task.title}
                              canMove={canMove}
                              canDelete={canDelete}
                              onMove={() =>
                                setMoveRequest({
                                  kind: "task",
                                  id: task.id,
                                  sourceProjectId: project.id,
                                  label: task.title,
                                })
                              }
                              onDelete={() =>
                                void onDeleteTask(project.id, task.id)
                              }
                            />
                          </article>
                        ))}
                      </div>
                    ) : (
                      <p
                        data-gui-copy="copy0390"
                        className="global-project-overview-empty"
                      >
                        <GuiCopy id="copy0390.0" />
                      </p>
                    )}
                  </section>
                  <section className="global-project-overview-card global-project-overview-milestones">
                    <header>
                      <div>
                        <span data-gui-copy="copy0391">
                          <GuiCopy id="copy0391.0" />
                        </span>
                        <h3 data-gui-copy="copy0392">
                          <GuiCopy id="copy0392.0" />
                        </h3>
                      </div>
                      {canManage && (
                        <button
                          data-gui-copy="copy0393"
                          type="button"
                          disabled={project.status === "archived"}
                          onClick={() => setMilestoneOpen(true)}
                        >
                          <GuiCopy id="copy0393.0" />
                        </button>
                      )}
                    </header>
                    {project.milestones.length ? (
                      <ol>
                        {project.milestones
                          .slice(0, 5)
                          .map((milestone, index) => (
                            <li
                              key={milestone.id}
                              role="button"
                              tabIndex={0}
                              onClick={() => {
                                if (!canManage) return;
                                const title = window.prompt(
                                  "Nom du jalon",
                                  milestone.title,
                                );
                                if (title === null) return;
                                const dueAt =
                                  window.prompt(
                                    "Échéance (AAAA-MM-JJ)",
                                    milestone.dueAt || "",
                                  ) ?? "";
                                if (project.id.startsWith("SIM-GLOBAL-"))
                                  return;
                                void fetch(
                                  `/api/v1/global-project-milestones/${milestone.id}`,
                                  {
                                    method: "PATCH",
                                    headers: {
                                      "content-type": "application/json",
                                    },
                                    body: JSON.stringify({
                                      title: title.trim(),
                                      dueAt: dueAt.trim() || undefined,
                                    }),
                                  },
                                ).then((response) => {
                                  if (response.ok) window.location.reload();
                                });
                              }}
                            >
                              <i>{index + 1}</i>
                              <span>
                                <b>{milestone.title}</b>
                                <time>
                                  {milestone.dueAt
                                    ? formatDate(milestone.dueAt)
                                    : "Date à préciser"}
                                </time>
                              </span>
                            </li>
                          ))}
                      </ol>
                    ) : (
                      <p
                        data-gui-copy="copy0394"
                        className="global-project-overview-empty"
                      >
                        <GuiCopy id="copy0394.0" />
                      </p>
                    )}
                    {project.milestones.length > 5 && (
                      <small>
                        {project.milestones.length - 5} jalon
                        {project.milestones.length - 5 === 1 ? "" : "s"}{" "}
                        supplémentaire
                        {project.milestones.length - 5 === 1 ? "" : "s"} sur la
                        frise.
                      </small>
                    )}
                  </section>
                  <section className="global-project-overview-card global-project-overview-participants">
                    <header>
                      <div>
                        <span data-gui-copy="copy0395">
                          <GuiCopy id="copy0395.0" />
                        </span>
                        <h3>Participants · {project.participants.length}</h3>
                      </div>
                    </header>
                    {project.isExample &&
                      (isGlobalAdmin ||
                        project.createdBy === currentUserId) && (
                        <div className="global-project-example-invite">
                          <label data-gui-copy="copy1280">
                            <GuiCopy id="copy1280.0" />
                            <select
                              value={inviteParticipantId}
                              onChange={(event) =>
                                setInviteParticipantId(event.target.value)
                              }
                            >
                              <option value="">Choisir un compte actif</option>
                              {availableParticipants.map((person) => (
                                <option key={person.id} value={person.id}>
                                  {person.name} · {person.role}
                                </option>
                              ))}
                            </select>
                          </label>
                          <button
                            data-gui-copy="copy0396"
                            type="button"
                            disabled={
                              !inviteParticipantId || invitingParticipant
                            }
                            onClick={async () => {
                              setInvitingParticipant(true);
                              try {
                                if (
                                  await onInviteParticipants(project.id, [
                                    inviteParticipantId,
                                  ])
                                )
                                  setInviteParticipantId("");
                              } finally {
                                setInvitingParticipant(false);
                              }
                            }}
                          >
                            {invitingParticipant ? (
                              <GuiCopy id="copy0396.0" />
                            ) : (
                              <GuiCopy id="copy0396.1" />
                            )}
                          </button>
                        </div>
                      )}
                    <div className="global-project-participant-list">
                      {project.participants.map((person) => {
                        const permission = project.permissions?.find(
                          (item) => item.userId === person.userId,
                        );
                        const admin =
                          person.userId === project.createdBy ||
                          person.role === "Admin Eurêka";
                        return (
                          <article
                            key={person.userId}
                            role="button"
                            tabIndex={0}
                            onClick={() => {
                              setSelectedParticipantId(person.userId);
                              setParticipantsOpen(true);
                            }}
                            onKeyDown={(event) => {
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                setSelectedParticipantId(person.userId);
                                setParticipantsOpen(true);
                              }
                            }}
                          >
                            <i>
                              {person.name
                                .split(" ")
                                .map((part) => part[0])
                                .join("")
                                .slice(0, 2)}
                            </i>
                            <span>
                              <b>{person.name}</b>
                            </span>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                </div>
              </>
            )}
            {activeTab === "Cahier des charges" && (
              <section className="global-project-specification global-project-specification-page">
                <header>
                  <div>
                    <span>
                      DOCUMENT DU PROJET ·{" "}
                      {specificationLocked ? "VERROUILLÉ" : "MODIFIABLE"}
                    </span>
                    <h3 data-gui-copy="copy0397">
                      <GuiCopy id="copy0397.0" />
                    </h3>
                  </div>
                  {canLockSpecification && (
                    <button
                      data-gui-copy="copy0398"
                      type="button"
                      disabled={
                        specificationSaving || project.status === "archived"
                      }
                      onClick={() => void toggleSpecificationLock()}
                    >
                      {specificationLocked ? (
                        <GuiCopy id="copy0398.0" />
                      ) : (
                        <GuiCopy id="copy0398.1" />
                      )}
                    </button>
                  )}
                </header>
                {specificationLocked && (
                  <p
                    data-gui-copy="copy0399"
                    className="global-project-specification-notice"
                  >
                    <GuiCopy id="copy0399.0" />
                  </p>
                )}
                <div className="global-project-specification-sections">
                  {specificationSections.map((section) => (
                    <fieldset key={section.title}>
                      <legend>{section.title}</legend>
                      {section.fields.map(([key, label]) => (
                        <label key={key}>
                          <span>{label}</span>
                          <textarea
                            rows={
                              key === "projectName" ||
                              key === "reference" ||
                              key === "client" ||
                              key === "manager" ||
                              key === "createdAt" ||
                              key === "version"
                                ? 2
                                : 4
                            }
                            maxLength={12000}
                            value={specification[key] || ""}
                            disabled={!canModify || specificationLocked}
                            onChange={(event) =>
                              setSpecification((current) => ({
                                ...current,
                                [key]: event.target.value,
                              }))
                            }
                          />
                        </label>
                      ))}
                    </fieldset>
                  ))}
                </div>
                {canModify && !specificationLocked && (
                  <button
                    data-gui-copy="copy0400"
                    type="button"
                    className="primary"
                    disabled={
                      specificationSaving || project.status === "archived"
                    }
                    onClick={() => void saveSpecification()}
                  >
                    {specificationSaving ? (
                      <GuiCopy id="copy0400.0" />
                    ) : (
                      <GuiCopy id="copy0400.1" />
                    )}
                  </button>
                )}
              </section>
            )}
            {activeTab === "Apparence du site" && project.isExample && (
              <section className="global-project-typography">
                <header>
                  <div>
                    <span data-gui-copy="copy0401">
                      <GuiCopy id="copy0401.0" />
                    </span>
                    <h3 data-gui-copy="copy0402">
                      <GuiCopy id="copy0402.0" />
                    </h3>
                    <p data-gui-copy="copy0403">
                      <GuiCopy id="copy0403.0" />
                    </p>
                  </div>
                </header>
                {isGlobalAdmin ? (
                  <div className="global-project-typography-layout">
                    <div className="global-project-typography-settings">
                      <div className="global-project-typography-grid">
                        {Object.entries({
                          title: "Titres",
                          subtitle: "Sous-titres",
                          body: "Textes courants",
                          secondary: "Textes secondaires",
                          button: "Boutons",
                          tab: "Onglets",
                          input: "Champs de saisie",
                          table: "Tableaux",
                          card: "Encadrés et cartes",
                        }).map(([key, label]) => (
                          <label key={key}>
                            <span>
                              {label}
                              <b>
                                {typographyDraft[key as keyof GlobalTypography]}{" "}
                                px
                              </b>
                            </span>
                            <input
                              type="range"
                              min="10"
                              max="48"
                              step="1"
                              value={
                                typographyDraft[key as keyof GlobalTypography]
                              }
                              onChange={(event) =>
                                setTypographyDraft((current) => ({
                                  ...current,
                                  [key]: Number(event.target.value),
                                }))
                              }
                            />
                          </label>
                        ))}
                      </div>
                      <footer>
                        <button
                          data-gui-copy="copy0404"
                          type="button"
                          disabled={typographySaving}
                          onClick={() =>
                            void saveTypography(defaultGlobalTypography)
                          }
                        >
                          <GuiCopy id="copy0404.0" />
                        </button>
                        <button
                          data-gui-copy="copy0405"
                          type="button"
                          className="primary"
                          disabled={typographySaving}
                          onClick={() => void saveTypography(typographyDraft)}
                        >
                          {typographySaving ? (
                            <GuiCopy id="copy0405.0" />
                          ) : (
                            <GuiCopy id="copy0405.1" />
                          )}
                        </button>
                      </footer>
                    </div>
                    <div
                      className="global-typography-preview"
                      style={
                        {
                          "--eureka-font-title": `${typographyDraft.title}px`,
                          "--eureka-font-subtitle": `${typographyDraft.subtitle}px`,
                          "--eureka-font-body": `${typographyDraft.body}px`,
                          "--eureka-font-secondary": `${typographyDraft.secondary}px`,
                          "--eureka-font-button": `${typographyDraft.button}px`,
                          "--eureka-font-tab": `${typographyDraft.tab}px`,
                          "--eureka-font-input": `${typographyDraft.input}px`,
                          "--eureka-font-table": `${typographyDraft.table}px`,
                          "--eureka-font-card": `${typographyDraft.card}px`,
                        } as CSSProperties
                      }
                    >
                      <span data-gui-copy="copy0406">
                        <GuiCopy id="copy0406.0" />
                      </span>
                      <h1 data-gui-copy="copy0407">
                        <GuiCopy id="copy0407.0" />
                      </h1>
                      <h2 data-gui-copy="copy0408">
                        <GuiCopy id="copy0408.0" />
                      </h2>
                      <h3 data-gui-copy="copy0409">
                        <GuiCopy id="copy0409.0" />
                      </h3>
                      <h4 data-gui-copy="copy0410">
                        <GuiCopy id="copy0410.0" />
                      </h4>
                      <h5 data-gui-copy="copy0411">
                        <GuiCopy id="copy0411.0" />
                      </h5>
                      <h6 data-gui-copy="copy0412">
                        <GuiCopy id="copy0412.0" />
                      </h6>
                      <p data-gui-copy="copy0413">
                        <GuiCopy id="copy0413.0" />
                      </p>
                      <small data-gui-copy="copy0414">
                        <GuiCopy id="copy0414.0" />
                      </small>
                      <nav>
                        <button
                          data-gui-copy="copy0415"
                          type="button"
                          className="active"
                        >
                          <GuiCopy id="copy0415.0" />
                        </button>
                        <button data-gui-copy="copy0416" type="button">
                          <GuiCopy id="copy0416.0" />
                        </button>
                      </nav>
                      <label data-gui-copy="copy1281">
                        <GuiCopy id="copy1281.0" />
                        <input value="Texte d’exemple" readOnly />
                      </label>
                      <article>
                        <strong data-gui-copy="copy0417">
                          <GuiCopy id="copy0417.0" />
                        </strong>
                        <p data-gui-copy="copy0418">
                          <GuiCopy id="copy0418.0" />
                        </p>
                        <button data-gui-copy="copy0419" type="button">
                          <GuiCopy id="copy0419.0" />
                        </button>
                      </article>
                      <table>
                        <thead>
                          <tr>
                            <th data-gui-copy="copy0420">
                              <GuiCopy id="copy0420.0" />
                            </th>
                            <th data-gui-copy="copy0421">
                              <GuiCopy id="copy0421.0" />
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td data-gui-copy="copy0422">
                              <GuiCopy id="copy0422.0" />
                            </td>
                            <td data-gui-copy="copy0423">
                              <GuiCopy id="copy0423.0" />
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <p
                    data-gui-copy="copy0424"
                    className="global-project-specification-notice"
                  >
                    <GuiCopy id="copy0424.0" />
                  </p>
                )}
              </section>
            )}
            {activeTab === "Tâches" && (
              <section className="global-project-tasks-panel">
                <header>
                  <div>
                    <span data-gui-copy="copy0425">
                      <GuiCopy id="copy0425.0" />
                    </span>
                    <h3 data-gui-copy="copy0426">
                      <GuiCopy id="copy0426.0" />
                    </h3>
                  </div>
                  {canManage && !selectedSubject && (
                    <button
                      data-gui-copy="copy0427"
                      type="button"
                      onClick={() => setSubjectOpen(true)}
                    >
                      <GuiCopy id="copy0427.0" />
                    </button>
                  )}
                </header>
                {selectedSubject ? (
                  <section className="global-project-task-subject-detail">
                    <header>
                      <button
                        data-gui-copy="copy0428"
                        type="button"
                        className="global-project-task-back"
                        onClick={() => setSelectedSubjectName(null)}
                      >
                        <GuiCopy id="copy0428.0" />
                      </button>
                      <div>
                        <h4>{selectedSubject.name}</h4>
                        <small>
                          {selectedSubjectTasks.length} tâche
                          {selectedSubjectTasks.length === 1 ? "" : "s"}
                        </small>
                      </div>
                      {canManage && (
                        <button
                          data-gui-copy="copy0429"
                          type="button"
                          className="global-project-task-add"
                          onClick={openNewTask}
                        >
                          <GuiCopy id="copy0429.0" />
                        </button>
                      )}
                    </header>
                    <div
                      className="global-project-state-filters"
                      aria-label="Filtrer les tâches du projet"
                    >
                      {(
                        ["Tous", "À traiter", "En cours", "Traités"] as const
                      ).map((option) => (
                        <button
                          type="button"
                          className={taskFilter === option ? "active" : ""}
                          key={option}
                          onClick={() => setTaskFilter(option)}
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                    {selectedSubjectTasks.length ? (
                      <div className="global-project-task-tiles">
                        {selectedSubjectTasks.map((task) => (
                          <article
                            className="global-project-task-tile"
                            key={task.id}
                          >
                            <button
                              type="button"
                              className="global-project-task-open"
                              onClick={() => setSelectedTaskId(task.id)}
                            >
                              <span className="global-project-task-tile-heading">
                                <i
                                  className={`priority ${task.priority || "normal"}`}
                                >
                                  {
                                    globalTaskPriorityLabels[
                                      task.priority || "normal"
                                    ]
                                  }
                                </i>
                                <i className={task.status}>
                                  {globalTaskStatusLabels[task.status]}
                                </i>
                              </span>
                              <strong>{task.title}</strong>
                              {task.description && <p>{task.description}</p>}
                              <small className="global-project-task-assignee">
                                {task.assigneeUserId
                                  ? `Attribuée à ${task.assigneeName || "un participant"}`
                                  : "Non attribuée"}
                              </small>
                              <small>{formatDate(task.dueAt)}</small>
                              {task.documents.length > 0 && (
                                <small>
                                  ▤ {task.documents.length} document
                                  {task.documents.length === 1 ? "" : "s"} ·{" "}
                                  {task.activity.length} activité
                                  {task.activity.length === 1 ? "" : "s"}
                                </small>
                              )}
                              <span
                                data-gui-copy="copy0430"
                                className="global-project-task-tile-open"
                              >
                                <GuiCopy id="copy0430.0" />
                              </span>
                            </button>
                            {canManage &&
                              !task.assigneeUserId &&
                              task.status !== "done" && (
                                <button
                                  data-gui-copy="copy0431"
                                  type="button"
                                  className="global-project-task-claim"
                                  disabled={saving}
                                  onClick={() =>
                                    void onClaimTask(project.id, task.id)
                                  }
                                >
                                  <GuiCopy id="copy0431.0" />
                                </button>
                              )}
                            <GlobalItemMenu
                              label={task.title}
                              canMove={canMove}
                              canDelete={canDelete}
                              onMove={() =>
                                setMoveRequest({
                                  kind: "task",
                                  id: task.id,
                                  sourceProjectId: project.id,
                                  label: task.title,
                                })
                              }
                              onDelete={() =>
                                void onDeleteTask(project.id, task.id)
                              }
                            />
                          </article>
                        ))}
                      </div>
                    ) : (
                      <div className="global-project-empty">
                        <b data-gui-copy="copy0432">
                          <GuiCopy id="copy0432.0" />
                        </b>
                        <p data-gui-copy="copy0433">
                          {taskFilter === "Tous" ? (
                            <GuiCopy id="copy0433.0" />
                          ) : (
                            <GuiCopy id="copy0433.1" />
                          )}
                        </p>
                        {canManage && taskFilter === "Tous" && (
                          <button
                            data-gui-copy="copy0434"
                            type="button"
                            onClick={openNewTask}
                          >
                            <GuiCopy id="copy0434.0" />
                          </button>
                        )}
                      </div>
                    )}
                  </section>
                ) : taskSubjects.length ? (
                  <div className="global-project-task-subject-grid">
                    {taskSubjects.map((subject) => {
                      const subjectTasks = project.tasks.filter(
                        (task) =>
                          getTaskSubject(task).toLocaleLowerCase("fr") ===
                          subject.name.toLocaleLowerCase("fr"),
                      );
                      return (
                        <article
                          className="global-project-task-subject-card"
                          key={subject.id}
                        >
                          <button
                            type="button"
                            className="global-project-task-subject-open"
                            aria-label={`Ouvrir le volet ${subject.name}, ${subjectTasks.length} tâche${subjectTasks.length === 1 ? "" : "s"}`}
                            onClick={() => {
                              setTaskFilter("Tous");
                              setSelectedSubjectName(subject.name);
                            }}
                          >
                            <span data-gui-copy="copy0435">
                              <GuiCopy id="copy0435.0" />
                            </span>
                            <strong>{subject.name}</strong>
                            <small>
                              {subjectTasks.length} tâche
                              {subjectTasks.length === 1 ? "" : "s"}
                            </small>
                            <em data-gui-copy="copy0436">
                              <GuiCopy id="copy0436.0" />
                            </em>
                          </button>
                          <GlobalItemMenu
                            label={subject.name}
                            canMove={canMove}
                            canDelete={canDelete}
                            deleteConfirmation={`Supprimer le volet « ${subject.name} » et ses ${subjectTasks.length} tâche${subjectTasks.length === 1 ? "" : "s"}, ainsi que leurs documents ? Cette action est irréversible.`}
                            onMove={() =>
                              setMoveRequest({
                                kind: "subject",
                                id: subject.id,
                                sourceProjectId: project.id,
                                label: subject.name,
                              })
                            }
                            onDelete={() =>
                              void onDeleteTaskSubject(project.id, subject.id)
                            }
                          />
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <div className="global-project-empty">
                    <b data-gui-copy="copy0437">
                      <GuiCopy id="copy0437.0" />
                    </b>
                    <p data-gui-copy="copy0438">
                      <GuiCopy id="copy0438.0" />
                    </p>
                  </div>
                )}
              </section>
            )}
            {activeTab === "Bloc Note" && (
              <section className="global-project-notes-panel">
                <header>
                  <div>
                    <span data-gui-copy="copy0439">
                      <GuiCopy id="copy0439.0" />
                    </span>
                    <h3 data-gui-copy="copy0440">
                      <GuiCopy id="copy0440.0" />
                    </h3>
                  </div>
                  {canManage && (
                    <button
                      data-gui-copy="copy0441"
                      type="button"
                      onClick={() => setNoteOpen(true)}
                    >
                      <GuiCopy id="copy0441.0" />
                    </button>
                  )}
                </header>
                <div
                  className="global-project-state-filters"
                  aria-label="Filtrer les notes du projet"
                >
                  {(["Tous", "À traiter", "En cours", "Traités"] as const).map(
                    (option) => (
                      <button
                        type="button"
                        className={noteFilter === option ? "active" : ""}
                        key={option}
                        onClick={() => setNoteFilter(option)}
                      >
                        {option}
                      </button>
                    ),
                  )}
                </div>
                {project.notes?.filter(
                  (note) =>
                    noteFilter === "Tous" ||
                    (noteFilter === "À traiter" && note.status === "todo") ||
                    (noteFilter === "En cours" &&
                      note.status === "in_progress") ||
                    (noteFilter === "Traités" && note.status === "treated"),
                ).length ? (
                  <div className="global-project-note-grid">
                    {project.notes
                      .filter(
                        (note) =>
                          noteFilter === "Tous" ||
                          (noteFilter === "À traiter" &&
                            note.status === "todo") ||
                          (noteFilter === "En cours" &&
                            note.status === "in_progress") ||
                          (noteFilter === "Traités" &&
                            note.status === "treated"),
                      )
                      .map((note) => (
                        <article
                          className="global-project-note-card"
                          key={note.id}
                        >
                          <GlobalNoteCard
                            note={note}
                            projectLabel={project.title}
                          />
                          <label data-gui-copy="copy1282">
                            <GuiCopy id="copy1282.0" />
                            <select
                              value={note.status || "todo"}
                              disabled={!canModify}
                              onChange={(event) =>
                                void onUpdateNote(
                                  project.id,
                                  note.id,
                                  event.target.value as
                                    | "todo"
                                    | "in_progress"
                                    | "treated",
                                )
                              }
                            >
                              <option value="todo">À traiter</option>
                              <option value="in_progress">En cours</option>
                              <option value="treated">Traité</option>
                            </select>
                          </label>
                          <GlobalItemMenu
                            label={note.title}
                            canMove={canMove}
                            canDelete={canDelete}
                            onMove={() =>
                              setMoveRequest({
                                kind: "note",
                                id: note.id,
                                sourceProjectId: project.id,
                                label: note.title,
                              })
                            }
                            onDelete={() =>
                              void onDeleteNote(project.id, note.id)
                            }
                          />
                        </article>
                      ))}
                  </div>
                ) : (
                  <div className="global-project-empty">
                    <b data-gui-copy="copy0442">
                      <GuiCopy id="copy0442.0" />
                    </b>
                    <p data-gui-copy="copy0443">
                      <GuiCopy id="copy0443.0" />
                    </p>
                    {canManage && (
                      <button
                        data-gui-copy="copy0444"
                        type="button"
                        onClick={() => setNoteOpen(true)}
                      >
                        <GuiCopy id="copy0444.0" />
                      </button>
                    )}
                  </div>
                )}
              </section>
            )}
            {activeTab === "Documents" && (
              <GlobalProjectDocumentsExplorer
                project={project}
                canImport={canImport}
                canExport={canExport}
                canMove={canMove}
                canDelete={canDelete}
                canModify={canModify}
                onCreateFolder={onCreateFolder}
                onRenameFolder={onRenameFolder}
                onDeleteFolder={onDeleteFolder}
                onUploadDocument={onUploadDocument}
                onRequestMove={setMoveRequest}
                onDeleteDocument={onDeleteDocument}
              />
            )}
            {activeTab === "Boîte à outils" && (
              <GlobalProjectToolbox
                project={project}
                projectId={project.id}
                currentUserId={currentUserId}
                tabs={tabs}
                canManage={canManage}
                canModify={canModify}
                canMove={canMove}
                canDelete={canDelete}
                onCreateNote={onCreateNote}
                onUpdateNote={onUpdateNote}
                onDeleteNote={onDeleteNote}
                onMoveNote={onMoveNote}
              />
            )}
            {activeTab !== "Boîte à outils" && (
              <GlobalProjectChecklist
                projectId={project.id}
                location={activeTab}
                tabs={tabs}
                activeTabOnly
              />
            )}
            {activeTab === "Suivi" && (
              <section className="global-project-tracking-panel">
                {project.id === localDemoGlobalProjectId && (
                  <p
                    data-gui-copy="copy0445"
                    className="global-project-demo-note"
                  >
                    <GuiCopy id="copy0445.0" />
                  </p>
                )}
                <section
                  className="sessions-wheel global-project-sessions-wheel"
                  aria-label="Historique et prochaines séances"
                >
                  <div className="sessions-head">
                    <div>
                      <span data-gui-copy="copy0446">
                        <GuiCopy id="copy0446.0" />
                      </span>
                      <h3 data-gui-copy="copy0447">
                        <GuiCopy id="copy0447.0" />
                      </h3>
                    </div>
                    <div>
                      <button
                        data-gui-copy="copy0448"
                        type="button"
                        onClick={() => moveSessionCarousel(-1)}
                        aria-label="Voir les séances précédentes"
                      >
                        <GuiCopy id="copy0448.0" />
                      </button>
                      <button
                        data-gui-copy="copy0449"
                        type="button"
                        onClick={() => moveSessionCarousel(1)}
                        aria-label="Voir les séances suivantes"
                      >
                        <GuiCopy id="copy0449.0" />
                      </button>
                    </div>
                  </div>
                  {canManage && (
                    <div className="global-project-session-actions">
                      <button
                        data-gui-copy="copy0450"
                        type="button"
                        onClick={() => {
                          setSessionType("session");
                          setSessionParticipantIds([]);
                          setSessionFeedback("");
                          setSessionOpen(true);
                        }}
                      >
                        <GuiCopy id="copy0450.0" />
                      </button>
                      <button
                        data-gui-copy="copy0451"
                        type="button"
                        onClick={() => {
                          setSessionType("milestone");
                          setSessionParticipantIds([]);
                          setSessionFeedback("");
                          setSessionOpen(true);
                        }}
                      >
                        <GuiCopy id="copy0451.0" />
                      </button>
                    </div>
                  )}
                  {(project.sessions || []).length ? (
                    <div className="sessions-track" ref={sessionTrackRef}>
                      {[...(project.sessions || [])]
                        .sort((a, b) =>
                          a.scheduledAt.localeCompare(b.scheduledAt),
                        )
                        .map((session, index) => {
                          const date = new Date(session.scheduledAt);
                          const isNext = nextProjectSession?.id === session.id;
                          const isPast =
                            session.status === "held" ||
                            session.status === "cancelled" ||
                            date.getTime() < projectNow;
                          const state =
                            session.status === "cancelled"
                              ? "Annulée"
                              : session.status === "held"
                                ? "Terminée"
                                : isNext
                                  ? "Prochaine séance"
                                  : isPast
                                    ? "Passée"
                                    : "À venir";
                          return (
                            <article
                              ref={isNext ? nextSessionCardRef : undefined}
                              tabIndex={0}
                              role="button"
                              aria-label={`Ouvrir ${session.sessionType === "milestone" ? "le jalon" : "la séance"} ${session.title}`}
                              key={session.id}
                              className={`${isNext ? "next" : isPast ? "past" : "future"} ${session.sessionType === "milestone" ? "mandatory" : ""}`}
                              onClick={() => setSelectedSessionId(session.id)}
                              onKeyDown={(event) => {
                                if (
                                  event.key === "Enter" ||
                                  event.key === " "
                                ) {
                                  event.preventDefault();
                                  setSelectedSessionId(session.id);
                                }
                              }}
                            >
                              <div className="session-index">{index + 1}</div>
                              <span className="session-state">
                                {session.sessionType === "milestone"
                                  ? "Jalon · "
                                  : ""}
                                {state}
                              </span>
                              <h4>{session.title}</h4>
                              <small data-gui-copy="copy0452">
                                {session.sessionType === "milestone" ? (
                                  <GuiCopy id="copy0452.0" />
                                ) : (
                                  <GuiCopy id="copy0452.1" />
                                )}
                              </small>
                              <p>
                                {session.objective ||
                                  "Aucun objectif détaillé."}
                              </p>
                              <time>
                                {Number.isNaN(date.getTime())
                                  ? "Date à préciser"
                                  : date.toLocaleDateString("fr-CH", {
                                      day: "2-digit",
                                      month: "short",
                                      year: "numeric",
                                    })}
                              </time>
                              {session.sessionType === "milestone" && (
                                <b data-gui-copy="copy0453">
                                  <GuiCopy id="copy0453.0" />
                                </b>
                              )}
                              <button
                                data-gui-copy="copy0454"
                                type="button"
                                className="session-open"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setSelectedSessionId(session.id);
                                }}
                              >
                                <GuiCopy id="copy0454.0" />
                              </button>
                            </article>
                          );
                        })}
                    </div>
                  ) : (
                    <div className="global-project-empty">
                      <b data-gui-copy="copy0455">
                        <GuiCopy id="copy0455.0" />
                      </b>
                      <p data-gui-copy="copy0456">
                        <GuiCopy id="copy0456.0" />
                      </p>
                      {canManage && (
                        <button
                          data-gui-copy="copy0457"
                          type="button"
                          onClick={() => {
                            setSessionType("session");
                            setSessionOpen(true);
                          }}
                        >
                          <GuiCopy id="copy0457.0" />
                        </button>
                      )}
                    </div>
                  )}
                  <div className="sessions-legend">
                    <span data-gui-copy="copy1283">
                      <i />
                      <GuiCopy id="copy1283.0" />
                    </span>
                    <span data-gui-copy="copy1284">
                      <i />
                      <GuiCopy id="copy1284.0" />
                    </span>
                    <span data-gui-copy="copy1285">
                      <i />
                      <GuiCopy id="copy1285.0" />
                    </span>
                  </div>
                </section>
                <GlobalProjectTimeTracking
                  project={project}
                  canTrack={canManage}
                  isDemo={project.id === localDemoGlobalProjectId}
                  onCreate={onCreateTimeEntry}
                  now={projectNow}
                />
              </section>
            )}
          </div>
          {project.status === "pending" && project.myStatus === "pending" && (
            <footer className="global-project-join">
              <p data-gui-copy="copy0458">
                <GuiCopy id="copy0458.0" />
              </p>
              <button
                data-gui-copy="copy0459"
                type="button"
                className="primary"
                onClick={() => void onAccept()}
              >
                <GuiCopy id="copy0459.0" />
              </button>
            </footer>
          )}
        </section>
      </div>
      {participantsOpen &&
        selectedParticipantId &&
        (() => {
          const person = project.participants.find(
            (item) => item.userId === selectedParticipantId,
          );
          if (!person) return null;
          const permission = project.permissions?.find(
            (item) => item.userId === person.userId,
          );
          const participantTasks = project.tasks.filter((task) =>
            isParticipantTask(task, person.userId),
          );
          return (
            <div
              className="global-project-submodal-backdrop"
              onMouseDown={() => setParticipantsOpen(false)}
            >
              <section
                className="global-project-submodal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="global-project-participants-title"
                onMouseDown={(event) => event.stopPropagation()}
              >
                <header>
                  <div>
                    <span data-gui-copy="copy0460">
                      <GuiCopy id="copy0460.0" />
                    </span>
                    <h3 id="global-project-participants-title">
                      {person.name}
                    </h3>
                  </div>
                  <button
                    data-gui-copy="copy0461"
                    type="button"
                    aria-label="Fermer les participants"
                    onClick={() => setParticipantsOpen(false)}
                  >
                    <GuiCopy id="copy0461.0" />
                  </button>
                </header>
                <div className="participant-management">
                  <h4 data-gui-copy="copy0462">
                    <GuiCopy id="copy0462.0" />
                  </h4>
                  {(isGlobalAdmin || project.createdBy === currentUserId) &&
                  person.userId !== project.createdBy ? (
                    <div className="global-project-permissions">
                      <label data-gui-copy="copy1286">
                        <input
                          type="checkbox"
                          checked={permission?.canImport || false}
                          onChange={(event) =>
                            void onUpdatePermissions(
                              project.id,
                              person.userId,
                              event.target.checked,
                              permission?.canExport || false,
                              permission?.canMove || false,
                              permission?.canDelete || false,
                              permission?.canModify || false,
                            )
                          }
                        />
                        <GuiCopy id="copy1286.0" />
                      </label>
                      <label data-gui-copy="copy1287">
                        <input
                          type="checkbox"
                          checked={permission?.canExport || false}
                          onChange={(event) =>
                            void onUpdatePermissions(
                              project.id,
                              person.userId,
                              permission?.canImport || false,
                              event.target.checked,
                              permission?.canMove || false,
                              permission?.canDelete || false,
                              permission?.canModify || false,
                            )
                          }
                        />
                        <GuiCopy id="copy1287.0" />
                      </label>
                      <label data-gui-copy="copy1288">
                        <input
                          type="checkbox"
                          checked={permission?.canMove || false}
                          onChange={(event) =>
                            void onUpdatePermissions(
                              project.id,
                              person.userId,
                              permission?.canImport || false,
                              permission?.canExport || false,
                              event.target.checked,
                              permission?.canDelete || false,
                              permission?.canModify || false,
                            )
                          }
                        />
                        <GuiCopy id="copy1288.0" />
                      </label>
                      <label data-gui-copy="copy1289">
                        <input
                          type="checkbox"
                          checked={permission?.canDelete || false}
                          onChange={(event) =>
                            void onUpdatePermissions(
                              project.id,
                              person.userId,
                              permission?.canImport || false,
                              permission?.canExport || false,
                              permission?.canMove || false,
                              event.target.checked,
                              permission?.canModify || false,
                            )
                          }
                        />
                        <GuiCopy id="copy1289.0" />
                      </label>
                      <label data-gui-copy="copy1290">
                        <input
                          type="checkbox"
                          checked={permission?.canModify || false}
                          onChange={(event) =>
                            void onUpdatePermissions(
                              project.id,
                              person.userId,
                              permission?.canImport || false,
                              permission?.canExport || false,
                              permission?.canMove || false,
                              permission?.canDelete || false,
                              event.target.checked,
                            )
                          }
                        />
                        <GuiCopy id="copy1290.0" />
                      </label>
                    </div>
                  ) : (
                    <p data-gui-copy="copy0463">
                      {person.userId === project.createdBy ? (
                        <GuiCopy id="copy0463.0" />
                      ) : (
                        <GuiCopy id="copy0463.1" />
                      )}
                    </p>
                  )}
                  <h4 data-gui-copy="copy0464">
                    <GuiCopy id="copy0464.0" />
                  </h4>
                  {participantTasks.length ? (
                    <ul>
                      {participantTasks.map((task) => (
                        <li key={task.id}>
                          <b>{task.title}</b>
                          <small>
                            {task.subject} ·{" "}
                            {globalTaskStatusLabels[task.status]}
                          </small>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p data-gui-copy="copy0465">
                      <GuiCopy id="copy0465.0" />
                    </p>
                  )}
                </div>
              </section>
            </div>
          );
        })()}
      {milestoneOpen && (
        <div
          className="global-project-submodal-backdrop"
          onMouseDown={() => !saving && setMilestoneOpen(false)}
        >
          <form
            className="global-project-submodal global-project-item-form"
            aria-labelledby="global-project-milestone-title"
            onSubmit={(event) => {
              event.preventDefault();
              void saveMilestone();
            }}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header>
              <div>
                <span data-gui-copy="copy0466">
                  <GuiCopy id="copy0466.0" />
                </span>
                <h3
                  data-gui-copy="copy0467"
                  id="global-project-milestone-title"
                >
                  <GuiCopy id="copy0467.0" />
                </h3>
              </div>
              <button
                data-gui-copy="copy0468"
                type="button"
                aria-label="Fermer"
                onClick={() => setMilestoneOpen(false)}
              >
                <GuiCopy id="copy0468.0" />
              </button>
            </header>
            <label data-gui-copy="copy1291">
              <GuiCopy id="copy1291.0" />
              <input
                autoFocus
                required
                maxLength={160}
                value={milestoneTitle}
                onChange={(event) => setMilestoneTitle(event.target.value)}
                placeholder="Ex. Validation du cahier des charges"
              />
            </label>
            <label data-gui-copy="copy1292">
              <GuiCopy id="copy1292.0" />
              <input
                type="date"
                value={milestoneDueAt}
                onChange={(event) => setMilestoneDueAt(event.target.value)}
              />
            </label>
            <footer>
              <button
                data-gui-copy="copy0469"
                type="button"
                disabled={saving}
                onClick={() => setMilestoneOpen(false)}
              >
                <GuiCopy id="copy0469.0" />
              </button>
              <button
                data-gui-copy="copy0470"
                type="submit"
                className="primary"
                disabled={saving || !milestoneTitle.trim()}
              >
                {saving ? (
                  <GuiCopy id="copy0470.0" />
                ) : (
                  <GuiCopy id="copy0470.1" />
                )}
              </button>
            </footer>
          </form>
        </div>
      )}
      {noteOpen && (
        <div
          className="global-project-submodal-backdrop"
          onMouseDown={() => !saving && setNoteOpen(false)}
        >
          <form
            className="global-project-submodal global-project-item-form"
            aria-labelledby="global-project-note-title"
            onSubmit={(event) => {
              event.preventDefault();
              void saveProjectNote();
            }}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header>
              <div>
                <span data-gui-copy="copy0471">
                  <GuiCopy id="copy0471.0" />
                </span>
                <h3 data-gui-copy="copy0472" id="global-project-note-title">
                  <GuiCopy id="copy0472.0" />
                </h3>
              </div>
              <button
                data-gui-copy="copy0473"
                type="button"
                aria-label="Fermer"
                onClick={() => setNoteOpen(false)}
              >
                <GuiCopy id="copy0473.0" />
              </button>
            </header>
            <label data-gui-copy="copy1293">
              <GuiCopy id="copy1293.0" />
              <input
                autoFocus
                required
                maxLength={160}
                value={noteTitle}
                onChange={(event) => setNoteTitle(event.target.value)}
                placeholder="Ex. Idée pour la prochaine séance"
              />
            </label>
            <label data-gui-copy="copy1294">
              <GuiCopy id="copy1294.0" />
              <input
                required
                maxLength={120}
                value={noteSubject}
                onChange={(event) => setNoteSubject(event.target.value)}
                placeholder="Ex. Parcours utilisateur"
              />
            </label>
            <label data-gui-copy="copy1295">
              <GuiCopy id="copy1295.0" />
              <textarea
                required
                maxLength={8000}
                rows={6}
                value={noteDescription}
                onChange={(event) => setNoteDescription(event.target.value)}
                placeholder="Décrivez librement l’idée ou le point à discuter."
              />
            </label>
            <footer>
              <button
                data-gui-copy="copy0474"
                type="button"
                disabled={saving}
                onClick={() => setNoteOpen(false)}
              >
                <GuiCopy id="copy0474.0" />
              </button>
              <button
                data-gui-copy="copy0475"
                type="submit"
                className="primary"
                disabled={
                  saving ||
                  !noteTitle.trim() ||
                  !noteSubject.trim() ||
                  !noteDescription.trim()
                }
              >
                {saving ? (
                  <GuiCopy id="copy0475.0" />
                ) : (
                  <GuiCopy id="copy0475.1" />
                )}
              </button>
            </footer>
          </form>
        </div>
      )}
      {subjectOpen && (
        <div
          className="global-project-submodal-backdrop"
          onMouseDown={() => !saving && setSubjectOpen(false)}
        >
          <form
            className="global-project-submodal global-project-item-form"
            aria-labelledby="global-project-subject-title"
            onSubmit={(event) => {
              event.preventDefault();
              void saveTaskSubject();
            }}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header>
              <div>
                <span data-gui-copy="copy0476">
                  <GuiCopy id="copy0476.0" />
                </span>
                <h3 data-gui-copy="copy0477" id="global-project-subject-title">
                  <GuiCopy id="copy0477.0" />
                </h3>
              </div>
              <button
                data-gui-copy="copy0478"
                type="button"
                aria-label="Fermer"
                onClick={() => setSubjectOpen(false)}
              >
                <GuiCopy id="copy0478.0" />
              </button>
            </header>
            <label data-gui-copy="copy1296">
              <GuiCopy id="copy1296.0" />
              <input
                autoFocus
                required
                maxLength={120}
                value={newSubjectName}
                onChange={(event) => setNewSubjectName(event.target.value)}
                placeholder="Ex. Marketing"
              />
            </label>
            <footer>
              <button
                data-gui-copy="copy0479"
                type="button"
                disabled={saving}
                onClick={() => setSubjectOpen(false)}
              >
                <GuiCopy id="copy0479.0" />
              </button>
              <button
                data-gui-copy="copy0480"
                type="submit"
                className="primary"
                disabled={saving || !newSubjectName.trim()}
              >
                {saving ? (
                  <GuiCopy id="copy0480.0" />
                ) : (
                  <GuiCopy id="copy0480.1" />
                )}
              </button>
            </footer>
          </form>
        </div>
      )}
      {taskOpen && (
        <div
          className="global-project-submodal-backdrop"
          onMouseDown={() => !saving && setTaskOpen(false)}
        >
          <form
            className="global-project-submodal global-project-item-form"
            aria-labelledby="global-project-task-title"
            onSubmit={(event) => {
              event.preventDefault();
              void saveTask();
            }}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header>
              <div>
                <span data-gui-copy="copy0481">
                  <GuiCopy id="copy0481.0" />
                </span>
                <h3 data-gui-copy="copy0482" id="global-project-task-title">
                  <GuiCopy id="copy0482.0" />
                </h3>
              </div>
              <button
                data-gui-copy="copy0483"
                type="button"
                aria-label="Fermer"
                onClick={() => setTaskOpen(false)}
              >
                <GuiCopy id="copy0483.0" />
              </button>{" "}
            </header>
            <label data-gui-copy="copy1297">
              <GuiCopy id="copy1297.0" />
              <input
                autoFocus
                required
                maxLength={160}
                value={taskTitle}
                onChange={(event) => setTaskTitle(event.target.value)}
                placeholder="Ex. Préparer les premières maquettes"
              />
            </label>
            <label data-gui-copy="copy1298">
              <GuiCopy id="copy1298.0" />
              <select
                required
                value={taskSubject}
                onChange={(event) => setTaskSubject(event.target.value)}
              >
                <option value="">Choisir un volet</option>
                {taskSubjects.map((subject) => (
                  <option key={subject.id} value={subject.name}>
                    {subject.name}
                  </option>
                ))}
              </select>
            </label>
            <label data-gui-copy="copy1299">
              <GuiCopy id="copy1299.0" />
              <textarea
                maxLength={2000}
                rows={3}
                value={taskDescription}
                onChange={(event) => setTaskDescription(event.target.value)}
                placeholder="Précisez le résultat attendu."
              />
            </label>
            <label data-gui-copy="copy1300">
              <GuiCopy id="copy1300.0" />
              <select
                value={taskPriority}
                onChange={(event) =>
                  setTaskPriority(
                    event.target.value as GlobalProjectTaskPriority,
                  )
                }
              >
                {Object.entries(globalTaskPriorityLabels).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ),
                )}
              </select>
            </label>
            <label data-gui-copy="copy1301">
              <GuiCopy id="copy1301.0" />
              <input
                type="date"
                value={taskDueAt}
                onChange={(event) => setTaskDueAt(event.target.value)}
              />
            </label>
            <label data-gui-copy="copy1302">
              <GuiCopy id="copy1302.0" />
              <select
                value={taskAssigneeId}
                onChange={(event) => setTaskAssigneeId(event.target.value)}
              >
                <option value="">
                  Libre — un participant pourra la prendre
                </option>
                {acceptedParticipants.map((person) => (
                  <option key={person.userId} value={person.userId}>
                    {person.name}
                  </option>
                ))}
              </select>
            </label>
            <footer>
              <button
                data-gui-copy="copy0484"
                type="button"
                disabled={saving}
                onClick={() => setTaskOpen(false)}
              >
                <GuiCopy id="copy0484.0" />
              </button>
              <button
                data-gui-copy="copy0485"
                type="submit"
                className="primary"
                disabled={saving || !taskTitle.trim() || !taskSubject}
              >
                {saving ? (
                  <GuiCopy id="copy0485.0" />
                ) : (
                  <GuiCopy id="copy0485.1" />
                )}
              </button>
            </footer>
          </form>
        </div>
      )}
      {sessionOpen && (
        <div
          className="global-project-submodal-backdrop"
          onMouseDown={() => !saving && setSessionOpen(false)}
        >
          <form
            className="global-project-submodal global-project-item-form"
            aria-labelledby="global-project-session-title"
            onSubmit={async (event) => {
              event.preventDefault();
              setSessionFeedback("");
              if (!sessionTitle.trim() || !sessionDate) {
                setSessionFeedback(
                  "Indiquez un titre et une date pour continuer.",
                );
                return;
              }
              const scheduledAt = new Date(sessionDate);
              if (Number.isNaN(scheduledAt.getTime())) {
                setSessionFeedback("La date ou l’heure indiquée est invalide.");
                return;
              }
              setSaving(true);
              try {
                const result = await onCreateSession(project.id, {
                  title: sessionTitle.trim(),
                  objective: sessionObjective.trim(),
                  scheduledAt: scheduledAt.toISOString(),
                  sessionType,
                  participantIds: sessionParticipantIds,
                });
                if (result.ok) {
                  setSessionOpen(false);
                  setSessionTitle("");
                  setSessionObjective("");
                  setSessionDate("");
                  setSessionParticipantIds([]);
                  setSessionFeedback("");
                } else
                  setSessionFeedback(
                    result.error || "La création de la séance a échoué.",
                  );
              } catch (error) {
                setSessionFeedback(
                  error instanceof Error
                    ? error.message
                    : "La séance n’a pas pu être enregistrée.",
                );
              } finally {
                setSaving(false);
              }
            }}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header>
              <div>
                <span data-gui-copy="copy0486">
                  <GuiCopy id="copy0486.0" />
                </span>
                <h3 data-gui-copy="copy0487" id="global-project-session-title">
                  {sessionType === "milestone" ? (
                    <GuiCopy id="copy0487.0" />
                  ) : (
                    <GuiCopy id="copy0487.1" />
                  )}
                </h3>
              </div>
              <button
                data-gui-copy="copy0488"
                type="button"
                aria-label="Fermer"
                onClick={() => setSessionOpen(false)}
              >
                <GuiCopy id="copy0488.0" />
              </button>
            </header>
            <label data-gui-copy="copy1303">
              <GuiCopy id="copy1303.0" />
              <select
                value={sessionType}
                onChange={(event) =>
                  setSessionType(event.target.value as "session" | "milestone")
                }
              >
                <option value="session">Séance</option>
                <option value="milestone">Jalon</option>
              </select>
            </label>
            <label data-gui-copy="copy1304">
              <GuiCopy id="copy1304.0" />
              <input
                maxLength={160}
                value={sessionTitle}
                onChange={(event) => setSessionTitle(event.target.value)}
                placeholder={
                  sessionType === "milestone"
                    ? "Ex. Validation intermédiaire"
                    : "Ex. Revue intermédiaire"
                }
              />
            </label>
            <label data-gui-copy="copy1305">
              <GuiCopy id="copy1305.0" />
              <small data-gui-copy="copy0489">
                <GuiCopy id="copy0489.0" />
              </small>
              <textarea
                maxLength={2000}
                rows={4}
                value={sessionObjective}
                onChange={(event) => setSessionObjective(event.target.value)}
                placeholder="Optionnel"
              />
            </label>
            <label data-gui-copy="copy1306">
              <GuiCopy id="copy1306.0" />
              <input
                type="datetime-local"
                value={sessionDate}
                onChange={(event) => setSessionDate(event.target.value)}
              />
            </label>
            <fieldset className="global-project-session-participants">
              <legend data-gui-copy="copy0490">
                <GuiCopy id="copy0490.0" />
              </legend>
              {acceptedParticipants.map((person) => (
                <label key={person.userId}>
                  <input
                    type="checkbox"
                    checked={sessionParticipantIds.includes(person.userId)}
                    onChange={(event) =>
                      setSessionParticipantIds((current) =>
                        event.target.checked
                          ? [...current, person.userId]
                          : current.filter((id) => id !== person.userId),
                      )
                    }
                  />
                  <span>{person.name}</span>
                </label>
              ))}
            </fieldset>
            {sessionFeedback && (
              <p className="global-project-session-feedback" role="alert">
                {sessionFeedback}
              </p>
            )}
            <footer>
              <button
                data-gui-copy="copy0491"
                type="button"
                disabled={saving}
                onClick={() => setSessionOpen(false)}
              >
                <GuiCopy id="copy0491.0" />
              </button>
              <button
                data-gui-copy="copy0492"
                type="submit"
                className="primary"
                disabled={saving}
              >
                {saving ? (
                  <GuiCopy id="copy0492.0" />
                ) : sessionType === "milestone" ? (
                  <GuiCopy id="copy0492.1" />
                ) : (
                  <GuiCopy id="copy0492.2" />
                )}
              </button>
            </footer>
          </form>
        </div>
      )}
      {selectedSession && (
        <div
          className="global-project-submodal-backdrop"
          onMouseDown={() => setSelectedSessionId(null)}
        >
          <section
            className="global-project-submodal global-project-session-popup"
            role="dialog"
            aria-modal="true"
            aria-labelledby="global-project-session-detail-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header>
              <div>
                <span>
                  {selectedSession.sessionType === "milestone"
                    ? "JALON DU PROJET"
                    : "SÉANCE DU PROJET"}{" "}
                  ·{" "}
                  {selectedSession.status === "held"
                    ? "TERMINÉE"
                    : selectedSession.status === "cancelled"
                      ? "ANNULÉE"
                      : "PLANIFIÉE"}
                </span>
                <h3 id="global-project-session-detail-title">
                  {selectedSession.title}
                </h3>
                <p>
                  {new Date(selectedSession.scheduledAt).toLocaleString(
                    "fr-CH",
                    { dateStyle: "full", timeStyle: "short" },
                  )}
                </p>
              </div>
              <button
                data-gui-copy="copy0493"
                type="button"
                aria-label="Fermer"
                onClick={() => setSelectedSessionId(null)}
              >
                <GuiCopy id="copy0493.0" />
              </button>
            </header>
            {canModify && (
              <div className="global-project-session-status-actions">
                <span data-gui-copy="copy0494">
                  <GuiCopy id="copy0494.0" />
                </span>
                <button
                  data-gui-copy="copy0495"
                  type="button"
                  disabled={
                    sessionStatusSaving || selectedSession.status === "held"
                  }
                  onClick={() => void updateSessionStatus("held")}
                >
                  <GuiCopy id="copy0495.0" />
                </button>
                <button
                  data-gui-copy="copy0496"
                  type="button"
                  disabled={
                    sessionStatusSaving ||
                    selectedSession.status === "cancelled"
                  }
                  onClick={() => void updateSessionStatus("cancelled")}
                >
                  <GuiCopy id="copy0496.0" />
                </button>
                {selectedSession.status !== "planned" && (
                  <button
                    data-gui-copy="copy0497"
                    type="button"
                    disabled={sessionStatusSaving}
                    onClick={() => void updateSessionStatus("planned")}
                  >
                    <GuiCopy id="copy0497.0" />
                  </button>
                )}
              </div>
            )}
            <nav
              className="global-project-session-tabs"
              aria-label="Contenu de la séance"
            >
              {["Documents", "Résumé"].map((tab) => (
                <button
                  type="button"
                  key={tab}
                  className={selectedSessionTab === tab ? "active" : ""}
                  onClick={() => setSelectedSessionTab(tab)}
                >
                  {tab === "Résumé" ? "Compte rendu" : tab}
                </button>
              ))}
            </nav>
            <div className="global-project-session-tab-body">
              {selectedSessionTab === "Documents" ? (
                <>
                  <div className="session-section-heading">
                    <div>
                      <span data-gui-copy="copy0498">
                        <GuiCopy id="copy0498.0" />
                      </span>
                      <h3 data-gui-copy="copy0499">
                        <GuiCopy id="copy0499.0" />
                      </h3>
                    </div>
                    {canImport && (
                      <label className="global-project-session-upload">
                        {sessionDocumentSaving
                          ? "Ajout…"
                          : "＋ Ajouter un document"}
                        <input
                          type="file"
                          accept=".doc,.docx,.xls,.xlsx,.pdf,.one,.onepkg,.step,.stp,.ipt,.iam,.dwg,.dxf,.zip"
                          disabled={sessionDocumentSaving}
                          onChange={(event) =>
                            void uploadSessionDocument(event)
                          }
                        />
                      </label>
                    )}
                  </div>
                  <div className="session-documents">
                    {selectedSession.documents?.length ? (
                      selectedSession.documents.map((document) => (
                        <article key={document.id}>
                          <i>
                            {document.originalName
                              .split(".")
                              .pop()
                              ?.slice(0, 8)
                              .toUpperCase() || "FICHIER"}
                          </i>
                          <div>
                            <b>{document.originalName}</b>
                            <span>
                              Ajouté par{" "}
                              {document.uploadedBy || "un participant"} ·{" "}
                              {new Date(document.createdAt).toLocaleDateString(
                                "fr-CH",
                              )}
                            </span>
                          </div>
                          {canExport ? (
                            <a
                              data-gui-copy="copy0500"
                              href={document.downloadUrl}
                              download={document.originalName}
                            >
                              <GuiCopy id="copy0500.0" />
                            </a>
                          ) : (
                            <small data-gui-copy="copy0501">
                              <GuiCopy id="copy0501.0" />
                            </small>
                          )}
                        </article>
                      ))
                    ) : (
                      <div
                        data-gui-copy="copy0502"
                        className="empty-session-docs"
                      >
                        <GuiCopy id="copy0502.0" />
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="global-project-session-report-header">
                    <div>
                      <span data-gui-copy="copy0503">
                        <GuiCopy id="copy0503.0" />
                      </span>
                      <b data-gui-copy="copy0504">
                        {selectedSession.reportStatus === "validated" ? (
                          <GuiCopy id="copy0504.0" />
                        ) : selectedSession.reportStatus === "submitted" ? (
                          <GuiCopy id="copy0504.1" />
                        ) : (
                          <GuiCopy id="copy0504.2" />
                        )}
                      </b>
                    </div>
                    {selectedSession.reportStatus === "validated" &&
                      selectedSession.reportValidatedAt && (
                        <small>
                          Validé le{" "}
                          {new Date(
                            selectedSession.reportValidatedAt,
                          ).toLocaleDateString("fr-CH")}
                        </small>
                      )}
                  </div>
                  <div className="session-summary-grid">
                    {globalProjectSessionReportFields.map((field) => (
                      <label key={field.key}>
                        <span>{field.label}</span>
                        <textarea
                          rows={4}
                          maxLength={8000}
                          value={sessionReportDraft[field.key]}
                          disabled={
                            !canEditSessionReport || sessionReportSaving
                          }
                          onChange={(event) =>
                            setSessionReportDraft((current) => ({
                              ...current,
                              [field.key]: event.target.value,
                            }))
                          }
                        />
                      </label>
                    ))}
                  </div>
                  {(canEditSessionReport || canValidateSessionReport) && (
                    <div className="global-project-session-report-actions">
                      {canEditSessionReport && (
                        <>
                          <button
                            data-gui-copy="copy0505"
                            type="button"
                            disabled={sessionReportSaving}
                            onClick={() => void saveSessionReport("draft")}
                          >
                            {sessionReportSaving ? (
                              <GuiCopy id="copy0505.0" />
                            ) : (
                              <GuiCopy id="copy0505.1" />
                            )}
                          </button>
                          <button
                            data-gui-copy="copy0506"
                            type="button"
                            className="primary"
                            disabled={sessionReportSaving}
                            onClick={() => void saveSessionReport("submitted")}
                          >
                            {sessionReportSaving ? (
                              <GuiCopy id="copy0506.0" />
                            ) : (
                              <GuiCopy id="copy0506.1" />
                            )}
                          </button>
                        </>
                      )}
                      {canValidateSessionReport && (
                        <button
                          data-gui-copy="copy0507"
                          type="button"
                          className="primary"
                          disabled={sessionReportSaving}
                          onClick={() => void saveSessionReport("validated")}
                        >
                          {sessionReportSaving ? (
                            <GuiCopy id="copy0507.0" />
                          ) : (
                            <GuiCopy id="copy0507.1" />
                          )}
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
              {sessionDetailFeedback && (
                <p className="global-project-session-feedback" role="status">
                  {sessionDetailFeedback}
                </p>
              )}
            </div>
          </section>
        </div>
      )}
      {moveRequest && (
        <GlobalMoveBrowser
          request={moveRequest}
          projects={allProjects}
          currentUserId={currentUserId}
          isGlobalAdmin={isGlobalAdmin}
          onMove={moveItem}
          onClose={() => setMoveRequest(null)}
        />
      )}
      {selectedTask && (
        <GlobalProjectTaskDetail
          project={project}
          task={selectedTask}
          currentUserId={currentUserId}
          canManage={canManage}
          canImport={canImport}
          canExport={canExport}
          onClose={() => setSelectedTaskId(null)}
          onClaimTask={onClaimTask}
          onUpdateTask={onUpdateTask}
          onAddTaskComment={onAddTaskComment}
          onUploadTaskDocument={onUploadTaskDocument}
        />
      )}
    </>
  );
}

function GlobalProjectTaskDetail({
  project,
  task,
  currentUserId,
  canManage,
  canImport,
  canExport,
  onClose,
  onClaimTask,
  onUpdateTask,
  onAddTaskComment,
  onUploadTaskDocument,
}: {
  project: GlobalProject;
  task: GlobalProjectTask;
  currentUserId: string;
  canManage: boolean;
  canImport: boolean;
  canExport: boolean;
  onClose: () => void;
  onClaimTask: MvpSharedProps["onClaimGlobalTask"];
  onUpdateTask: MvpSharedProps["onUpdateGlobalTask"];
  onAddTaskComment: MvpSharedProps["onAddGlobalTaskComment"];
  onUploadTaskDocument: MvpSharedProps["onUploadGlobalTaskDocument"];
}) {
  const [comment, setComment] = useState("");
  const [savingComment, setSavingComment] = useState(false);
  const [savingDocument, setSavingDocument] = useState(false);
  const submitComment = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!comment.trim()) return;
    setSavingComment(true);
    try {
      if (await onAddTaskComment(project.id, task.id, comment.trim()))
        setComment("");
    } finally {
      setSavingComment(false);
    }
  };
  const uploadDocument = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setSavingDocument(true);
    try {
      await onUploadTaskDocument(project.id, task.id, file);
    } finally {
      setSavingDocument(false);
    }
  };
  const canClaim =
    canManage &&
    project.status !== "archived" &&
    !task.assigneeUserId &&
    task.status !== "done";
  return (
    <div className="global-project-submodal-backdrop" onMouseDown={onClose}>
      <section
        className="mission-detail-popup global-project-task-detail-popup"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`global-project-task-${task.id}`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button
          data-gui-copy="copy0508"
          type="button"
          className="project-close"
          aria-label="Fermer le détail de la tâche"
          onClick={onClose}
        >
          <GuiCopy id="copy0508.0" />
        </button>
        <span className="mission-detail-label">
          {task.subject.toLocaleUpperCase("fr")} · {project.title}
        </span>
        <h2 id={`global-project-task-${task.id}`}>{task.title}</h2>
        <div className="mission-detail-data">
          <article>
            <small data-gui-copy="copy0509">
              <GuiCopy id="copy0509.0" />
            </small>
            <strong>
              {task.assigneeUserId === currentUserId
                ? "Vous"
                : task.assigneeName || "Libre · à prendre"}
            </strong>
          </article>
          <article>
            <small data-gui-copy="copy0510">
              <GuiCopy id="copy0510.0" />
            </small>
            <strong>
              {task.dueAt
                ? new Date(`${task.dueAt}T00:00:00`).toLocaleDateString("fr-CH")
                : "Sans échéance"}
            </strong>
          </article>
          <article>
            <small data-gui-copy="copy0511">
              <GuiCopy id="copy0511.0" />
            </small>
            <strong className={`global-project-priority ${task.priority}`}>
              {globalTaskPriorityLabels[task.priority]}
            </strong>
          </article>
        </div>
        {canClaim && (
          <button
            data-gui-copy="copy0512"
            type="button"
            className="global-project-task-claim global-project-task-claim-detail"
            onClick={() => void onClaimTask(project.id, task.id)}
          >
            <GuiCopy id="copy0512.0" />
          </button>
        )}
        <article className="global-project-task-detail-description">
          <span data-gui-copy="copy0513">
            <GuiCopy id="copy0513.0" />
          </span>
          <p>{task.description || "Aucune description renseignée."}</p>
        </article>
        <div className="global-project-task-detail-controls">
          <label data-gui-copy="copy1307">
            <GuiCopy id="copy1307.0" />
            <select
              aria-label={`Statut de la tâche ${task.title}`}
              value={task.status}
              disabled={!canManage || project.status === "archived"}
              onChange={(event) =>
                void onUpdateTask(project.id, task.id, {
                  status: event.target.value as GlobalProjectTask["status"],
                })
              }
            >
              {Object.entries(globalTaskStatusLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label data-gui-copy="copy1308">
            <GuiCopy id="copy1308.0" />
            <select
              aria-label={`Priorité de la tâche ${task.title}`}
              value={task.priority}
              disabled={!canManage || project.status === "archived"}
              onChange={(event) =>
                void onUpdateTask(project.id, task.id, {
                  priority: event.target.value as GlobalProjectTaskPriority,
                })
              }
            >
              {Object.entries(globalTaskPriorityLabels).map(
                ([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ),
              )}
            </select>
          </label>
        </div>
        <section className="global-project-task-shared-content">
          <header>
            <div>
              <span data-gui-copy="copy0514">
                <GuiCopy id="copy0514.0" />
              </span>
              <h3 data-gui-copy="copy0515">
                <GuiCopy id="copy0515.0" />
              </h3>
            </div>
            {canImport && (
              <label className="global-project-task-upload">
                {savingDocument ? "Envoi…" : "＋ Ajouter un document"}
                <input
                  type="file"
                  accept=".doc,.docx,.xls,.xlsx,.pdf,.one,.onepkg,.step,.stp,.ipt,.iam,.dwg,.dxf,.zip"
                  disabled={savingDocument || project.status === "archived"}
                  onChange={(event) => void uploadDocument(event)}
                />
              </label>
            )}
          </header>
          {task.documents.length ? (
            <ul>
              {task.documents.map((document) => (
                <li key={document.id}>
                  <span data-gui-copy="copy0516">
                    <GuiCopy id="copy0516.0" />
                  </span>
                  {canExport ? (
                    <a href={document.downloadUrl}>{document.originalName}</a>
                  ) : (
                    <b>{document.originalName}</b>
                  )}
                  <small>
                    {document.uploadedBy || "Participant"} ·{" "}
                    {new Date(document.createdAt).toLocaleDateString("fr-CH")}
                  </small>
                </li>
              ))}
            </ul>
          ) : (
            <p data-gui-copy="copy0517">
              <GuiCopy id="copy0517.0" />
            </p>
          )}
        </section>
        <section className="global-project-task-shared-content">
          <header>
            <div>
              <span data-gui-copy="copy0518">
                <GuiCopy id="copy0518.0" />
              </span>
              <h3 data-gui-copy="copy0519">
                <GuiCopy id="copy0519.0" />
              </h3>
            </div>
          </header>
          <form
            className="global-project-task-comment-form"
            onSubmit={(event) => void submitComment(event)}
          >
            <textarea
              maxLength={4000}
              rows={3}
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              placeholder="Ajouter une note ou un commentaire…"
              disabled={project.status === "archived"}
            />
            <button
              data-gui-copy="copy0520"
              type="submit"
              disabled={
                savingComment ||
                !comment.trim() ||
                project.status === "archived"
              }
            >
              {savingComment ? (
                <GuiCopy id="copy0520.0" />
              ) : (
                <GuiCopy id="copy0520.1" />
              )}
            </button>
          </form>
          {task.activity.length ? (
            <ol>
              {task.activity.map((event) => (
                <li key={event.id}>
                  <b>{event.actorName}</b>
                  <p>{event.summary}</p>
                  <time>
                    {new Date(event.createdAt).toLocaleString("fr-CH")}
                  </time>
                </li>
              ))}
            </ol>
          ) : (
            <p data-gui-copy="copy0521">
              <GuiCopy id="copy0521.0" />
            </p>
          )}
        </section>
      </section>
    </div>
  );
}

function MyGlobalTasksBoard({ shared }: { shared: MvpSharedProps }) {
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    null,
  );
  const [selectedSubjectName, setSelectedSubjectName] = useState<string | null>(
    null,
  );
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [filter, setFilter] = useState<
    "Tous" | "À traiter" | "En cours" | "Traités"
  >("Tous");
  const projects = groupAssignedTasksByProject<
    GlobalProjectTask,
    GlobalProject
  >(shared.globalProjects, shared.currentUser.id);
  const taskCount = projects.reduce(
    (count, group) =>
      count +
      group.subjects.reduce((sum, subject) => sum + subject.tasks.length, 0),
    0,
  );
  const selectedProject = projects.find(
    (group) => group.project.id === selectedProjectId,
  );
  const selectedSubject = selectedProject?.subjects.find(
    (subject) =>
      subject.name.toLocaleLowerCase("fr") ===
      selectedSubjectName?.toLocaleLowerCase("fr"),
  );
  const filteredTasks = (selectedSubject?.tasks || []).filter(
    (task) =>
      filter === "Tous" ||
      (filter === "À traiter" && task.status === "todo") ||
      (filter === "En cours" && task.status === "in_progress") ||
      (filter === "Traités" && task.status === "done"),
  );
  const selectedTask = selectedSubject?.tasks.find(
    (task) => task.id === selectedTaskId,
  );
  const canManage = (project: GlobalProject) =>
    project.status !== "archived" &&
    (shared.currentUser.role === "Admin Eurêka" ||
      project.createdBy === shared.currentUser.id ||
      project.myStatus === "accepted");
  return (
    <section className="mvp-workspace global-projects-board my-global-project-tasks">
      <div className="mvp-board-head">
        <div>
          <span data-gui-copy="copy0522">
            <GuiCopy id="copy0522.0" />
          </span>
          <h3 data-gui-copy="copy0523">
            <GuiCopy id="copy0523.0" />
          </h3>
          <p data-gui-copy="copy0524">
            <GuiCopy id="copy0524.0" />
          </p>
        </div>
        <strong>
          {taskCount} tâche{taskCount === 1 ? "" : "s"}
        </strong>
      </div>
      {!selectedProject ? (
        projects.length ? (
          <div className="global-project-task-subject-grid">
            {projects.map(({ project, subjects }) => {
              const count = subjects.reduce(
                (sum, subject) => sum + subject.tasks.length,
                0,
              );
              return (
                <article
                  className="global-project-task-subject-card"
                  key={project.id}
                >
                  <button
                    type="button"
                    className="global-project-task-subject-open"
                    onClick={() => {
                      setSelectedProjectId(project.id);
                      setSelectedSubjectName(null);
                    }}
                  >
                    <span>PROJET</span>
                    <strong>{project.title}</strong>
                    <small>
                      {count} tâche{count === 1 ? "" : "s"}
                    </small>
                    <em>Ouvrir le projet</em>
                  </button>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="global-project-empty">
            <b data-gui-copy="copy0525">
              <GuiCopy id="copy0525.0" />
            </b>
            <p data-gui-copy="copy0526">
              <GuiCopy id="copy0526.1" />
            </p>
          </div>
        )
      ) : !selectedSubject ? (
        <>
          <button
            type="button"
            className="global-project-tool-back"
            onClick={() => setSelectedProjectId(null)}
          >
            ← Tous les projets
          </button>
          <h4>{selectedProject.project.title}</h4>
          <div className="global-project-task-subject-grid">
            {selectedProject.subjects.map((subject) => (
              <article
                className="global-project-task-subject-card"
                key={subject.name.toLocaleLowerCase("fr")}
              >
                <button
                  type="button"
                  className="global-project-task-subject-open"
                  onClick={() => {
                    setSelectedSubjectName(subject.name);
                    setFilter("Tous");
                  }}
                >
                  <span>VOLET</span>
                  <strong>{subject.name}</strong>
                  <small>
                    {subject.tasks.length} tâche
                    {subject.tasks.length === 1 ? "" : "s"}
                  </small>
                  <em>Ouvrir le volet</em>
                </button>
              </article>
            ))}
          </div>
        </>
      ) : (
        <>
          <button
            type="button"
            className="global-project-tool-back"
            onClick={() => {
              setSelectedSubjectName(null);
              setSelectedTaskId(null);
            }}
          >
            ← Les volets de {selectedProject.project.title}
          </button>
          <h4>{selectedSubject.name}</h4>
          <div
            className="global-project-state-filters"
            aria-label="Filtrer les tâches"
          >
            {(["Tous", "À traiter", "En cours", "Traités"] as const).map(
              (option) => (
                <button
                  type="button"
                  className={filter === option ? "active" : ""}
                  key={option}
                  onClick={() => setFilter(option)}
                >
                  {option}
                </button>
              ),
            )}
          </div>
          {filteredTasks.length ? (
            <div className="global-project-my-task-grid">
              {filteredTasks.map((task) => (
                <button
                  type="button"
                  className="global-project-my-task-card"
                  key={task.id}
                  onClick={() => setSelectedTaskId(task.id)}
                >
                  <span>
                    <em>{task.subject}</em>
                    <i className={`priority ${task.priority}`}>
                      {globalTaskPriorityLabels[task.priority]}
                    </i>
                  </span>
                  <strong>{task.title}</strong>
                  <small>{selectedProject.project.title}</small>
                  <span className="global-project-my-task-footer">
                    <i className={task.status}>
                      {globalTaskStatusLabels[task.status]}
                    </i>
                    <time>
                      {task.dueAt
                        ? new Date(`${task.dueAt}T00:00:00`).toLocaleDateString(
                            "fr-CH",
                          )
                        : "Sans échéance"}
                    </time>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="global-project-empty">
              <b data-gui-copy="copy0525">
                <GuiCopy id="copy0525.0" />
              </b>
              <p data-gui-copy="copy0526">
                <GuiCopy id="copy0526.0" />
              </p>
            </div>
          )}
        </>
      )}
      {selectedProject && selectedTask && (
        <GlobalProjectTaskDetail
          project={selectedProject.project}
          task={selectedTask}
          currentUserId={shared.currentUser.id}
          canManage={canManage(selectedProject.project)}
          canImport={
            selectedProject.project.status !== "archived" &&
            (shared.currentUser.role === "Admin Eurêka" ||
              selectedProject.project.createdBy === shared.currentUser.id ||
              selectedProject.project.permissions?.find(
                (permission) => permission.userId === shared.currentUser.id,
              )?.canImport === true)
          }
          canExport={
            shared.currentUser.role === "Admin Eurêka" ||
            selectedProject.project.createdBy === shared.currentUser.id ||
            selectedProject.project.permissions?.find(
              (permission) => permission.userId === shared.currentUser.id,
            )?.canExport === true
          }
          onClose={() => setSelectedTaskId(null)}
          onClaimTask={shared.onClaimGlobalTask}
          onUpdateTask={shared.onUpdateGlobalTask}
          onAddTaskComment={shared.onAddGlobalTaskComment}
          onUploadTaskDocument={shared.onUploadGlobalTaskDocument}
        />
      )}
    </section>
  );
}

function MyGlobalNotebookBoard({ shared }: { shared: MvpSharedProps }) {
  const [noteOpen, setNoteOpen] = useState(false);
  const [moveRequest, setMoveRequest] = useState<GlobalMoveRequest | null>(
    null,
  );
  const [filter, setFilter] = useState<
    "Tous" | "À traiter" | "En cours" | "Traités"
  >("Tous");
  const [saving, setSaving] = useState(false);
  const [projectId, setProjectId] = useState("");
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const notes = shared.globalNotes.filter(
    (note) => note.authorUserId === shared.currentUser.id,
  );
  const projects = shared.globalProjects.filter(
    (project) =>
      project.status !== "archived" &&
      (shared.currentUser.role === "Admin Eurêka" ||
        project.createdBy === shared.currentUser.id ||
        project.myStatus === "accepted"),
  );
  const saveNote = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    try {
      if (
        await shared.onCreateGlobalNote({
          projectId: projectId || undefined,
          title: title.trim(),
          subject: subject.trim(),
          description: description.trim(),
        })
      ) {
        setNoteOpen(false);
        setProjectId("");
        setTitle("");
        setSubject("");
        setDescription("");
      }
    } finally {
      setSaving(false);
    }
  };
  const moveItem = async (
    request: GlobalMoveRequest,
    destination: GlobalMoveDestination,
  ) =>
    request.kind === "note"
      ? shared.onMoveGlobalNote(
          request.sourceProjectId,
          request.id,
          destination.projectId || undefined,
        )
      : false;
  return (
    <section className="mvp-workspace global-projects-board my-global-notebook">
      <div className="mvp-board-head">
        <div>
          <span data-gui-copy="copy0527">
            <GuiCopy id="copy0527.0" />
          </span>
          <h3 data-gui-copy="copy0528">
            <GuiCopy id="copy0528.0" />
          </h3>
          <p data-gui-copy="copy0529">
            <GuiCopy id="copy0529.1" />
          </p>
        </div>
        <strong>
          {notes.length} note{notes.length === 1 ? "" : "s"}
        </strong>
      </div>
      <div className="global-project-notes-toolbar">
        <span data-gui-copy="copy0530">
          <GuiCopy id="copy0530.1" />
        </span>
        <button
          data-gui-copy="copy0531"
          type="button"
          onClick={() => setNoteOpen(true)}
        >
          <GuiCopy id="copy0531.0" />
        </button>
      </div>
      <div
        className="global-project-state-filters"
        aria-label="Filtrer les notes"
      >
        {(["Tous", "À traiter", "En cours", "Traités"] as const).map(
          (option) => (
            <button
              type="button"
              className={filter === option ? "active" : ""}
              key={option}
              onClick={() => setFilter(option)}
            >
              {option}
            </button>
          ),
        )}
      </div>
      {notes.filter(
        (note) =>
          filter === "Tous" ||
          (filter === "À traiter" && note.status === "todo") ||
          (filter === "En cours" && note.status === "in_progress") ||
          (filter === "Traités" && note.status === "treated"),
      ).length ? (
        <div className="global-project-note-grid">
          {notes
            .filter(
              (note) =>
                filter === "Tous" ||
                (filter === "À traiter" && note.status === "todo") ||
                (filter === "En cours" && note.status === "in_progress") ||
                (filter === "Traités" && note.status === "treated"),
            )
            .map((note) => {
              const noteProject = shared.globalProjects.find(
                (project) => project.id === note.projectId,
              );
              const permission = noteProject?.permissions?.find(
                (item) => item.userId === shared.currentUser.id,
              );
              const canManage =
                shared.currentUser.role === "Admin Eurêka" ||
                noteProject?.createdBy === shared.currentUser.id;
              const canMove =
                !note.projectId || canManage || permission?.canMove === true;
              const canDelete =
                !note.projectId || canManage || permission?.canDelete === true;
              return (
                <article className="global-project-note-card" key={note.id}>
                  <GlobalNoteCard
                    note={note}
                    projectLabel={note.projectTitle}
                  />
                  <label data-gui-copy="copy1309">
                    <GuiCopy id="copy1309.0" />
                    <select
                      value={note.status}
                      disabled={
                        Boolean(note.projectId) &&
                        !canManage &&
                        permission?.canModify !== true
                      }
                      onChange={(event) =>
                        void shared.onUpdateGlobalNote(
                          note.projectId,
                          note.id,
                          event.target.value as
                            | "todo"
                            | "in_progress"
                            | "treated",
                        )
                      }
                    >
                      <option value="todo">À traiter</option>
                      <option value="in_progress">En cours</option>
                      <option value="treated">Traité</option>
                    </select>
                  </label>
                  <GlobalItemMenu
                    label={note.title}
                    canMove={canMove}
                    canDelete={canDelete}
                    onMove={() =>
                      setMoveRequest({
                        kind: "note",
                        id: note.id,
                        sourceProjectId: note.projectId,
                        label: note.title,
                        allowPersonal: true,
                      })
                    }
                    onDelete={() =>
                      void shared.onDeleteGlobalNote(note.projectId, note.id)
                    }
                  />
                </article>
              );
            })}
        </div>
      ) : (
        <div className="global-project-empty">
          <b data-gui-copy="copy0532">
            <GuiCopy id="copy0532.0" />
          </b>
          <p data-gui-copy="copy0533">
            <GuiCopy id="copy0533.0" />
          </p>
          <button
            data-gui-copy="copy0534"
            type="button"
            onClick={() => setNoteOpen(true)}
          >
            <GuiCopy id="copy0534.0" />
          </button>
        </div>
      )}
      {noteOpen && (
        <div
          className="global-project-submodal-backdrop"
          onMouseDown={() => !saving && setNoteOpen(false)}
        >
          <form
            className="global-project-submodal global-project-item-form"
            aria-labelledby="personal-note-title"
            onSubmit={(event) => void saveNote(event)}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header>
              <div>
                <span data-gui-copy="copy0535">
                  <GuiCopy id="copy0535.0" />
                </span>
                <h3 data-gui-copy="copy0536" id="personal-note-title">
                  <GuiCopy id="copy0536.0" />
                </h3>
              </div>
              <button
                data-gui-copy="copy0537"
                type="button"
                aria-label="Fermer"
                onClick={() => setNoteOpen(false)}
              >
                <GuiCopy id="copy0537.0" />
              </button>
            </header>
            <label data-gui-copy="copy1310">
              <GuiCopy id="copy1310.0" />
              <select
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
              >
                <option value="">Aucun projet — note personnelle</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.title}
                  </option>
                ))}
              </select>
            </label>
            <label data-gui-copy="copy1311">
              <GuiCopy id="copy1311.0" />
              <input
                autoFocus
                required
                maxLength={160}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Ex. Idée pour la prochaine séance"
              />
            </label>
            <label data-gui-copy="copy1312">
              <GuiCopy id="copy1312.0" />
              <input
                required
                maxLength={120}
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
                placeholder="Ex. Parcours utilisateur"
              />
            </label>
            <label data-gui-copy="copy1313">
              <GuiCopy id="copy1313.0" />
              <textarea
                required
                maxLength={8000}
                rows={6}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Décrivez librement l’idée ou le point à discuter."
              />
            </label>
            <footer>
              <button
                data-gui-copy="copy0538"
                type="button"
                disabled={saving}
                onClick={() => setNoteOpen(false)}
              >
                <GuiCopy id="copy0538.0" />
              </button>
              <button
                data-gui-copy="copy0539"
                type="submit"
                className="primary"
                disabled={
                  saving ||
                  !title.trim() ||
                  !subject.trim() ||
                  !description.trim()
                }
              >
                {saving ? (
                  <GuiCopy id="copy0539.0" />
                ) : (
                  <GuiCopy id="copy0539.1" />
                )}
              </button>
            </footer>
          </form>
        </div>
      )}
      {moveRequest && (
        <GlobalMoveBrowser
          request={moveRequest}
          projects={shared.globalProjects}
          currentUserId={shared.currentUser.id}
          isGlobalAdmin={shared.currentUser.role === "Admin Eurêka"}
          onMove={moveItem}
          onClose={() => setMoveRequest(null)}
        />
      )}
    </section>
  );
}

type PersonalChecklist = {
  id: string;
  name: string;
  items: GlobalProjectChecklistItem[];
  source_project_title?: string | null;
  updated_at?: string;
  local?: boolean;
  location?: string;
};

type ProjectToolRef = {
  id: string;
  name: string;
  project_id: string;
  project_title: string;
};

function MyPersonalChecklists({
  readOnly,
  projectId,
  initialSelectedId,
  linkedChecklists = [],
  onOpenLinked,
  canModify = true,
  canDelete = true,
  canCreate = true,
  showLegacy = false,
}: {
  readOnly: boolean;
  projectId?: string;
  initialSelectedId?: string;
  linkedChecklists?: ProjectToolRef[];
  onOpenLinked?: (item: ProjectToolRef) => void;
  canModify?: boolean;
  canDelete?: boolean;
  canCreate?: boolean;
  showLegacy?: boolean;
}) {
  const [checklists, setChecklists] = useState<PersonalChecklist[]>([]);
  const [legacyChecklists, setLegacyChecklists] = useState<PersonalChecklist[]>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [localError, setLocalError] = useState("");
  const [localReady, setLocalReady] = useState(false);
  const [editing, setEditing] = useState<PersonalChecklist | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialSelectedId || null,
  );
  const revision = useRef(0);
  const demo = Boolean(showLegacy && projectId?.startsWith("SIM-GLOBAL-"));
  const localKey =
    showLegacy && projectId ? `eureka-project-checklists:${projectId}` : null;
  const endpoint = projectId
    ? `/api/v1/global-projects/${projectId}/checklists`
    : "/api/v1/personal-checklists";
  useEffect(() => {
    if (!localKey) {
      setLocalReady(true);
      return;
    }
    setLocalReady(false);
    try {
      const stored = window.localStorage.getItem(localKey);
      const parsed = stored ? JSON.parse(stored) : [];
      if (
        !Array.isArray(parsed) ||
        !parsed.every(
          (checklist) =>
            checklist &&
            typeof checklist.id === "string" &&
            typeof checklist.name === "string" &&
            Array.isArray(checklist.items) &&
            checklist.items.every(
              (item: GlobalProjectChecklistItem) =>
                item &&
                typeof item.id === "string" &&
                typeof item.label === "string" &&
                typeof item.done === "boolean",
            ),
        )
      )
        throw new Error("Format des checklists locales invalide.");
      setLegacyChecklists(
        parsed.map((checklist: GlobalProjectChecklist) => ({
          ...checklist,
          local: true,
        })),
      );
      setLocalError("");
      setLocalReady(true);
    } catch (cause) {
      setLocalError(
        cause instanceof Error
          ? cause.message
          : "Chargement des checklists locales impossible.",
      );
    }
  }, [localKey]);
  const saveLocal = (items: PersonalChecklist[]) => {
    if (!localKey || !localReady) {
      setLocalError(
        "Impossible d’enregistrer sans avoir chargé les checklists locales.",
      );
      return false;
    }
    try {
      window.localStorage.setItem(
        localKey,
        JSON.stringify(items.map(({ local, ...checklist }) => checklist)),
      );
      setLegacyChecklists(items);
      setLocalError("");
      return true;
    } catch (cause) {
      setLocalError(
        cause instanceof Error
          ? cause.message
          : "Enregistrement local impossible.",
      );
      return false;
    }
  };
  const load = useCallback(
    async (silent = false) => {
      const started = revision.current;
      setError("");
      if (!silent) setLoading(true);
      if (demo) {
        setChecklists([]);
        setLoading(false);
        return;
      }
      try {
        const response = await fetch(endpoint, { cache: "no-store" });
        const data = await response.json();
        if (!response.ok)
          throw new Error(
            data.error || "Chargement des checklists impossible.",
          );
        if (started === revision.current) setChecklists(data.checklists);
      } catch (cause) {
        if (started === revision.current)
          setError(
            cause instanceof Error
              ? cause.message
              : "Chargement des checklists impossible.",
          );
      } finally {
        setLoading(false);
      }
    },
    [endpoint, demo],
  );
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!projectId || editing || saving) return;
    const timer = window.setInterval(() => void load(true), 30_000);
    return () => window.clearInterval(timer);
  }, [projectId, editing, saving, load]);
  const save = async (checklist: PersonalChecklist) => {
    if (checklist.local || (!checklist.id && demo)) {
      const next = {
        ...checklist,
        id: checklist.id || `checklist-${crypto.randomUUID()}`,
        local: true,
        location: checklist.location || "Boîte à outils",
      };
      return saveLocal(
        checklist.id
          ? legacyChecklists.map((item) =>
              item.id === checklist.id ? next : item,
            )
          : [...legacyChecklists, next],
      );
    }
    if (readOnly) {
      setError(
        "Les modifications sont désactivées en local pour protéger les données en ligne.",
      );
      return false;
    }
    revision.current += 1;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(
        checklist.id ? `${endpoint}/${checklist.id}` : endpoint,
        {
          method: checklist.id ? "PATCH" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: checklist.name,
            items: checklist.items,
            ...(projectId && checklist.id
              ? { updatedAt: checklist.updated_at }
              : {}),
          }),
        },
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Enregistrement impossible.");
      setChecklists((current) =>
        checklist.id
          ? current.map((item) =>
              item.id === checklist.id
                ? {
                    ...item,
                    name: data.name,
                    items: data.items,
                    updated_at: data.updated_at,
                  }
                : item,
            )
          : [
              {
                id: data.id,
                name: data.name,
                items: data.items,
                updated_at: data.updated_at,
              },
              ...current,
            ],
      );
      return true;
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Enregistrement impossible.",
      );
      return false;
    } finally {
      setSaving(false);
    }
  };
  const remove = async (checklist: PersonalChecklist) => {
    if (
      !window.confirm(
        `Supprimer la checklist « ${checklist.name} » ?${projectId && !checklist.local ? " Toutes ses utilisations et son historique seront également supprimés." : ""}`,
      )
    )
      return;
    if (checklist.local) {
      if (
        saveLocal(legacyChecklists.filter((item) => item.id !== checklist.id))
      )
        setSelectedId(null);
      return;
    }
    if (readOnly) {
      setError(
        "Les modifications sont désactivées en local pour protéger les données en ligne.",
      );
      return;
    }
    revision.current += 1;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`${endpoint}/${checklist.id}`, {
        method: "DELETE",
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Suppression impossible.");
      setChecklists((current) =>
        current.filter((item) => item.id !== checklist.id),
      );
      setSelectedId(null);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Suppression impossible.",
      );
    } finally {
      setSaving(false);
    }
  };
  const newLine = (): GlobalProjectChecklistItem => ({
    id: crypto.randomUUID(),
    label: "",
    done: false,
  });
  const selected = selectedId?.startsWith("local:")
    ? legacyChecklists.find((item) => item.id === selectedId.slice(6))
    : checklists.find((item) => item.id === selectedId);
  return (
    <section
      className={`global-project-toolbox${showLegacy ? " project-checklist-gallery" : ""}`}
    >
      <header>
        <div>
          <span data-gui-copy="copy0540">
            {projectId ? (
              <GuiCopy id="copy0540.0" />
            ) : (
              <GuiCopy id="copy0540.1" />
            )}
          </span>
          {(selected || !projectId) && (
            <h3>{selected ? selected.name : "Mes checklists"}</h3>
          )}
        </div>
        {!selectedId && (
          <button
            data-gui-copy="copy0541"
            type="button"
            className="primary"
            disabled={
              saving ||
              (readOnly && !demo) ||
              (demo && !localReady) ||
              !canCreate
            }
            onClick={() => setEditing({ id: "", name: "", items: [newLine()] })}
          >
            <GuiCopy id="copy0541.0" />
          </button>
        )}
      </header>
      {demo ? (
        <p data-gui-copy="copy0542">
          <GuiCopy id="copy0542.0" />
        </p>
      ) : (
        readOnly && (
          <p data-gui-copy="copy0543">
            <GuiCopy id="copy0543.0" />
          </p>
        )
      )}
      {error && (
        <p role="alert">
          {error}{" "}
          <button
            data-gui-copy="copy0544"
            type="button"
            onClick={() => void load()}
          >
            <GuiCopy id="copy0544.0" />
          </button>
        </p>
      )}
      {localError && <p role="alert">{localError}</p>}
      {selectedId && !initialSelectedId && (
        <button
          data-gui-copy="copy0545"
          type="button"
          className="global-project-tool-back"
          onClick={() => setSelectedId(null)}
        >
          <GuiCopy id="copy0545.0" />
        </button>
      )}
      {loading ? (
        <p data-gui-copy="copy0546">
          <GuiCopy id="copy0546.0" />
        </p>
      ) : selectedId && !selected ? (
        <p data-gui-copy="copy0547">
          <GuiCopy id="copy0547.0" />
        </p>
      ) : selected ? (
        <article className="global-project-checklist-card">
          <details className="global-item-actions">
            <summary
              data-gui-copy="copy0548"
              aria-label={`Actions pour ${selected.name}`}
            >
              <GuiCopy id="copy0548.0" />
            </summary>
            <div>
              <button
                data-gui-copy="copy0549"
                type="button"
                disabled={saving || (readOnly && !selected.local) || !canModify}
                onClick={() =>
                  setEditing({
                    ...selected,
                    items: selected.items.map((item) => ({ ...item })),
                  })
                }
              >
                <GuiCopy id="copy0549.0" />
              </button>
              <button
                data-gui-copy="copy0550"
                type="button"
                disabled={saving || (readOnly && !selected.local) || !canDelete}
                onClick={() => void remove(selected)}
              >
                <GuiCopy id="copy0550.0" />
              </button>
            </div>
          </details>
          {selected.local && (
            <p data-gui-copy="copy0551">
              <GuiCopy id="copy0551.0" />
            </p>
          )}
          {projectId ? (
            selected.local ? (
              <section className="project-checklist-uses">
                <button
                  data-gui-copy="copy0552"
                  type="button"
                  className="primary"
                  disabled
                >
                  <GuiCopy id="copy0552.0" />
                </button>
                <div className="global-project-checklist-template">
                  {selected.items.map((item) => (
                    <div key={item.id}>{item.label}</div>
                  ))}
                </div>
                <h4 data-gui-copy="copy0553">
                  <GuiCopy id="copy0553.0" />
                </h4>
                <p>
                  Pour utiliser cette checklist et partager son historique,
                  copiez-la dans un projet réel.{" "}
                  {demo ? (
                    "Ce projet de démonstration reste local."
                  ) : (
                    <button
                      data-gui-copy="copy0554"
                      type="button"
                      disabled={readOnly || !canCreate || saving}
                      onClick={() =>
                        void save({
                          ...selected,
                          id: "",
                          local: false,
                          items: selected.items.map((item) => ({
                            ...item,
                            done: false,
                          })),
                        }).then((ok) => {
                          if (ok) setSelectedId(null);
                        })
                      }
                    >
                      <GuiCopy id="copy0554.0" />
                    </button>
                  )}
                </p>
              </section>
            ) : (
              <ProjectChecklistUses
                key={selected.id}
                projectId={projectId}
                checklistId={selected.id}
                items={selected.items}
                readOnly={readOnly}
                canUse={canCreate}
              />
            )
          ) : (
            <div className="global-project-checklist-saved">
              {selected.items.map((item) => (
                <label key={item.id} className={item.done ? "done" : ""}>
                  <input
                    type="checkbox"
                    checked={item.done}
                    disabled={
                      saving || (readOnly && !selected.local) || !canModify
                    }
                    onChange={(event) =>
                      void save({
                        ...selected,
                        items: selected.items.map((line) =>
                          line.id === item.id
                            ? { ...line, done: event.target.checked }
                            : line,
                        ),
                      })
                    }
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          )}
        </article>
      ) : checklists.length ||
        legacyChecklists.length ||
        linkedChecklists.length ? (
        <div className="global-project-checklist-card-grid">
          {[...checklists, ...legacyChecklists].map((checklist) => (
            <article
              className="global-project-checklist-card"
              key={`${checklist.local ? "local" : "shared"}:${checklist.id}`}
            >
              <button
                type="button"
                className="global-project-checklist-card-open"
                onClick={() =>
                  setSelectedId(
                    checklist.local ? `local:${checklist.id}` : checklist.id,
                  )
                }
              >
                <i data-gui-copy="copy0555">
                  <GuiCopy id="copy0555.0" />
                </i>
                <span>
                  <small>
                    {checklist.local
                      ? "CHECKLIST LOCALE"
                      : checklist.source_project_title
                        ? `COPIE · ${checklist.source_project_title}`
                        : projectId
                          ? "CHECKLIST DU PROJET"
                          : "CHECKLIST PERSONNELLE"}
                  </small>
                  <strong>{checklist.name}</strong>
                  <em>
                    {projectId
                      ? `${checklist.items.length} étape${checklist.items.length === 1 ? "" : "s"}`
                      : `${checklist.items.filter((item) => item.done).length}/${checklist.items.length} validées`}
                  </em>
                </span>
              </button>
            </article>
          ))}
          {linkedChecklists.map((item) => (
            <article
              className="global-project-checklist-card"
              key={`${item.project_id}:${item.id}`}
            >
              <button
                type="button"
                className="global-project-checklist-card-open"
                onClick={() => onOpenLinked?.(item)}
              >
                <i data-gui-copy="copy0556">
                  <GuiCopy id="copy0556.0" />
                </i>
                <span>
                  <small>PROJET · {item.project_title}</small>
                  <strong>{item.name}</strong>
                  <em data-gui-copy="copy0557">
                    <GuiCopy id="copy0557.0" />
                  </em>
                </span>
              </button>
            </article>
          ))}
        </div>
      ) : (
        <p data-gui-copy="copy0558" className="global-project-overview-empty">
          <GuiCopy id="copy0558.0" />
        </p>
      )}
      {editing && (
        <div
          className="global-project-submodal-backdrop"
          onMouseDown={() => !saving && setEditing(null)}
        >
          <form
            className="global-project-submodal global-project-item-form"
            onMouseDown={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              void save(editing).then((ok) => {
                if (ok) setEditing(null);
              });
            }}
          >
            <header>
              <div>
                <span data-gui-copy="copy0559">
                  <GuiCopy id="copy0559.0" />
                </span>
                <h3 data-gui-copy="copy0560">
                  {editing.id ? (
                    <GuiCopy id="copy0560.0" />
                  ) : (
                    <GuiCopy id="copy0560.1" />
                  )}
                </h3>
              </div>
              <button
                data-gui-copy="copy0561"
                type="button"
                aria-label="Fermer"
                disabled={saving}
                onClick={() => setEditing(null)}
              >
                <GuiCopy id="copy0561.0" />
              </button>
            </header>
            {error && (
              <p role="alert">
                {error}{" "}
                <button
                  data-gui-copy="copy0562"
                  type="button"
                  onClick={() => {
                    setEditing(null);
                    void load();
                  }}
                >
                  <GuiCopy id="copy0562.0" />
                </button>
              </p>
            )}
            {localError && <p role="alert">{localError}</p>}
            <label data-gui-copy="copy1314">
              <GuiCopy id="copy1314.0" />
              <input
                required
                maxLength={120}
                value={editing.name}
                onChange={(event) =>
                  setEditing({ ...editing, name: event.target.value })
                }
              />
            </label>
            {editing.items.map((item, index) => (
              <div className="global-project-checklist-line" key={item.id}>
                <small>{index + 1}</small>
                <input
                  aria-label={`Ligne ${index + 1}`}
                  required
                  maxLength={180}
                  value={item.label}
                  onChange={(event) =>
                    setEditing({
                      ...editing,
                      items: editing.items.map((line) =>
                        line.id === item.id
                          ? { ...line, label: event.target.value }
                          : line,
                      ),
                    })
                  }
                />
                <button
                  data-gui-copy="copy0563"
                  type="button"
                  onClick={() =>
                    setEditing({
                      ...editing,
                      items: editing.items.filter(
                        (line) => line.id !== item.id,
                      ),
                    })
                  }
                  aria-label={`Supprimer la ligne ${index + 1}`}
                >
                  <GuiCopy id="copy0563.0" />
                </button>
              </div>
            ))}
            <button
              data-gui-copy="copy0564"
              type="button"
              disabled={editing.items.length >= 500}
              onClick={() =>
                setEditing({ ...editing, items: [...editing.items, newLine()] })
              }
            >
              <GuiCopy id="copy0564.0" />
            </button>
            <footer>
              <button
                data-gui-copy="copy0565"
                type="button"
                disabled={saving}
                onClick={() => setEditing(null)}
              >
                <GuiCopy id="copy0565.0" />
              </button>
              <button
                data-gui-copy="copy0566"
                type="submit"
                className="primary"
                disabled={
                  saving ||
                  !editing.name.trim() ||
                  !editing.items.length ||
                  editing.items.some((item) => !item.label.trim())
                }
              >
                {saving ? (
                  <GuiCopy id="copy0566.0" />
                ) : (
                  <GuiCopy id="copy0566.1" />
                )}
              </button>
            </footer>
          </form>
        </div>
      )}
    </section>
  );
}

type ProjectChecklistUse = {
  id: string;
  user_id: string | null;
  user_name: string;
  name: string;
  items: GlobalProjectChecklistItem[];
  status: "draft" | "completed";
  created_at: string;
  updated_at: string;
  completed_at: string | null;
};

function ProjectChecklistUses({
  projectId,
  checklistId,
  items,
  readOnly,
  canUse,
}: {
  projectId: string;
  checklistId: string;
  items: GlobalProjectChecklistItem[];
  readOnly: boolean;
  canUse: boolean;
}) {
  const [uses, setUses] = useState<ProjectChecklistUse[]>([]);
  const [editing, setEditing] = useState<ProjectChecklistUse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const endpoint = `/api/v1/global-projects/${projectId}/checklists/${checklistId}/uses`;
  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const data = await projectToolRequest(endpoint);
        setUses(data.uses);
        setError("");
      } catch (cause) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Chargement des utilisations impossible.",
        );
      } finally {
        setLoading(false);
      }
    },
    [endpoint],
  );
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (editing || busy) return;
    const timer = window.setInterval(() => void load(true), 30_000);
    return () => window.clearInterval(timer);
  }, [editing, busy, load]);
  const start = async () => {
    setBusy(true);
    setError("");
    try {
      const created = await projectToolRequest(endpoint, { method: "POST" });
      setEditing(created);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Création de l’utilisation impossible.",
      );
    } finally {
      setBusy(false);
    }
  };
  const saveUse = async (status: "draft" | "completed") => {
    if (!editing || !editing.name.trim()) return;
    setBusy(true);
    setError("");
    try {
      await projectToolRequest(`/api/v1/checklist-uses/${editing.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: editing.name,
          items: editing.items,
          status,
          updatedAt: editing.updated_at,
        }),
      });
      setEditing(null);
      await load();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Enregistrement impossible.",
      );
    } finally {
      setBusy(false);
    }
  };
  const cancelUse = async () => {
    if (
      !editing ||
      !window.confirm(
        "Annuler et supprimer définitivement cette utilisation, y compris son brouillon enregistré ?",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await projectToolRequest(`/api/v1/checklist-uses/${editing.id}`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ updatedAt: editing.updated_at }),
      });
      setEditing(null);
      await load();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Annulation impossible.",
      );
    } finally {
      setBusy(false);
    }
  };
  const drafts = uses.filter((use) => use.status === "draft"),
    history = uses.filter((use) => use.status === "completed");
  return (
    <section className="project-checklist-uses">
      {error && (
        <p role="alert">
          {error}{" "}
          {!editing && (
            <button
              data-gui-copy="copy0567"
              type="button"
              onClick={() => void load()}
            >
              <GuiCopy id="copy0567.0" />
            </button>
          )}
        </p>
      )}
      {editing ? (
        <div className="project-checklist-use-editor">
          <h4>Utilisation par {editing.user_name}</h4>
          <label data-gui-copy="copy1315">
            <GuiCopy id="copy1315.0" />
            <input
              required
              maxLength={120}
              value={editing.name}
              onChange={(event) =>
                setEditing({ ...editing, name: event.target.value })
              }
            />
          </label>
          <div className="global-project-checklist-saved">
            {editing.items.map((item) => (
              <label key={item.id} className={item.done ? "done" : ""}>
                <input
                  type="checkbox"
                  checked={item.done}
                  onChange={(event) =>
                    setEditing({
                      ...editing,
                      items: editing.items.map((line) =>
                        line.id === item.id
                          ? { ...line, done: event.target.checked }
                          : line,
                      ),
                    })
                  }
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
          <div className="project-checklist-use-actions">
            <button
              data-gui-copy="copy0568"
              type="button"
              disabled={busy}
              onClick={() => void cancelUse()}
            >
              <GuiCopy id="copy0568.0" />
            </button>
            <button
              data-gui-copy="copy0569"
              type="button"
              disabled={busy || !editing.name.trim()}
              onClick={() => void saveUse("draft")}
            >
              <GuiCopy id="copy0569.0" />
            </button>
            <button
              data-gui-copy="copy0570"
              type="button"
              className="primary"
              disabled={busy || !editing.name.trim()}
              onClick={() => void saveUse("completed")}
            >
              <GuiCopy id="copy0570.0" />
            </button>
          </div>
        </div>
      ) : (
        <>
          <button
            data-gui-copy="copy0571"
            type="button"
            className="primary"
            disabled={busy || readOnly || !canUse}
            onClick={() => void start()}
          >
            <GuiCopy id="copy0571.0" />
          </button>
          <div className="global-project-checklist-template">
            {items.map((item) => (
              <div key={item.id}>{item.label}</div>
            ))}
          </div>
          {drafts.length > 0 && (
            <>
              <h4 data-gui-copy="copy0572">
                <GuiCopy id="copy0572.0" />
              </h4>
              {drafts.map((use) => (
                <div className="project-checklist-use-row" key={use.id}>
                  <span>{use.name || "Utilisation sans nom"}</span>
                  <button
                    data-gui-copy="copy0573"
                    type="button"
                    disabled={readOnly || !canUse}
                    onClick={() =>
                      setEditing({
                        ...use,
                        items: use.items.map((item) => ({ ...item })),
                      })
                    }
                  >
                    <GuiCopy id="copy0573.0" />
                  </button>
                </div>
              ))}
            </>
          )}
        </>
      )}
      <h4 data-gui-copy="copy0574">
        <GuiCopy id="copy0574.0" />
      </h4>
      {loading ? (
        <p data-gui-copy="copy0575">
          <GuiCopy id="copy0575.0" />
        </p>
      ) : history.length ? (
        history.map((use) => (
          <details className="project-checklist-use-history" key={use.id}>
            <summary>
              <strong>{use.name}</strong> · {use.user_name} ·{" "}
              {new Date(use.completed_at || use.created_at).toLocaleString(
                "fr-FR",
              )}
            </summary>
            <div className="global-project-checklist-saved">
              {use.items.map((item) => (
                <label key={item.id} className={item.done ? "done" : ""}>
                  <input type="checkbox" checked={item.done} disabled />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          </details>
        ))
      ) : (
        <p data-gui-copy="copy0576">
          {error ? <GuiCopy id="copy0576.0" /> : <GuiCopy id="copy0576.1" />}
        </p>
      )}
    </section>
  );
}

type SharedNotebookNote = {
  id: string;
  title: string;
  subject: string;
  description: string;
  author_user_id: string;
  author_name: string;
  status: "todo" | "in_progress" | "treated";
};

async function projectToolRequest(path: string, options?: RequestInit) {
  const response = await fetch(path, { cache: "no-store", ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Opération impossible.");
  return data;
}

function SharedProjectNotebook({
  projectId,
  notebookId,
  readOnly,
  canCreate,
  canModify,
  canDelete,
  currentUserId,
}: {
  projectId: string;
  notebookId: string;
  readOnly: boolean;
  canCreate: boolean;
  canModify: boolean;
  canDelete: boolean;
  currentUserId: string;
}) {
  const [notes, setNotes] = useState<SharedNotebookNote[]>([]);
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError("");
      try {
        const data = await projectToolRequest(
          `/api/v1/global-projects/${projectId}/notebooks/${notebookId}/notes`,
        );
        setName(data.notebook.name);
        setNotes(data.notes);
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "Chargement impossible.",
        );
      } finally {
        setLoading(false);
      }
    },
    [projectId, notebookId],
  );
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (saving) return;
    const timer = window.setInterval(() => void load(true), 30_000);
    return () => window.clearInterval(timer);
  }, [saving, load]);
  const change = async (path: string, method: string, payload?: object) => {
    setSaving(true);
    setError("");
    try {
      await projectToolRequest(path, {
        method,
        headers: { "content-type": "application/json" },
        ...(payload ? { body: JSON.stringify(payload) } : {}),
      });
      await load();
      return true;
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Enregistrement impossible.",
      );
      return false;
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="global-project-toolbox global-project-note-tool">
      <header>
        <div>
          <span data-gui-copy="copy0577">
            <GuiCopy id="copy0577.0" />
          </span>
          <h3>{name || "Bloc-notes partagé"}</h3>
        </div>
      </header>
      {readOnly && (
        <p data-gui-copy="copy0578">
          <GuiCopy id="copy0578.0" />
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {canCreate && !readOnly && (
        <form
          className="global-project-tool-note-form"
          onSubmit={(event) => {
            event.preventDefault();
            void change(`/api/v1/global-projects/${projectId}/notes`, "POST", {
              notebookId,
              title,
              subject,
              description,
            }).then((ok) => {
              if (ok) {
                setTitle("");
                setSubject("");
                setDescription("");
              }
            });
          }}
        >
          <input
            required
            maxLength={160}
            value={title}
            placeholder="Titre de la note"
            onChange={(event) => setTitle(event.target.value)}
          />
          <input
            required
            maxLength={120}
            value={subject}
            placeholder="Sujet"
            onChange={(event) => setSubject(event.target.value)}
          />
          <textarea
            required
            maxLength={8000}
            rows={3}
            value={description}
            placeholder="Description"
            onChange={(event) => setDescription(event.target.value)}
          />
          <button
            data-gui-copy="copy0579"
            type="submit"
            className="primary"
            disabled={
              saving || !title.trim() || !subject.trim() || !description.trim()
            }
          >
            <GuiCopy id="copy0579.0" />
          </button>
        </form>
      )}
      {loading ? (
        <p data-gui-copy="copy0580">
          <GuiCopy id="copy0580.0" />
        </p>
      ) : notes.length ? (
        <div className="global-project-note-grid">
          {notes.map((note) => (
            <article className="global-project-note-card" key={note.id}>
              <span>{note.subject}</span>
              <h4>{note.title}</h4>
              <p>{note.description}</p>
              <small>Ajoutée par {note.author_name}</small>
              <label data-gui-copy="copy1316">
                <GuiCopy id="copy1316.0" />
                <select
                  value={note.status}
                  disabled={
                    readOnly ||
                    saving ||
                    (!canModify && note.author_user_id !== currentUserId)
                  }
                  onChange={(event) =>
                    void change(`/api/v1/global-notes/${note.id}`, "PATCH", {
                      status: event.target.value,
                    })
                  }
                >
                  <option value="todo">À traiter</option>
                  <option value="in_progress">En cours</option>
                  <option value="treated">Traité</option>
                </select>
              </label>
              {canDelete && !readOnly && (
                <button
                  data-gui-copy="copy0581"
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    if (window.confirm("Supprimer cette note ?"))
                      void change(`/api/v1/global-notes/${note.id}`, "DELETE");
                  }}
                >
                  <GuiCopy id="copy0581.0" />
                </button>
              )}
            </article>
          ))}
        </div>
      ) : (
        <p data-gui-copy="copy0582" className="global-project-overview-empty">
          <GuiCopy id="copy0582.0" />
        </p>
      )}
    </section>
  );
}

function ProjectNotebooks({
  projectId,
  readOnly,
  canCreate,
  canModify,
  canDelete,
  currentUserId,
}: {
  projectId: string;
  readOnly: boolean;
  canCreate: boolean;
  canModify: boolean;
  canDelete: boolean;
  currentUserId: string;
}) {
  const [notebooks, setNotebooks] = useState<{ id: string; name: string }[]>(
    [],
  );
  const [selected, setSelected] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await projectToolRequest(
        `/api/v1/global-projects/${projectId}/notebooks`,
      );
      setNotebooks(data.notebooks);
      setError("");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Chargement impossible.",
      );
    } finally {
      setLoading(false);
    }
  }, [projectId]);
  useEffect(() => {
    void load();
  }, [load]);
  if (selected)
    return (
      <>
        <button
          data-gui-copy="copy0583"
          type="button"
          className="global-project-tool-back"
          onClick={() => setSelected(null)}
        >
          <GuiCopy id="copy0583.0" />
        </button>
        <SharedProjectNotebook
          projectId={projectId}
          notebookId={selected}
          readOnly={readOnly}
          canCreate={canCreate}
          canModify={canModify}
          canDelete={canDelete}
          currentUserId={currentUserId}
        />
      </>
    );
  return (
    <section className="global-project-toolbox">
      <header>
        <div>
          <span data-gui-copy="copy0584">
            <GuiCopy id="copy0584.0" />
          </span>
          <h3 data-gui-copy="copy0585">
            <GuiCopy id="copy0585.0" />
          </h3>
        </div>
      </header>
      {error && <p role="alert">{error}</p>}
      {canCreate && !readOnly && (
        <form
          className="global-project-tool-note-form"
          onSubmit={(event) => {
            event.preventDefault();
            setSaving(true);
            setError("");
            void projectToolRequest(
              `/api/v1/global-projects/${projectId}/notebooks`,
              {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ name }),
              },
            )
              .then(async () => {
                setName("");
                await load();
              })
              .catch((cause) =>
                setError(
                  cause instanceof Error
                    ? cause.message
                    : "Création impossible.",
                ),
              )
              .finally(() => setSaving(false));
          }}
        >
          <input
            required
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Nom du bloc-notes"
          />
          <button
            data-gui-copy="copy0586"
            type="submit"
            className="primary"
            disabled={saving || !name.trim()}
          >
            <GuiCopy id="copy0586.0" />
          </button>
        </form>
      )}
      {loading ? (
        <p data-gui-copy="copy0587">
          <GuiCopy id="copy0587.0" />
        </p>
      ) : notebooks.length ? (
        <div className="global-project-tool-grid">
          {notebooks.map((notebook) => (
            <button
              type="button"
              className="global-project-tool-square"
              key={notebook.id}
              onClick={() => setSelected(notebook.id)}
            >
              <i data-gui-copy="copy0588">
                <GuiCopy id="copy0588.0" />
              </i>
              <strong>{notebook.name}</strong>
              <small data-gui-copy="copy0589">
                <GuiCopy id="copy0589.0" />
              </small>
              <b data-gui-copy="copy0590">
                <GuiCopy id="copy0590.0" />
              </b>
            </button>
          ))}
        </div>
      ) : (
        <p data-gui-copy="copy0591" className="global-project-overview-empty">
          <GuiCopy id="copy0591.0" />
        </p>
      )}
    </section>
  );
}

function MyToolbox({
  shared,
  readOnly,
}: {
  shared: MvpSharedProps;
  readOnly: boolean;
}) {
  const [tool, setTool] = useState<"notes" | "checklists" | null>(null);
  const [personalNotebook, setPersonalNotebook] = useState(false);
  const [selected, setSelected] = useState<ProjectToolRef | null>(null);
  const [projectTools, setProjectTools] = useState<{
    notebooks: ProjectToolRef[];
    checklists: ProjectToolRef[];
  }>({ notebooks: [], checklists: [] });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!tool) return;
    let active = true;
    setLoading(true);
    setError("");
    const refresh = () =>
      projectToolRequest("/api/v1/project-tools")
        .then((data) => {
          if (active) {
            setProjectTools(data);
            setError("");
          }
        })
        .catch((cause) => {
          if (active)
            setError(
              cause instanceof Error
                ? cause.message
                : "Chargement des outils de projet impossible.",
            );
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [tool]);
  const project = selected
    ? shared.globalProjects.find((item) => item.id === selected.project_id)
    : undefined;
  const permission = project?.permissions?.find(
    (item) => item.userId === shared.currentUser.id,
  );
  const admin = Boolean(
    project &&
    (shared.currentUser.role === "Admin Eurêka" ||
      project.createdBy === shared.currentUser.id),
  );
  const canCreate = Boolean(
    project &&
    project.status !== "archived" &&
    (admin || project.myStatus === "accepted"),
  );
  const canModify = Boolean(
    project &&
    project.status !== "archived" &&
    (admin || permission?.canModify),
  );
  const canDelete = Boolean(
    project &&
    project.status !== "archived" &&
    (admin || permission?.canDelete),
  );
  if (tool === "notes" && personalNotebook)
    return (
      <>
        <div className="mvp-workspace global-projects-board">
          <button
            data-gui-copy="copy0592"
            type="button"
            className="global-project-tool-back"
            onClick={() => setPersonalNotebook(false)}
          >
            <GuiCopy id="copy0592.0" />
          </button>
        </div>
        <MyGlobalNotebookBoard shared={shared} />
      </>
    );
  return (
    <section className="mvp-workspace global-projects-board">
      <div className="global-project-toolbox">
        {tool ? (
          <>
            <button
              type="button"
              className="global-project-tool-back"
              onClick={() => {
                if (selected) setSelected(null);
                else setTool(null);
              }}
            >
              ←{" "}
              {selected
                ? tool === "notes"
                  ? "Mes blocs-notes"
                  : "Mes checklists"
                : "Ma boîte à outils"}
            </button>
            {error && <p role="alert">{error}</p>}
            {selected && tool === "notes" ? (
              <SharedProjectNotebook
                projectId={selected.project_id}
                notebookId={selected.id}
                readOnly={readOnly}
                canCreate={canCreate}
                canModify={canModify}
                canDelete={canDelete}
                currentUserId={shared.currentUser.id}
              />
            ) : selected && tool === "checklists" ? (
              <MyPersonalChecklists
                key={`${selected.project_id}:${selected.id}`}
                projectId={selected.project_id}
                initialSelectedId={selected.id}
                readOnly={readOnly}
                canCreate={canCreate}
                canModify={canModify}
                canDelete={canDelete}
              />
            ) : tool === "notes" ? (
              <>
                <header>
                  <div>
                    <span data-gui-copy="copy0593">
                      <GuiCopy id="copy0593.0" />
                    </span>
                    <h3 data-gui-copy="copy0594">
                      <GuiCopy id="copy0594.0" />
                    </h3>
                  </div>
                </header>
                <div className="global-project-tool-grid">
                  <button
                    type="button"
                    className="global-project-tool-square"
                    onClick={() => setPersonalNotebook(true)}
                  >
                    <i data-gui-copy="copy0595">
                      <GuiCopy id="copy0595.0" />
                    </i>
                    <strong data-gui-copy="copy0596">
                      <GuiCopy id="copy0596.0" />
                    </strong>
                    <small data-gui-copy="copy0597">
                      <GuiCopy id="copy0597.0" />
                    </small>
                    <b data-gui-copy="copy0598">
                      <GuiCopy id="copy0598.0" />
                    </b>
                  </button>
                  {projectTools.notebooks.map((item) => (
                    <button
                      type="button"
                      className="global-project-tool-square"
                      key={`${item.project_id}:${item.id}`}
                      onClick={() => setSelected(item)}
                    >
                      <i data-gui-copy="copy0599">
                        <GuiCopy id="copy0599.0" />
                      </i>
                      <strong>{item.name}</strong>
                      <small>Projet · {item.project_title}</small>
                      <b data-gui-copy="copy0600">
                        <GuiCopy id="copy0600.0" />
                      </b>
                    </button>
                  ))}
                </div>
                {loading && (
                  <p data-gui-copy="copy0601">
                    <GuiCopy id="copy0601.0" />
                  </p>
                )}
              </>
            ) : (
              <MyPersonalChecklists
                readOnly={readOnly}
                linkedChecklists={projectTools.checklists}
                onOpenLinked={setSelected}
              />
            )}
          </>
        ) : (
          <>
            <header>
              <div>
                <span data-gui-copy="copy0602">
                  <GuiCopy id="copy0602.0" />
                </span>
                <h3 data-gui-copy="copy0603">
                  <GuiCopy id="copy0603.0" />
                </h3>
              </div>
            </header>
            <div className="global-project-tool-grid">
              <button
                type="button"
                className="global-project-tool-square"
                onClick={() => setTool("notes")}
              >
                <i data-gui-copy="copy0604">
                  <GuiCopy id="copy0604.0" />
                </i>
                <strong data-gui-copy="copy0605">
                  <GuiCopy id="copy0605.0" />
                </strong>
                <small data-gui-copy="copy0606">
                  <GuiCopy id="copy0606.0" />
                </small>
                <b data-gui-copy="copy0607">
                  <GuiCopy id="copy0607.0" />
                </b>
              </button>
              <button
                type="button"
                className="global-project-tool-square"
                onClick={() => setTool("checklists")}
              >
                <i data-gui-copy="copy0608">
                  <GuiCopy id="copy0608.0" />
                </i>
                <strong data-gui-copy="copy0609">
                  <GuiCopy id="copy0609.0" />
                </strong>
                <small data-gui-copy="copy0610">
                  <GuiCopy id="copy0610.0" />
                </small>
                <b data-gui-copy="copy0611">
                  <GuiCopy id="copy0611.0" />
                </b>
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function QuickAccessHome({
  accesses,
  onNavigate,
  onRemove,
  copy,
}: {
  accesses: string[];
  onNavigate: (section: string) => void;
  onRemove: (section: string) => void;
  copy: {
    heading: string;
    title: string;
    icon: string;
    open: string;
    remove: string;
  };
}) {
  return (
    <section className="freelance-quick-home admin-quick-home">
      <div>
        <span data-gui-copy={copy.heading.split(".")[0]}>
          <GuiCopy id={copy.heading} />
        </span>
        <h3 data-gui-copy={copy.title.split(".")[0]}>
          <GuiCopy id={copy.title} />
        </h3>
      </div>
      <div className="freelance-quick-grid">
        {accesses.map((access) => (
          <div className="quick-card-wrap" key={access}>
            <button type="button" onClick={() => onNavigate(access)}>
              <i data-gui-copy={copy.icon.split(".")[0]}>
                <GuiCopy id={copy.icon} />
              </i>
              <b>{access}</b>
              <small data-gui-copy={copy.open.split(".")[0]}>
                <GuiCopy id={copy.open} />
              </small>
            </button>
            <button
              type="button"
              data-gui-copy={copy.remove.split(".")[0]}
              className="quick-remove"
              aria-label={`Supprimer ${access}`}
              onClick={() => onRemove(access)}
            >
              <GuiCopy id={copy.remove} />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

function AdminEurekaPortal({
  active,
  shared,
  onNavigate,
  requestedProjectId,
  onConsumeRequestedProject,
}: {
  active: string;
  shared: MvpSharedProps;
  onNavigate: (value: string) => void;
  requestedProjectId?: string | null;
  onConsumeRequestedProject?: () => void;
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [tradeName, setTradeName] = useState("");
  const [adminName, setAdminName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("admin_metier");
  const [inviteTrade, setInviteTrade] = useState("");
  const [quick, setQuick] = useState(["Projets", "Métiers", "Utilisateurs"]);
  const [adminAccountOpen, setAdminAccountOpen] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [postalAddress, setPostalAddress] = useState("");
  const [localPart, setLocalPart] = useState("");
  const [accountPassword, setAccountPassword] = useState("");
  const [accountError, setAccountError] = useState("");
  const [accountSaving, setAccountSaving] = useState(false);
  const [createdAccount, setCreatedAccount] = useState("");
  const suggestLocalPart = (first: string, last: string) =>
    `${first}.${last}`
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ".")
      .replace(/^\.|\.$/g, "");
  const createAdminAccount = async (
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    setAccountSaving(true);
    setAccountError("");
    try {
      const result = await shared.onCreateAdminAccount({
        firstName,
        lastName,
        address: postalAddress,
        localPart,
        password: accountPassword,
      });
      if (result.error) setAccountError(result.error);
      else if (result.email) {
        setCreatedAccount(result.email);
        setAccountPassword("");
      } else setAccountError("La création du compte n’a pas été confirmée.");
    } catch (error) {
      setAccountError(
        error instanceof Error
          ? error.message
          : "Création du compte impossible.",
      );
    } finally {
      setAccountSaving(false);
    }
  };
  const [selectedTrade, setSelectedTrade] = useState<PlatformTrade | null>(
    null,
  );
  const [selectedTradeTab, setSelectedTradeTab] = useState("admins");
  const [assignmentTarget, setAssignmentTarget] = useState<PlatformUser | null>(
    null,
  );
  const [assignmentTrade, setAssignmentTrade] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: "user" | "trade" | "invitation";
    id: string;
    name: string;
  } | null>(null);
  const isPendingUser = (user: PlatformUser) =>
    isPendingPlatformUser(user, shared.adminInvitations);
  const activeUsers = shared.users.filter((user) => !isPendingUser(user));
  const pendingUsers = shared.users.filter(isPendingUser);
  return (
    <div className="simple-page">
      <div className="role-top">
        <EurekaLogo />
      </div>
      <div className="simple-heading">
        <span data-gui-copy="copy0612">
          <GuiCopy id="copy0612.0" />
        </span>
        <h2>{active}</h2>
        <i></i>
        <p data-gui-copy="copy0613">
          <GuiCopy id="copy0613.0" />
        </p>
      </div>
      {active === "Accueil" && (
        <QuickAccessHome
          accesses={quick}
          onNavigate={onNavigate}
          onRemove={(item) =>
            setQuick((current) => current.filter((value) => value !== item))
          }
          copy={{
            heading: "copy0614.0",
            title: "copy0615.0",
            icon: "copy0616.0",
            open: "copy0617.0",
            remove: "copy0618.0",
          }}
        />
      )}
      {active === "Finance" && (
        <section className="mvp-workspace">
          <div className="mvp-board-head">
            <div>
              <span data-gui-copy="copy0619">
                <GuiCopy id="copy0619.0" />
              </span>
              <h3 data-gui-copy="copy0620">
                <GuiCopy id="copy0620.0" />
              </h3>
            </div>
          </div>
          <CommissionSettings />
          <p className="mvp-empty">
            Les graphiques par métier seront disponibles lorsque les
            transactions simulées seront en place.
          </p>
        </section>
      )}
      {active === "Projets" && (
        <GlobalProjectsBoard
          shared={shared}
          requestedProjectId={requestedProjectId}
          onConsumeRequestedProject={onConsumeRequestedProject}
        />
      )}
      {active === "Métiers" && (
        <section className="mvp-workspace trade-workspace">
          <div className="mvp-board-head">
            <div>
              <span data-gui-copy="copy0622">
                <GuiCopy id="copy0622.0" />
              </span>
              <h3 data-gui-copy="copy0623">
                <GuiCopy id="copy0623.0" />
              </h3>
            </div>
          </div>
          <div className="mvp-card-grid">
            {shared.trades.map((trade) => (
              <article
                className="global-project-task-subject-card"
                key={trade.id}
              >
                <button
                  type="button"
                  className="global-project-task-subject-open"
                  onClick={() => setSelectedTrade(trade)}
                >
                  <span data-gui-copy="copy0624">
                    <GuiCopy id="copy0624.0" />
                  </span>
                  <strong>{trade.name}</strong>
                  <small>
                    {shared.users.some(
                      (user) =>
                        user.tradeId === trade.id &&
                        user.role === "Admin métier",
                    )
                      ? `Admin Métier · ${trade.adminName}`
                      : "Aucun Admin métier actif"}
                  </small>
                  <em data-gui-copy="copy0625">
                    <GuiCopy id="copy0625.0" />
                  </em>
                </button>
                <details className="global-item-actions">
                  <summary
                    data-gui-copy="copy0626"
                    aria-label={`Actions pour le métier ${trade.name}`}
                    title="Actions"
                  >
                    <GuiCopy id="copy0626.0" />
                  </summary>
                  <div>
                    <button
                      data-gui-copy="copy0627"
                      type="button"
                      onClick={(event) => {
                        event.currentTarget
                          .closest("details")
                          ?.removeAttribute("open");
                        setDeleteTarget({
                          kind: "trade",
                          id: trade.id,
                          name: trade.name,
                        });
                      }}
                    >
                      <GuiCopy id="copy0627.0" />
                    </button>
                  </div>
                </details>
              </article>
            ))}
            <button
              className="mvp-add-card"
              onClick={() => {
                setTradeName("");
                setCreateOpen(true);
              }}
            >
              <b data-gui-copy="copy0628">
                <GuiCopy id="copy0628.0" />
              </b>
              <span data-gui-copy="copy0629">
                <GuiCopy id="copy0629.0" />
              </span>
            </button>
          </div>
        </section>
      )}
      {active === "Utilisateurs" && (
        <section className="mvp-workspace">
          <div className="mvp-board-head">
            <div>
              <span data-gui-copy="copy0630">
                <GuiCopy id="copy0630.0" />
              </span>
              <h3 data-gui-copy="copy0631">
                <GuiCopy id="copy0631.0" />
              </h3>
              <p>{activeUsers.length} comptes actifs</p>
            </div>
            <span className="admin-account-actions">
              <button
                data-gui-copy="copy0632"
                onClick={() => {
                  setFirstName("");
                  setLastName("");
                  setPostalAddress("");
                  setLocalPart("");
                  setAccountPassword("");
                  setAccountError("");
                  setCreatedAccount("");
                  setAdminAccountOpen(true);
                }}
              >
                <GuiCopy id="copy0632.0" />
              </button>{" "}
              <button
                data-gui-copy="copy0633"
                onClick={() => {
                  setAdminName("");
                  setAdminEmail("");
                  setInviteRole("admin_eureka");
                  setInviteOpen(true);
                }}
              >
                <GuiCopy id="copy0633.0" />
              </button>
            </span>
          </div>
          <div className="platform-user-list">
            {activeUsers.map((user) => (
              <article key={`${user.id}-${user.membershipId || user.role}`}>
                <i>
                  {user.name
                    .split(" ")
                    .map((part) => part[0])
                    .join("")
                    .slice(0, 2)}
                </i>
                <div>
                  <b>{user.name}</b>
                  <small>
                    {user.eurekaEmail || user.email} ·{" "}
                    {user.role === "En attente"
                      ? "Métier à attribuer"
                      : user.tradeName}{" "}
                    · {user.status === "suspended" ? "Suspendu" : "Actif"}
                  </small>
                </div>
                <em>
                  {user.role === "En attente"
                    ? "Sans rôle"
                    : user.role === "Admin métier"
                      ? "Admin Métier"
                      : user.role}
                </em>
                <span className="platform-actions">
                  {user.id !== shared.currentUser.id &&
                    user.role !== "Admin métier" &&
                    user.role !== "Admin Eurêka" && (
                      <button
                        data-gui-copy="copy0634"
                        onClick={() => {
                          setAssignmentTarget(user);
                          setAssignmentTrade(shared.trades[0]?.id || "");
                        }}
                      >
                        <GuiCopy id="copy0634.0" />
                      </button>
                    )}
                  {user.id !== shared.currentUser.id && (
                    <button
                      data-gui-copy="copy0635"
                      onClick={() => {
                        const next =
                          user.status === "suspended" ? "active" : "suspended";
                        if (
                          window.confirm(
                            next === "suspended"
                              ? "Suspendre ce compte ?"
                              : "Réactiver ce compte ?",
                          )
                        )
                          shared.onUserStatus(user.id, next);
                      }}
                    >
                      {user.status === "suspended" ? (
                        <GuiCopy id="copy0635.0" />
                      ) : (
                        <GuiCopy id="copy0635.1" />
                      )}
                    </button>
                  )}
                  <button
                    data-gui-copy="copy0636"
                    className="danger-action"
                    disabled={user.id === shared.currentUser.id}
                    onClick={() =>
                      setDeleteTarget({
                        kind: "user",
                        id: user.id,
                        name: user.name,
                      })
                    }
                  >
                    {user.id === shared.currentUser.id ? (
                      <GuiCopy id="copy0636.0" />
                    ) : (
                      <GuiCopy id="copy0636.1" />
                    )}
                  </button>
                </span>
              </article>
            ))}
          </div>
          <div className="mvp-board-head">
            <div>
              <span data-gui-copy="copy0637">
                <GuiCopy id="copy0637.0" />
              </span>
              <h3 data-gui-copy="copy0638">
                <GuiCopy id="copy0638.0" />
              </h3>
              <p>
                {pendingUsers.length + shared.adminInvitations.length} éléments
              </p>
            </div>
          </div>
          {shared.adminInvitations.length > 0 && (
            <div className="platform-user-list">
              {shared.adminInvitations.map((invitation) => (
                <article key={invitation.id}>
                  <i>
                    {invitation.name
                      .split(" ")
                      .map((part) => part[0])
                      .join("")
                      .slice(0, 2)}
                  </i>
                  <div>
                    <b>{invitation.name}</b>
                    <small>
                      {invitation.email || "Adresse à compléter"} ·{" "}
                      {invitation.tradeName}
                    </small>
                  </div>
                  <em>{invitation.role} · Invitation</em>
                  <span className="platform-actions">
                    {invitation.accountUserId ? (
                      <>
                        <button
                          data-gui-copy="copy0639"
                          onClick={() =>
                            shared.onDecideAdminInvitation(
                              invitation.id,
                              "rejected",
                              invitation.accountUserId,
                            )
                          }
                        >
                          <GuiCopy id="copy0639.0" />
                        </button>
                        <button
                          data-gui-copy="copy0640"
                          className="primary"
                          onClick={() => {
                            if (
                              window.confirm(
                                `Accepter ${invitation.name} comme ${invitation.role} ?`,
                              )
                            )
                              shared.onDecideAdminInvitation(
                                invitation.id,
                                "accepted",
                                invitation.accountUserId,
                              );
                          }}
                        >
                          <GuiCopy id="copy0640.0" />
                        </button>
                      </>
                    ) : (
                      <small data-gui-copy="copy0641">
                        <GuiCopy id="copy0641.0" />
                      </small>
                    )}
                    <button
                      data-gui-copy="copy0642"
                      className="danger-action"
                      onClick={() =>
                        setDeleteTarget({
                          kind: "invitation",
                          id: invitation.id,
                          name: invitation.name,
                        })
                      }
                    >
                      <GuiCopy id="copy0642.0" />
                    </button>
                  </span>
                </article>
              ))}
            </div>
          )}
          {pendingUsers.length > 0 && (
            <div className="platform-user-list">
              {pendingUsers.map((user) => (
                <article key={user.id}>
                  <i>
                    {user.name
                      .split(" ")
                      .map((part) => part[0])
                      .join("")
                      .slice(0, 2)}
                  </i>
                  <div>
                    <b>{user.name}</b>
                    <small>
                      {user.eurekaEmail || user.email} · Compte sans rôle actif
                    </small>
                  </div>
                  <em data-gui-copy="copy0643">
                    <GuiCopy id="copy0643.0" />
                  </em>
                  <button
                    data-gui-copy="copy0644"
                    onClick={() => {
                      setAssignmentTarget(user);
                      setAssignmentTrade(shared.trades[0]?.id || "");
                    }}
                  >
                    <GuiCopy id="copy0644.0" />
                  </button>
                  <button
                    data-gui-copy="copy0645"
                    className="danger-action"
                    onClick={() =>
                      setDeleteTarget({
                        kind: "user",
                        id: user.id,
                        name: user.name,
                      })
                    }
                  >
                    <GuiCopy id="copy0645.0" />
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
      {createOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={() => setCreateOpen(false)}
        >
          <section
            className="modal trade-modal mvp-small-modal"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <span data-gui-copy="copy0646">
                  <GuiCopy id="copy0646.0" />
                </span>
                <h2 data-gui-copy="copy0647">
                  <GuiCopy id="copy0647.0" />
                </h2>
              </div>
              <button
                data-gui-copy="copy0648"
                onClick={() => setCreateOpen(false)}
              >
                <GuiCopy id="copy0648.0" />
              </button>
            </div>
            <label data-gui-copy="copy1317">
              <GuiCopy id="copy1317.0" />
              <input
                autoFocus
                value={tradeName}
                onChange={(e) => setTradeName(e.target.value)}
              />
            </label>
            <p data-gui-copy="copy0649">
              <GuiCopy id="copy0649.0" />
            </p>
            <div className="modal-actions">
              <button
                data-gui-copy="copy0650"
                onClick={() => setCreateOpen(false)}
              >
                <GuiCopy id="copy0650.0" />
              </button>
              <button
                data-gui-copy="copy0651"
                className="primary"
                disabled={!tradeName.trim()}
                onClick={() => {
                  shared.onCreateTrade(tradeName.trim());
                  setCreateOpen(false);
                }}
              >
                <GuiCopy id="copy0651.0" />
              </button>
            </div>
          </section>
        </div>
      )}
      {adminAccountOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={() => {
            if (!accountSaving) setAdminAccountOpen(false);
          }}
        >
          <form
            className="modal mvp-small-modal"
            onMouseDown={(event) => event.stopPropagation()}
            onSubmit={(event) => void createAdminAccount(event)}
          >
            <div className="modal-head">
              <div>
                <span data-gui-copy="copy0652">
                  <GuiCopy id="copy0652.0" />
                </span>
                <h2 data-gui-copy="copy0653">
                  <GuiCopy id="copy0653.0" />
                </h2>
              </div>
              <button
                data-gui-copy="copy0654"
                type="button"
                disabled={accountSaving}
                onClick={() => setAdminAccountOpen(false)}
              >
                <GuiCopy id="copy0654.0" />
              </button>
            </div>
            {createdAccount ? (
              <>
                <p>
                  Compte créé : <b>{createdAccount}</b>. Transmettez le mot de
                  passe temporaire de manière sécurisée, puis attribuez un
                  métier depuis la liste des utilisateurs.
                </p>
                <div className="modal-actions">
                  <button
                    data-gui-copy="copy0655"
                    type="button"
                    onClick={() => setAdminAccountOpen(false)}
                  >
                    <GuiCopy id="copy0655.0" />
                  </button>
                </div>
              </>
            ) : (
              <>
                <label data-gui-copy="copy1318">
                  <GuiCopy id="copy1318.0" />
                  <input
                    required
                    maxLength={60}
                    value={firstName}
                    onChange={(event) => {
                      setFirstName(event.target.value);
                      setLocalPart(
                        suggestLocalPart(event.target.value, lastName),
                      );
                    }}
                  />
                </label>
                <label data-gui-copy="copy1319">
                  <GuiCopy id="copy1319.0" />
                  <input
                    required
                    maxLength={60}
                    value={lastName}
                    onChange={(event) => {
                      setLastName(event.target.value);
                      setLocalPart(
                        suggestLocalPart(firstName, event.target.value),
                      );
                    }}
                  />
                </label>
                <label data-gui-copy="copy1320">
                  <GuiCopy id="copy1320.0" />
                  <input
                    required
                    maxLength={500}
                    value={postalAddress}
                    onChange={(event) => setPostalAddress(event.target.value)}
                  />
                </label>
                <label data-gui-copy="copy1321">
                  <GuiCopy id="copy1321.0" />
                  <input
                    required
                    maxLength={64}
                    pattern="[a-z0-9]+(([.]|_|-)[a-z0-9]+)*"
                    value={localPart}
                    onChange={(event) =>
                      setLocalPart(event.target.value.toLowerCase())
                    }
                  />
                  <small data-gui-copy="copy0656">
                    <GuiCopy id="copy0656.0" />
                  </small>
                </label>
                <label data-gui-copy="copy1322">
                  <GuiCopy id="copy1322.0" />
                  <input
                    required
                    type="password"
                    autoComplete="new-password"
                    minLength={10}
                    maxLength={128}
                    value={accountPassword}
                    onChange={(event) => setAccountPassword(event.target.value)}
                  />
                  <small data-gui-copy="copy0657">
                    <GuiCopy id="copy0657.0" />
                  </small>
                </label>
                {accountError && <p role="alert">{accountError}</p>}
                <div className="modal-actions">
                  <button
                    data-gui-copy="copy0658"
                    type="button"
                    disabled={accountSaving}
                    onClick={() => setAdminAccountOpen(false)}
                  >
                    <GuiCopy id="copy0658.0" />
                  </button>
                  <button
                    data-gui-copy="copy0659"
                    className="primary"
                    type="submit"
                    disabled={
                      accountSaving ||
                      !firstName.trim() ||
                      !lastName.trim() ||
                      !postalAddress.trim() ||
                      !localPart ||
                      accountPassword.length < 10 ||
                      !/\d/.test(accountPassword)
                    }
                  >
                    {accountSaving ? (
                      <GuiCopy id="copy0659.0" />
                    ) : (
                      <GuiCopy id="copy0659.1" />
                    )}
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      )}
      {inviteOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={() => setInviteOpen(false)}
        >
          <section
            className="modal mvp-small-modal"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <span data-gui-copy="copy0660">
                  <GuiCopy id="copy0660.0" />
                </span>
                <h2 data-gui-copy="copy0661">
                  <GuiCopy id="copy0661.0" />
                </h2>
              </div>
              <button
                data-gui-copy="copy0662"
                onClick={() => setInviteOpen(false)}
              >
                <GuiCopy id="copy0662.0" />
              </button>
            </div>
            <label data-gui-copy="copy1323">
              <GuiCopy id="copy1323.0" />
              <input
                value={adminName}
                onChange={(e) => setAdminName(e.target.value)}
              />
            </label>
            <label data-gui-copy="copy1324">
              <GuiCopy id="copy1324.0" />
              <input
                type="email"
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
              />
            </label>
            <label data-gui-copy="copy1325">
              <GuiCopy id="copy1325.0" />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
              >
                <option value="admin_eureka">Admin global</option>
              </select>
            </label>
            {inviteRole === "admin_metier" && (
              <label data-gui-copy="copy1326">
                <GuiCopy id="copy1326.0" />
                <select
                  value={inviteTrade}
                  onChange={(e) => setInviteTrade(e.target.value)}
                >
                  {shared.trades.map((trade) => (
                    <option key={trade.id} value={trade.id}>
                      {trade.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="modal-actions">
              <button
                data-gui-copy="copy0663"
                onClick={() => setInviteOpen(false)}
              >
                <GuiCopy id="copy0663.0" />
              </button>
              <button
                data-gui-copy="copy0664"
                className="primary"
                disabled={
                  !adminName.trim() ||
                  !adminEmail.includes("@") ||
                  (inviteRole === "admin_metier" && !inviteTrade)
                }
                onClick={() => {
                  shared.onInviteAdmin({
                    displayName: adminName.trim(),
                    email: adminEmail.trim(),
                    role: inviteRole,
                    tradeId:
                      inviteRole === "admin_metier" ? inviteTrade : undefined,
                  });
                  setInviteOpen(false);
                }}
              >
                <GuiCopy id="copy0664.0" />
              </button>
            </div>
          </section>
        </div>
      )}
      {selectedTrade && (
        <div
          className="modal-backdrop"
          onMouseDown={() => {
            setSelectedTrade(null);
            setSelectedTradeTab("admins");
          }}
        >
          <section
            className="modal trade-modal mvp-small-modal"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <span data-gui-copy="copy0665">
                  <GuiCopy id="copy0665.0" />
                </span>
                <h2>{selectedTrade.name}</h2>
              </div>
              <button
                data-gui-copy="copy0666"
                onClick={() => {
                  setSelectedTrade(null);
                  setSelectedTradeTab("admins");
                }}
              >
                <GuiCopy id="copy0666.0" />
              </button>
            </div>
            <div className="trade-modal-tabs">
              <button
                data-gui-copy="copy0667"
                className={selectedTradeTab === "admins" ? "active" : ""}
                onClick={() => setSelectedTradeTab("admins")}
              >
                <GuiCopy id="copy0667.0" />
              </button>
              <button
                data-gui-copy="copy0668"
                className={selectedTradeTab === "invitations" ? "active" : ""}
                onClick={() => setSelectedTradeTab("invitations")}
              >
                <GuiCopy id="copy0668.0" />
              </button>
            </div>
            {selectedTradeTab === "admins" && (
              <div>
                <CommissionSettings
                  key={selectedTrade.id}
                  tradeId={selectedTrade.id}
                />
                <h3 data-gui-copy="copy0669">
                  <GuiCopy id="copy0669.0" />
                </h3>
                {shared.users
                  .filter(
                    (user) =>
                      user.tradeId === selectedTrade.id &&
                      user.role === "Admin métier",
                  )
                  .map((user) => (
                    <p key={user.id}>
                      <b>{user.name}</b>
                      <br />
                      <small>{user.eurekaEmail || user.email}</small>
                    </p>
                  ))}
                {!shared.users.some(
                  (user) =>
                    user.tradeId === selectedTrade.id &&
                    user.role === "Admin métier",
                ) && (
                  <p data-gui-copy="copy0670">
                    <GuiCopy id="copy0670.0" />
                  </p>
                )}
              </div>
            )}
            {selectedTradeTab === "invitations" && (
              <div>
                <h3 data-gui-copy="copy0671">
                  <GuiCopy id="copy0671.0" />
                </h3>
                {shared.adminInvitations
                  .filter(
                    (invitation) => invitation.tradeId === selectedTrade.id,
                  )
                  .map((invitation) => (
                    <p key={invitation.id}>
                      <b>{invitation.name}</b>
                      <br />
                      <small>{invitation.email}</small>
                    </p>
                  ))}
                {!shared.adminInvitations.some(
                  (invitation) => invitation.tradeId === selectedTrade.id,
                ) && (
                  <p data-gui-copy="copy0672">
                    <GuiCopy id="copy0672.0" />
                  </p>
                )}
              </div>
            )}
          </section>
        </div>
      )}
      {assignmentTarget && (
        <div
          className="modal-backdrop"
          onMouseDown={() => setAssignmentTarget(null)}
        >
          <section
            className="modal trade-modal mvp-small-modal"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <span data-gui-copy="copy0673">
                  <GuiCopy id="copy0673.0" />
                </span>
                <h2>Nommer {assignmentTarget.name}</h2>
              </div>
              <button
                data-gui-copy="copy0674"
                onClick={() => setAssignmentTarget(null)}
              >
                <GuiCopy id="copy0674.0" />
              </button>
            </div>
            <label data-gui-copy="copy1327">
              <GuiCopy id="copy1327.0" />
              <select
                value={assignmentTrade}
                onChange={(e) => setAssignmentTrade(e.target.value)}
              >
                {shared.trades.map((trade) => (
                  <option key={trade.id} value={trade.id}>
                    {trade.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="modal-actions">
              <button
                data-gui-copy="copy0675"
                onClick={() => setAssignmentTarget(null)}
              >
                <GuiCopy id="copy0675.0" />
              </button>
              <button
                data-gui-copy="copy0676"
                className="primary"
                disabled={!assignmentTrade}
                onClick={() => {
                  shared.onAssignAdmin(assignmentTarget.id, assignmentTrade);
                  setAssignmentTarget(null);
                }}
              >
                <GuiCopy id="copy0676.0" />
              </button>
            </div>
          </section>
        </div>
      )}
      {deleteTarget && (
        <div
          className="modal-backdrop"
          onMouseDown={() => setDeleteTarget(null)}
        >
          <section
            className="modal mvp-small-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-title"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <span data-gui-copy="copy0677">
                  <GuiCopy id="copy0677.0" />
                </span>
                <h2 id="delete-title">
                  Supprimer{" "}
                  {deleteTarget.kind === "user"
                    ? "l’utilisateur"
                    : deleteTarget.kind === "trade"
                      ? "le métier"
                      : "l’invitation"}
                </h2>
              </div>
              <button
                data-gui-copy="copy0678"
                aria-label="Fermer"
                onClick={() => setDeleteTarget(null)}
              >
                <GuiCopy id="copy0678.0" />
              </button>
            </div>
            <p>
              <b>{deleteTarget.name}</b>
            </p>
            <p data-gui-copy="copy0679">
              <GuiCopy id="copy0679.0" />
            </p>
            <div className="modal-actions">
              <button
                data-gui-copy="copy0680"
                onClick={() => setDeleteTarget(null)}
              >
                <GuiCopy id="copy0680.0" />
              </button>
              <button
                data-gui-copy="copy0681"
                className="danger-confirm"
                onClick={() => {
                  if (deleteTarget.kind === "user")
                    shared.onDeleteUser(deleteTarget.id);
                  else if (deleteTarget.kind === "trade")
                    shared.onDeleteTrade(deleteTarget.id);
                  else shared.onDeleteAdminInvitation(deleteTarget.id);
                  setDeleteTarget(null);
                }}
              >
                <GuiCopy id="copy0681.0" />
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function MembershipRequestsBoard({ shared }: { shared: MvpSharedProps }) {
  const [selected, setSelected] = useState<MembershipRequest | null>(null);
  const list = shared.membershipRequests.filter(
    (request) => request.tradeId === shared.currentUser.tradeId,
  );
  const decide = (decision: "accepted" | "rejected" | "needs_information") => {
    if (!selected) return;
    shared.onDecideMembership(selected.id, decision);
    setSelected(null);
  };
  return (
    <section className="mvp-workspace">
      <div className="mvp-board-head">
        <div>
          <span data-gui-copy="copy0682">
            <GuiCopy id="copy0682.0" />
          </span>
          <h3 data-gui-copy="copy0683">
            <GuiCopy id="copy0683.0" />
          </h3>
          <p>{shared.currentUser.tradeName}</p>
        </div>
      </div>
      <div className="mvp-card-grid">
        {list.length ? (
          list.map((request) => (
            <button key={request.id} onClick={() => setSelected(request)}>
              <span>{request.requestedRole.toUpperCase()}</span>
              <h3>{request.name}</h3>
              <em data-gui-copy="copy0684">
                <GuiCopy id="copy0684.0" />
              </em>
            </button>
          ))
        ) : (
          <p data-gui-copy="copy0685" className="mvp-empty">
            <GuiCopy id="copy0685.0" />
          </p>
        )}
      </div>
      {selected && (
        <div className="project-overlay" onMouseDown={() => setSelected(null)}>
          <section
            className="project-popup mvp-form-popup"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="project-popup-head">
              <div>
                <span data-gui-copy="copy0686">
                  <GuiCopy id="copy0686.0" />
                </span>
                <h2>{selected.name}</h2>
              </div>
              <button
                data-gui-copy="copy0687"
                className="project-close"
                onClick={() => setSelected(null)}
              >
                <GuiCopy id="copy0687.0" />
              </button>
            </div>
            <div className="project-popup-body">
              <div className="mvp-received">
                <article>
                  <small data-gui-copy="copy0688">
                    <GuiCopy id="copy0688.0" />
                  </small>
                  <b>{selected.requestedRole}</b>
                </article>
                <article>
                  <small data-gui-copy="copy0689">
                    <GuiCopy id="copy0689.0" />
                  </small>
                  <b>{selected.tradeName}</b>
                </article>
                <article>
                  <small data-gui-copy="copy0690">
                    <GuiCopy id="copy0690.0" />
                  </small>
                  <a
                    href={selected.document.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {selected.document.fileName}
                  </a>
                </article>
              </div>
              <div className="modal-actions">
                <button
                  data-gui-copy="copy0691"
                  onClick={() => decide("rejected")}
                >
                  <GuiCopy id="copy0691.0" />
                </button>
                <button
                  data-gui-copy="copy0692"
                  onClick={() => decide("needs_information")}
                >
                  <GuiCopy id="copy0692.0" />
                </button>
                <button
                  data-gui-copy="copy0693"
                  className="primary"
                  onClick={() => decide("accepted")}
                >
                  <GuiCopy id="copy0693.0" />
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

function MandataireApplicationsBoard({ shared }: { shared: MvpSharedProps }) {
  const [selected, setSelected] = useState<AcceptedProject | null>(null);
  const [candidateToConfirm, setCandidateToConfirm] =
    useState<PlatformUser | null>(null);
  const available = shared.acceptedProjects.filter(
    (project) =>
      project.tradeId === shared.currentUser.tradeId &&
      project.mandataireId === shared.currentUser.id &&
      (project.status === "À attribuer" || project.status === "Publié"),
  );
  const candidates = selected
    ? (shared.applications
        .filter(
          (application) =>
            application.projectId === selected.id &&
            application.tradeId === selected.tradeId,
        )
        .map((application) =>
          shared.users.find(
            (user) =>
              user.id === application.freelancerId &&
              user.tradeId === selected.tradeId,
          ),
        )
        .filter(Boolean) as PlatformUser[])
    : [];
  const confirmSelection = () => {
    if (!selected || !candidateToConfirm) return;
    shared.onSelectFreelancer(selected.id, candidateToConfirm.id);
    setCandidateToConfirm(null);
    setSelected(null);
  };
  return (
    <section className="mvp-workspace">
      <div className="mvp-board-head">
        <div>
          <span data-gui-copy="copy0694">
            <GuiCopy id="copy0694.0" />
          </span>
          <h3 data-gui-copy="copy0695">
            <GuiCopy id="copy0695.0" />
          </h3>
          <p data-gui-copy="copy0696">
            <GuiCopy id="copy0696.0" />
          </p>
        </div>
      </div>
      <div className="mvp-card-grid">
        {available.length ? (
          available.map((project) => (
            <button key={project.id} onClick={() => setSelected(project)}>
              <span>{project.id}</span>
              <h3>{project.title}</h3>
              <em>
                {
                  shared.applications.filter(
                    (application) =>
                      application.projectId === project.id &&
                      application.tradeId === project.tradeId,
                  ).length
                }{" "}
                / 3 candidatures
              </em>
            </button>
          ))
        ) : (
          <p data-gui-copy="copy0697" className="mvp-empty">
            <GuiCopy id="copy0697.0" />
          </p>
        )}
      </div>
      {selected && (
        <div className="project-overlay" onMouseDown={() => setSelected(null)}>
          <section
            className="project-popup mvp-form-popup"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="project-popup-head">
              <div>
                <span>POSTULATIONS · {selected.id}</span>
                <h2>{selected.title}</h2>
              </div>
              <button
                data-gui-copy="copy0698"
                className="project-close"
                onClick={() => setSelected(null)}
              >
                <GuiCopy id="copy0698.0" />
              </button>
            </div>
            <div className="project-popup-body">
              <div className="candidate-list">
                {candidates.length ? (
                  candidates.map((candidate) => (
                    <article key={candidate.id}>
                      <div>
                        <b>{candidate.name}</b>
                        <small data-gui-copy="copy0699">
                          <GuiCopy id="copy0699.0" />
                        </small>
                      </div>
                      <span>Classe {candidate.projectClass}</span>
                      <span>{candidate.credits} crédits</span>
                      <span>{candidate.note?.toLocaleString("fr-CH")} ★</span>
                      <button
                        data-gui-copy="copy0700"
                        className="primary"
                        onClick={() => setCandidateToConfirm(candidate)}
                      >
                        <GuiCopy id="copy0700.0" />
                      </button>
                    </article>
                  ))
                ) : (
                  <p data-gui-copy="copy0701" className="mvp-empty">
                    <GuiCopy id="copy0701.0" />
                  </p>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
      {candidateToConfirm && (
        <div
          className="modal-backdrop"
          onMouseDown={() => setCandidateToConfirm(null)}
        >
          <section
            className="modal mvp-small-modal"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <span data-gui-copy="copy0702">
                  <GuiCopy id="copy0702.0" />
                </span>
                <h2 data-gui-copy="copy0703">
                  <GuiCopy id="copy0703.0" />
                </h2>
              </div>
              <button
                data-gui-copy="copy0704"
                onClick={() => setCandidateToConfirm(null)}
              >
                <GuiCopy id="copy0704.0" />
              </button>
            </div>
            <p>
              Sélectionner <b>{candidateToConfirm.name}</b> et démarrer le
              projet ?
            </p>
            <div className="modal-actions">
              <button
                data-gui-copy="copy0705"
                onClick={() => setCandidateToConfirm(null)}
              >
                <GuiCopy id="copy0705.0" />
              </button>
              <button
                data-gui-copy="copy0706"
                className="primary"
                onClick={confirmSelection}
              >
                <GuiCopy id="copy0706.0" />
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

function InvoiceBoard({
  invoices,
  onStatus,
}: {
  invoices: Invoice[];
  onStatus: (id: string, status: string) => void;
}) {
  const labels: Record<string, string> = {
    to_invoice: "À facturer",
    invoice_sent: "Facture envoyée",
    payment_pending: "Paiement en attente",
    paid: "Payé",
    overdue: "En retard",
    cancelled: "Annulé",
  };
  const next: Record<string, { value: string; label: string }[]> = {
    to_invoice: [
      { value: "invoice_sent", label: "Confirmer l’envoi" },
      { value: "cancelled", label: "Annuler" },
    ],
    invoice_sent: [
      { value: "payment_pending", label: "Mettre en attente" },
      { value: "paid", label: "Confirmer le paiement" },
    ],
    payment_pending: [
      { value: "paid", label: "Confirmer le paiement" },
      { value: "overdue", label: "Signaler en retard" },
    ],
    overdue: [{ value: "paid", label: "Confirmer le paiement" }],
  };
  return (
    <section className="mvp-workspace">
      <div className="mvp-board-head">
        <div>
          <span data-gui-copy="copy0707">
            <GuiCopy id="copy0707.0" />
          </span>
          <h3 data-gui-copy="copy0708">
            <GuiCopy id="copy0708.0" />
          </h3>
          <p data-gui-copy="copy0709">
            <GuiCopy id="copy0709.0" />
          </p>
        </div>
      </div>
      <div className="mvp-card-grid">
        {invoices.length ? (
          invoices.map((invoice) => (
            <article key={invoice.id}>
              <span>{invoice.reference}</span>
              <h3>{invoice.projectTitle}</h3>
              <p>
                CHF{" "}
                {invoice.amount.toLocaleString("fr-CH", {
                  minimumFractionDigits: 2,
                })}
              </p>
              <em>{labels[invoice.status] || invoice.status}</em>
              <footer>
                {(next[invoice.status] || []).map((action) => (
                  <button
                    key={action.value}
                    className={action.value === "paid" ? "primary" : ""}
                    onClick={() => {
                      if (
                        window.confirm(
                          `${action.label} pour ${invoice.reference} ?`,
                        )
                      )
                        onStatus(invoice.id, action.value);
                    }}
                  >
                    {action.label}
                  </button>
                ))}
              </footer>
            </article>
          ))
        ) : (
          <p data-gui-copy="copy0710" className="mvp-empty">
            <GuiCopy id="copy0710.0" />
          </p>
        )}
      </div>
    </section>
  );
}

function SpecialistSettingsBoard({
  settings,
  onSave,
  onValidate,
  canValidate,
}: {
  settings: TradeSetting[];
  onSave: (key: string, value: string, submit: boolean) => void;
  onValidate: (id: string) => void;
  canValidate: boolean;
}) {
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  return (
    <section className="mvp-workspace">
      <div className="mvp-board-head">
        <div>
          <span data-gui-copy="copy0711">
            <GuiCopy id="copy0711.0" />
          </span>
          <h3 data-gui-copy="copy0712">
            <GuiCopy id="copy0712.0" />
          </h3>
          <p data-gui-copy="copy0713">
            <GuiCopy id="copy0713.0" />
          </p>
        </div>
      </div>
      <div className="mvp-card-grid">
        {settings.map((setting) => (
          <article key={setting.id}>
            <span>{setting.status.toUpperCase()}</span>
            <h3>{setting.key}</h3>
            <p>{setting.value}</p>
            {canValidate && setting.status === "submitted" && (
              <button
                data-gui-copy="copy0714"
                className="primary"
                onClick={() => onValidate(setting.id)}
              >
                <GuiCopy id="copy0714.0" />
              </button>
            )}
          </article>
        ))}
      </div>
      <div className="account-fields">
        <label data-gui-copy="copy1328">
          <GuiCopy id="copy1328.0" />
          <input
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="Ex. Coefficient de difficulté"
          />
        </label>
        <label data-gui-copy="copy1329">
          <GuiCopy id="copy1329.0" />
          <textarea
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Décrire la règle validable"
          />
        </label>
        <div className="modal-actions">
          <button
            data-gui-copy="copy0715"
            disabled={!key.trim() || !value.trim()}
            onClick={() => {
              onSave(key, value, false);
              setKey("");
              setValue("");
            }}
          >
            <GuiCopy id="copy0715.0" />
          </button>
          <button
            data-gui-copy="copy0716"
            className="primary"
            disabled={!key.trim() || !value.trim()}
            onClick={() => {
              onSave(key, value, true);
              setKey("");
              setValue("");
            }}
          >
            <GuiCopy id="copy0716.0" />
          </button>
        </div>
      </div>
    </section>
  );
}

function SectionPage({
  active,
  onNavigate,
  shared,
  adminQuickAccesses,
  setAdminQuickAccesses,
}: {
  active: string;
  onNavigate?: (section: string) => void;
  shared: MvpSharedProps;
  adminQuickAccesses: string[];
  setAdminQuickAccesses: React.Dispatch<React.SetStateAction<string[]>>;
}) {
  const data =
    sectionContent[active] ||
    (active === "Partage Mandataire"
      ? {
          intro: "Gérer les documents mis à disposition des mandataires.",
          stats: [],
          items: [],
        }
      : active === "Demandes d’adhésion"
        ? {
            intro:
              "Valider les nouveaux freelances et mandataires de votre métier.",
            stats: [],
            items: [],
          }
        : sectionContent["Projets"]);
  const [filter, setFilter] = useState("Tous");
  const [shareCategory, setShareCategory] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState("Documents de projets");
  const [addedItems, setAddedItems] = useState<
    { section: string; title: string; meta: string; tag: string }[]
  >([]);
  const [uploadedShareItems, setUploadedShareItems] = useState<
    {
      section: string;
      title: string;
      fileName: string;
      meta: string;
      tag: string;
      url: string;
    }[]
  >([]);
  const [shareUploadStatus, setShareUploadStatus] = useState("");
  const [selectedProject, setSelectedProject] = useState<{
    title: string;
    meta: string;
    tag: string;
  } | null>(null);
  const [selectedDirectoryId, setSelectedDirectoryId] = useState<string | null>(
    null,
  );
  const [memberAccessError, setMemberAccessError] = useState("");
  const [memberAccessSaving, setMemberAccessSaving] = useState(false);
  const [memberOpen, setMemberOpen] = useState(false);
  const [memberName, setMemberName] = useState("");
  const [memberPassword, setMemberPassword] = useState("");
  const [projectTab, setProjectTab] = useState("Vue d’ensemble");
  useEffect(() => {
    setFilter("Tous");
    setShareCategory(null);
    setSelectedDirectoryId(null);
    setMemberAccessError("");
  }, [active]);
  const isShare = false;
  const mvpShareAudience =
    active === "Partage freelance"
      ? "freelance"
      : active === "Partage Mandataire"
        ? "mandataire"
        : null;
  const isDirectory = active === "Freelances" || active === "Mandataires";
  const messagingBoard = active === "Messagerie";
  const calendarBoard = active === "Calendrier";
  const settingsBoard =
    active === "Paramétrage" || active === "Paramètres métier";
  const quoteBoard = active === "Demandes de devis";
  const statisticsBoard = active === "Statistiques métier";
  const directoryRole: PlatformRole | null =
    active === "Freelances"
      ? "Freelance"
      : active === "Mandataires"
        ? "Mandataire"
        : null;
  const directoryUsers = directoryRole
    ? shared.users.filter(
        (user) =>
          user.role === directoryRole &&
          user.tradeId === shared.currentUser.tradeId &&
          (!user.membershipStatus ||
            user.membershipStatus === "active" ||
            user.membershipStatus === "suspended"),
      )
    : [];
  const directoryItems = directoryUsers.map((user) => ({
    memberKey: user.membershipId || user.id,
    title: user.name,
    meta:
      user.role === "Freelance"
        ? `Classe ${user.projectClass || "D"} · ${user.credits ?? 0} crédits`
        : `${shared.currentUser.tradeName} · Mandataire`,
    tag: user.membershipStatus === "suspended" ? "Suspendu" : "Actif",
  }));
  const selectedDirectoryUser = selectedDirectoryId
    ? directoryUsers.find(
        (user) => (user.membershipId || user.id) === selectedDirectoryId,
      )
    : undefined;
  const selectedDirectoryName = selectedDirectoryUser?.name || null;
  const selectedDirectory = selectedDirectoryName
    ? directoryProfiles[active]?.[selectedDirectoryName] ||
      (selectedDirectoryUser
        ? {
            initials: selectedDirectoryUser.name
              .split(" ")
              .map((part) => part[0])
              .join("")
              .slice(0, 2),
            subtitle:
              selectedDirectoryUser.role === "Freelance"
                ? `Freelance · Classe ${selectedDirectoryUser.projectClass || "D"}`
                : "Mandataire",
            status: "Compte actif",
            facts: [
              { label: "Métier", value: selectedDirectoryUser.tradeName },
              { label: "Identifiant", value: selectedDirectoryUser.id },
            ],
            metrics:
              selectedDirectoryUser.role === "Freelance"
                ? [
                    {
                      label: "Note moyenne",
                      value: `${selectedDirectoryUser.note ?? 0} / 5`,
                    },
                    {
                      label: "Crédits",
                      value: `${selectedDirectoryUser.credits ?? 0} / 100`,
                    },
                  ]
                : [{ label: "Statut", value: "Actif" }],
          }
        : null)
    : null;
  const [freelanceDraft, setFreelanceDraft] = useState(shared.freelancer);
  useEffect(() => {
    if (selectedDirectoryUser?.role === "Freelance")
      setFreelanceDraft({
        name: selectedDirectoryUser.name,
        projectClass: selectedDirectoryUser.projectClass || "D",
        credits: selectedDirectoryUser.credits ?? 0,
        note: selectedDirectoryUser.note ?? 0,
      });
  }, [selectedDirectoryUser]);
  const changeMemberAccess = async (
    status: "active" | "suspended" | "archived",
  ) => {
    if (!selectedDirectoryUser?.membershipId) {
      setMemberAccessError("L’adhésion de ce membre est introuvable.");
      return;
    }
    let durationDays: number | undefined;
    if (status === "suspended") {
      const duration = window.prompt(
        "Durée de suspension en jours (laisser vide pour une durée indéterminée) :",
        "",
      );
      if (duration === null) return;
      if (duration.trim()) {
        if (
          !/^\d+$/.test(duration.trim()) ||
          Number(duration) < 1 ||
          Number(duration) > 3650
        ) {
          setMemberAccessError(
            "Indiquez un nombre entier de jours entre 1 et 3650.",
          );
          return;
        }
        durationDays = Number(duration);
      }
    }
    const action =
      status === "suspended"
        ? `Suspendre l’accès de ${selectedDirectoryUser.name} à ${shared.currentUser.tradeName}${durationDays ? ` pendant ${durationDays} jour(s)` : " pour une durée indéterminée"} ?`
        : status === "active"
          ? `Réactiver l’accès de ${selectedDirectoryUser.name} à ${shared.currentUser.tradeName} ?`
          : `Retirer l’accès de ${selectedDirectoryUser.name} à ${shared.currentUser.tradeName} ? Son compte, ses autres métiers et ses projets transversaux seront conservés.`;
    if (!window.confirm(action)) return;
    setMemberAccessError("");
    setMemberAccessSaving(true);
    try {
      const result = await shared.onMemberAccess(
        selectedDirectoryUser.membershipId,
        status,
        durationDays,
      );
      if (!result.ok)
        setMemberAccessError(result.error || "Modification impossible.");
      else if (status === "archived") setSelectedDirectoryId(null);
    } finally {
      setMemberAccessSaving(false);
    }
  };
  const dynamicAdminProjects =
    active === "Projets"
      ? shared.acceptedProjects
          .filter((project) => project.tradeId === shared.currentUser.tradeId)
          .map((project) => ({
            title: project.title,
            meta: `${project.id} · CHF ${project.price.toLocaleString("fr-CH")} · Classe ${project.projectClass}`,
            tag: project.status,
          }))
      : [];
  const allItems = isDirectory
    ? directoryItems
    : active === "Projets"
      ? dynamicAdminProjects
      : [
          ...data.items,
          ...addedItems.filter((item) => item.section === active),
        ];
  const shareBaseTitles = new Set(allItems.map((item) => item.title));
  const shareUploadedExtras = uploadedShareItems
    .filter(
      (item) => item.tag === shareCategory && !shareBaseTitles.has(item.title),
    )
    .map((item) => ({ title: item.title, meta: item.meta, tag: item.tag }));
  const shown =
    isShare && shareCategory
      ? [
          ...allItems.filter((i) => i.tag === shareCategory),
          ...shareUploadedExtras,
        ]
      : active === "Freelances" && filter !== "Tous"
        ? allItems.filter((i) => i.meta.includes(filter))
        : active === "Projets" || filter === "Tous"
          ? allItems
          : allItems.filter((i) => i.tag === filter);
  const tags =
    active === "Freelances"
      ? ["Tous", "Classe S", "Classe A", "Classe B", "Classe C", "Classe D"]
      : ["Tous", ...Array.from(new Set(data.items.map((i) => i.tag)))];
  const shareCategories = [
    {
      title: "Documents de projets",
      meta: "Modèles vierges téléchargeables par les freelances",
      tag: "4 modèles",
    },
    {
      title: "Normes & standards",
      meta: "Documents métier consultables en lecture seule",
      tag: "8 documents",
    },
  ];
  const openAdd = (category?: string) => {
    setNewCategory(category || "Documents de projets");
    setNewTitle("");
    setAddOpen(true);
  };
  const confirmAdd = () => {
    if (!newTitle.trim()) return;
    setAddedItems((items) => [
      ...items,
      {
        section: active,
        title: newTitle.trim(),
        meta: isShare ? "Ajouté par l’admin métier" : "Nouvel accès rapide",
        tag: isShare ? newCategory : "Ajouté",
      },
    ]);
    setAddOpen(false);
  };
  useEffect(() => {
    if (!isShare || !shareCategory) return;
    setShareUploadStatus("Chargement des documents…");
    fetch(`/api/share-documents?category=${encodeURIComponent(shareCategory)}`)
      .then(async (response) => {
        if (!response.ok) throw new Error("Chargement impossible");
        return response.json();
      })
      .then((payload) => {
        setUploadedShareItems((current) => [
          ...current.filter((item) => item.tag !== shareCategory),
          ...(payload.documents || []).map(
            (document: {
              title: string;
              name: string;
              format: string;
              url: string;
            }) => ({
              section: "Partage freelance",
              title: document.title,
              fileName: document.name,
              meta: `${document.format} · ${document.name}`,
              tag: shareCategory,
              url: document.url,
            }),
          ),
        ]);
        setShareUploadStatus("");
      })
      .catch(() =>
        setShareUploadStatus(
          "Impossible de charger les documents pour le moment.",
        ),
      );
  }, [isShare, shareCategory]);
  const uploadShareFile = async (
    file: File | undefined,
    category: string,
    documentTitle: string,
  ) => {
    if (!file) return;
    setShareUploadStatus(`Envoi de « ${documentTitle} »…`);
    const form = new FormData();
    form.append("file", file);
    form.append("category", category);
    form.append("documentTitle", documentTitle);
    try {
      const response = await fetch("/api/share-documents", {
        method: "POST",
        body: form,
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Envoi impossible");
      const document = payload.document as {
        title: string;
        name: string;
        format: string;
        url: string;
      };
      setUploadedShareItems((items) => [
        ...items.filter(
          (item) => !(item.tag === category && item.title === documentTitle),
        ),
        {
          section: "Partage freelance",
          title: document.title,
          fileName: document.name,
          meta: `${document.format} · ${document.name}`,
          tag: category,
          url: document.url,
        },
      ]);
      setShareUploadStatus(`« ${documentTitle} » est enregistré.`);
      window.setTimeout(() => setShareUploadStatus(""), 2200);
    } catch (error) {
      setShareUploadStatus(
        error instanceof Error
          ? error.message
          : "Impossible d’envoyer le document.",
      );
    }
  };
  const openProject = (item: { title: string; meta: string; tag: string }) => {
    setSelectedProject(item);
    setProjectTab("Vue d’ensemble");
  };
  const adminQuickTargets: Record<string, string> = {
    Projets: "Projets",
    "Partage freelance": "Partage freelance",
    "Paramètres du domaine": "Paramétrage",
  };
  const openAdminHomeItem = (title: string) =>
    onNavigate?.(adminQuickTargets[title] || "Projets");
  const openAdminNotification = (title: string) =>
    onNavigate?.(
      title.toLowerCase().includes("devis") ? "Demandes de devis" : "Projets",
    );
  const projectTabs = [
    "Vue d’ensemble",
    "Cahier des charges",
    "Missions",
    "Documents",
    "Suivi",
  ];
  const projectTabItems: Record<
    string,
    { title: string; meta: string; tag: string }[]
  > = {
    "Vue d’ensemble": [
      { title: "Mandataire", meta: "Maison Aster", tag: "Client vérifié" },
      {
        title: "État du projet",
        meta: selectedProject?.meta || "",
        tag: selectedProject?.tag || "En cours",
      },
      {
        title: "Responsable métier",
        meta: "Claire Dubois",
        tag: "R&D Horlogerie",
      },
      { title: "Budget validé", meta: "CHF 42’800", tag: "Forfait" },
    ],
    "Cahier des charges": [
      {
        title: "Objectif",
        meta: "Développer une solution horlogère complète selon les exigences validées.",
        tag: "Validé",
      },
      {
        title: "Contraintes principales",
        meta: "Encombrement, réserve de marche, fiabilité et industrialisation.",
        tag: "4 exigences",
      },
      {
        title: "Livrables attendus",
        meta: "Maquette CAO, dossier de plans et dossier de validation.",
        tag: "3 livrables",
      },
    ],
    Missions: [
      {
        title: "Construction du rouage",
        meta: "Attribuée à Marc Lenoir · Avancement 70%",
        tag: "En cours",
      },
      {
        title: "Mise en plans",
        meta: "Attribution prévue après validation de la construction",
        tag: "À venir",
      },
      {
        title: "Contrôle fonctionnel",
        meta: "Spécialiste à sélectionner",
        tag: "À attribuer",
      },
    ],
    Documents: [
      {
        title: "Cahier des charges V2.3",
        meta: "PDF · Mis à jour le 12 août",
        tag: "Document",
      },
      {
        title: "Maquette CAO intermédiaire",
        meta: "Inventor · Déposée hier",
        tag: "CAO",
      },
      {
        title: "Compte rendu de validation",
        meta: "PDF · 3 remarques ouvertes",
        tag: "À revoir",
      },
    ],
    Suivi: [
      {
        title: "Avancement général",
        meta: "Construction en cours · prochaine étape le 18 septembre",
        tag: "68%",
      },
      {
        title: "Dernière activité",
        meta: "3 documents déposés par le freelance",
        tag: "Aujourd’hui",
      },
      {
        title: "Prochaine décision",
        meta: "Validation intermédiaire par l’admin métier",
        tag: "À planifier",
      },
    ],
  };
  const projectName = (selectedProject?.title || "").toLowerCase();
  const selectedAcceptedProject = shared.acceptedProjects.find(
    (project) =>
      project.title === selectedProject?.title &&
      project.tradeId === shared.currentUser.tradeId,
  );
  const selectedPortalProject = selectedAcceptedProject;
  const closedProject =
    selectedProject?.tag === "Clôturé" ||
    selectedPortalProject?.status === "Clôturé";
  const projectClassification = selectedAcceptedProject
    ? {
        level: `Classe ${selectedAcceptedProject.projectClass}`,
        credits: selectedAcceptedProject.credits,
        price: `CHF ${selectedAcceptedProject.price.toLocaleString("fr-CH")}`,
      }
    : getProjectClassification(selectedProject?.title || "");
  const timelineClosed =
    selectedProject?.tag === "Clôturé" || selectedProject?.tag === "Terminé";
  const timelineEnd = timelineClosed
    ? new Date(2026, 6, 22)
    : selectedAcceptedProject?.id === localDemoProjectId
      ? new Date(2026, 11, 15)
      : projectName.includes("tourbillon")
        ? new Date(2026, 7, 29)
        : projectName.includes("phase de lune")
          ? new Date(2026, 8, 24)
          : projectName.includes("barillet")
            ? new Date(2026, 9, 4)
            : new Date(2026, 8, 18);
  const timelineStart = timelineClosed
    ? new Date(timelineEnd.getTime() - 45 * 24 * 60 * 60 * 1000)
    : new Date(2026, 7, 4);
  const today = new Date();
  const timelineProgress = timelineClosed
    ? 100
    : Math.max(
        0,
        Math.min(
          100,
          ((today.getTime() - timelineStart.getTime()) /
            (timelineEnd.getTime() - timelineStart.getTime())) *
            100,
        ),
      );
  const formatTimelineDate = (date: Date) =>
    date
      .toLocaleDateString("fr-CH", { day: "2-digit", month: "short" })
      .replace(".", "");
  const timelineMilestones = [
    {
      title: "Cadrage validé",
      date: new Date(
        timelineStart.getTime() +
          (timelineEnd.getTime() - timelineStart.getTime()) * 0.22,
      ),
      position: 22,
    },
    {
      title: "Validation intermédiaire",
      date: new Date(
        timelineStart.getTime() +
          (timelineEnd.getTime() - timelineStart.getTime()) * 0.52,
      ),
      position: 52,
    },
    {
      title: "Livraison technique",
      date: new Date(
        timelineStart.getTime() +
          (timelineEnd.getTime() - timelineStart.getTime()) * 0.82,
      ),
      position: 82,
    },
  ];
  return (
    <div className="simple-page">
      <div className="role-top">
        <EurekaLogo />
      </div>
      <div className="simple-heading">
        <span>ADMIN MÉTIER · {shared.currentUser.tradeName.toUpperCase()}</span>
        <h2>{active}</h2>
        <i></i>
        {data.intro && <p>{data.intro}</p>}
      </div>
      {isDirectory && (
        <div className="mvp-board-head">
          <div>
            <span data-gui-copy="copy0717">
              <GuiCopy id="copy0717.0" />
            </span>
            <p>
              Créer un compte directement rattaché à{" "}
              {shared.currentUser.tradeName}.
            </p>
          </div>
          <button
            onClick={() => {
              setMemberName("");
              setMemberPassword("");
              setMemberOpen(true);
            }}
          >
            ＋ Créer un compte{" "}
            {active === "Freelances" ? "Freelance" : "Mandataire"}
          </button>
        </div>
      )}
      {memberOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={() => setMemberOpen(false)}
        >
          <section
            className="modal mvp-small-modal"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <span>
                  COMPTE DE TEST · {shared.currentUser.tradeName.toUpperCase()}
                </span>
                <h2>
                  Nouveau {active === "Freelances" ? "Freelance" : "Mandataire"}
                </h2>
              </div>
              <button
                data-gui-copy="copy0718"
                onClick={() => setMemberOpen(false)}
              >
                <GuiCopy id="copy0718.0" />
              </button>
            </div>
            <label data-gui-copy="copy1330">
              <GuiCopy id="copy1330.0" />
              <input
                autoFocus
                value={memberName}
                onChange={(e) => setMemberName(e.target.value)}
              />
            </label>
            <label data-gui-copy="copy1331">
              <GuiCopy id="copy1331.0" />
              <input
                type="password"
                value={memberPassword}
                onChange={(e) => setMemberPassword(e.target.value)}
              />
              <small data-gui-copy="copy0719">
                <GuiCopy id="copy0719.0" />
              </small>
            </label>
            <div className="modal-actions">
              <button
                data-gui-copy="copy0720"
                onClick={() => setMemberOpen(false)}
              >
                <GuiCopy id="copy0720.0" />
              </button>
              <button
                data-gui-copy="copy0721"
                className="primary"
                disabled={
                  !memberName.trim() ||
                  memberPassword.length < 10 ||
                  !/\d/.test(memberPassword)
                }
                onClick={() => {
                  shared.onCreateMember({
                    name: memberName.trim(),
                    role: active === "Freelances" ? "freelance" : "mandataire",
                    password: memberPassword,
                  });
                  setMemberOpen(false);
                }}
              >
                <GuiCopy id="copy0721.0" />
              </button>
            </div>
          </section>
        </div>
      )}
      {messagingBoard && <MessagingCenter role="Admin métier" />}
      {calendarBoard && <SimpleCalendar />}
      {quoteBoard && (
        <AdminQuoteFlow
          quotes={shared.quotes.filter(
            (quote) => quote.tradeId === shared.currentUser.tradeId,
          )}
          onTransmit={shared.onTransmitQuote}
        />
      )}
      {active === "Facturation" && (
        <InvoiceBoard
          invoices={shared.invoices}
          onStatus={shared.onInvoiceStatus}
        />
      )}
      {active === "Demandes d’adhésion" && (
        <MembershipRequestsBoard shared={shared} />
      )}
      {settingsBoard &&
        (active === "Paramètres métier" ? (
          <SpecialistSettingsBoard
            settings={shared.tradeSettings}
            onSave={shared.onSaveTradeSetting}
            onValidate={shared.onValidateTradeSetting}
            canValidate={shared.currentUser.role === "Admin métier"}
          />
        ) : (
          <DomainSettingsMvp />
        ))}
      {statisticsBoard && <TradeDashboard />}
      {active === "Accueil" && (
        <QuickAccessHome
          accesses={adminQuickAccesses}
          onNavigate={(section) => onNavigate?.(section)}
          onRemove={(section) =>
            setAdminQuickAccesses((current) =>
              current.filter((item) => item !== section),
            )
          }
          copy={{
            heading: "copy0722.0",
            title: "copy0723.0",
            icon: "copy0725.0",
            open: "copy0726.0",
            remove: "copy0727.0",
          }}
        />
      )}
      {mvpShareAudience && (
        <AdminShareFlow
          audience={mvpShareAudience}
          folders={
            mvpShareAudience === "freelance"
              ? shared.freelanceFolders
              : shared.mandataireFolders
          }
          onCreateFolder={shared.onCreateFolder}
          onAddFile={shared.onAddSharedFile}
        />
      )}
      {isShare && !shareCategory && (
        <>
          <h3 data-gui-copy="copy0731" className="notification-title secondary">
            <GuiCopy id="copy0731.0" />
          </h3>
          <div className="simple-tiles share-categories">
            {shareCategories.map((category) => (
              <button
                key={category.title}
                onClick={() => setShareCategory(category.title)}
              >
                <b>{category.title}</b>
                <small>{category.meta}</small>
                <em>{category.tag}</em>
              </button>
            ))}
          </div>
        </>
      )}
      {isShare && shareCategory && (
        <div className="simple-filters share-back">
          <button
            data-gui-copy="copy0732"
            onClick={() => setShareCategory(null)}
          >
            <GuiCopy id="copy0732.0" />
          </button>
          <strong>{shareCategory}</strong>
        </div>
      )}
      {active !== "Accueil" &&
        active !== "Projets" &&
        active !== "Demandes d’adhésion" &&
        active !== "Facturation" &&
        !isShare &&
        !mvpShareAudience &&
        !messagingBoard &&
        !calendarBoard &&
        !settingsBoard &&
        !quoteBoard &&
        !statisticsBoard && (
          <div className="simple-filters">
            {tags.slice(0, active === "Freelances" ? 6 : 5).map((t) => (
              <button
                key={t}
                className={filter === t ? "selected" : ""}
                onClick={() => setFilter(t)}
              >
                {t}
              </button>
            ))}
          </div>
        )}
      {active !== "Accueil" &&
        active !== "Demandes d’adhésion" &&
        active !== "Facturation" &&
        !mvpShareAudience &&
        !messagingBoard &&
        !calendarBoard &&
        !settingsBoard &&
        !quoteBoard &&
        !statisticsBoard &&
        (!isShare || shareCategory) && (
          <div
            className={`simple-tiles ${active === "Projets" ? "project-tiles" : ""} ${isDirectory ? "directory-tiles" : ""}`}
          >
            {shown.map((item) => {
              const acceptedProject = shared.acceptedProjects.find(
                (project) =>
                  project.title === item.title &&
                  project.tradeId === shared.currentUser.tradeId,
              );
              const classification = acceptedProject
                ? {
                    level: `Classe ${acceptedProject.projectClass}`,
                    credits: acceptedProject.credits,
                    price: `CHF ${acceptedProject.price.toLocaleString("fr-CH")}`,
                  }
                : getProjectClassification(item.title);
              const profile = directoryProfiles[active]?.[item.title];
              const freelanceClass =
                active === "Freelances"
                  ? item.meta.match(/Classe ([SABCD])/)?.[1] || ""
                  : "";
              if (isShare && shareCategory) {
                const uploaded = uploadedShareItems.find(
                  (document) =>
                    document.tag === shareCategory &&
                    document.title === item.title,
                );
                const canDownload = shareCategory === "Documents de projets";
                return (
                  <article
                    className="share-document-admin-card"
                    key={item.title}
                  >
                    <div
                      data-gui-copy="copy0733"
                      className="share-document-icon"
                    >
                      <GuiCopy id="copy0733.0" />
                    </div>
                    <span data-gui-copy="copy0734">
                      {canDownload ? (
                        <GuiCopy id="copy0734.0" />
                      ) : (
                        <GuiCopy id="copy0734.1" />
                      )}
                    </span>
                    <b>{item.title}</b>
                    <small>{uploaded ? uploaded.meta : item.meta}</small>
                    <em data-gui-copy="copy0735">
                      {uploaded ? (
                        <GuiCopy id="copy0735.0" />
                      ) : (
                        <GuiCopy id="copy0735.1" />
                      )}
                    </em>
                    <footer>
                      <label>
                        {uploaded
                          ? "Remplacer le fichier"
                          : "Uploader le fichier"}
                        <input
                          type="file"
                          accept=".doc,.docx,.xls,.xlsx,.pdf,.one,.onepkg"
                          onChange={(event) => {
                            uploadShareFile(
                              event.target.files?.[0],
                              shareCategory,
                              item.title,
                            );
                            event.currentTarget.value = "";
                          }}
                        />
                      </label>
                      {uploaded && (
                        <a
                          href={uploaded.url}
                          {...(canDownload
                            ? { download: uploaded.fileName }
                            : { target: "_blank", rel: "noreferrer" })}
                        >
                          {canDownload ? "Télécharger" : "Consulter"}
                        </a>
                      )}
                    </footer>
                  </article>
                );
              }
              return (
                <button
                  key={
                    "memberKey" in item && typeof item.memberKey === "string"
                      ? item.memberKey
                      : item.title
                  }
                  onClick={() =>
                    active === "Accueil"
                      ? openAdminHomeItem(item.title)
                      : active === "Projets"
                        ? openProject(item)
                        : isDirectory &&
                            "memberKey" in item &&
                            typeof item.memberKey === "string"
                          ? setSelectedDirectoryId(item.memberKey)
                          : isShare &&
                              "url" in item &&
                              typeof item.url === "string" &&
                              item.url
                            ? window.open(
                                item.url,
                                "_blank",
                                "noopener,noreferrer",
                              )
                            : undefined
                  }
                >
                  {freelanceClass && (
                    <span className="freelance-card-class">
                      {freelanceClass}
                    </span>
                  )}
                  {isDirectory && profile && (
                    <span className="directory-avatar">{profile.initials}</span>
                  )}
                  {active === "Projets" && (
                    <span className="project-tile-class">
                      {classification.level.replace("Classe ", "")}
                    </span>
                  )}
                  <b>{item.title}</b>
                  {item.meta && <small>{item.meta}</small>}
                  {isDirectory && profile && (
                    <span className="directory-preview">
                      {profile.metrics.slice(0, 2).map((metric) => (
                        <i key={metric.label}>
                          <strong>{metric.value}</strong>
                          <small>{metric.label}</small>
                        </i>
                      ))}
                    </span>
                  )}
                  {active === "Projets" && (
                    <span className="project-tile-rank">
                      <strong className="project-tile-price">
                        {classification.price}
                      </strong>
                      <i>
                        <span>{classification.credits}</span>
                        <span
                          data-gui-copy="copy0736"
                          className="credit-coin"
                          aria-hidden="true"
                        >
                          <GuiCopy id="copy0736.0" />
                        </span>
                      </i>
                    </span>
                  )}
                  <em>{item.tag}</em>
                </button>
              );
            })}
          </div>
        )}
      {isShare && shareCategory && (
        <div className="add-button-row">
          {shareCategory === "Documents de projets" && (
            <button
              data-gui-copy="copy0738"
              className="circle-add"
              onClick={() => openAdd("Documents de projets")}
              aria-label="Ajouter un nouveau document de projet"
            >
              <GuiCopy id="copy0738.0" />
            </button>
          )}
          {shareUploadStatus && (
            <em className="share-upload-status">{shareUploadStatus}</em>
          )}
        </div>
      )}
      {addOpen && (
        <div className="modal-backdrop" onMouseDown={() => setAddOpen(false)}>
          <div
            className="modal add-modal"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <span data-gui-copy="copy0739">
                  <GuiCopy id="copy0739.0" />
                </span>
                <h2 data-gui-copy="copy0740">
                  {isShare ? (
                    <GuiCopy id="copy0740.0" />
                  ) : (
                    <GuiCopy id="copy0740.1" />
                  )}
                </h2>
              </div>
              <button
                data-gui-copy="copy0741"
                onClick={() => setAddOpen(false)}
              >
                <GuiCopy id="copy0741.0" />
              </button>
            </div>
            {isShare && <input type="hidden" value={newCategory} readOnly />}
            <label data-gui-copy="copy1332">
              <GuiCopy id="copy1332.0" />
              <input
                autoFocus
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={
                  isShare ? "Ex. Guide de cotation" : "Ex. Nouvelle section"
                }
              />
            </label>
            <div className="modal-actions">
              <button
                data-gui-copy="copy0742"
                onClick={() => setAddOpen(false)}
              >
                <GuiCopy id="copy0742.0" />
              </button>
              <button
                data-gui-copy="copy0743"
                className="primary"
                onClick={confirmAdd}
              >
                <GuiCopy id="copy0743.0" />
              </button>
            </div>
          </div>
        </div>
      )}
      {selectedDirectory && selectedDirectoryName && (
        <div
          className="project-overlay"
          onMouseDown={() =>
            !memberAccessSaving && setSelectedDirectoryId(null)
          }
        >
          <section
            className="project-popup directory-popup"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="project-popup-head directory-popup-head">
              <div className="directory-avatar large">
                {selectedDirectory.initials}
              </div>
              <div>
                <span>
                  {active === "Freelances"
                    ? "FICHE FREELANCE"
                    : "FICHE MANDATAIRE"}{" "}
                  · {shared.currentUser.tradeName.toUpperCase()}
                </span>
                <h2>{selectedDirectoryName}</h2>
                <p>{selectedDirectory.subtitle}</p>
              </div>
              <button
                data-gui-copy="copy0744"
                className="project-close"
                disabled={memberAccessSaving}
                onClick={() => setSelectedDirectoryId(null)}
                aria-label="Fermer la fiche"
              >
                <GuiCopy id="copy0744.0" />
              </button>
            </div>
            <div className="project-popup-body">
              <div className="directory-status">
                <span>
                  {selectedDirectoryUser?.membershipStatus === "suspended"
                    ? selectedDirectoryUser.suspendedUntil
                      ? `Suspendu jusqu’au ${new Date(selectedDirectoryUser.suspendedUntil).toLocaleDateString("fr-CH")}`
                      : "Suspendu"
                    : selectedDirectoryUser?.status === "suspended"
                      ? "Compte suspendu"
                      : selectedDirectory.status}
                </span>
                <small data-gui-copy="copy0745">
                  <GuiCopy id="copy0745.0" />
                </small>
              </div>
              <h3 data-gui-copy="copy0746" className="directory-section-title">
                {active === "Freelances" ? (
                  <GuiCopy id="copy0746.0" />
                ) : (
                  <GuiCopy id="copy0746.1" />
                )}
              </h3>
              {active === "Freelances" &&
              selectedDirectoryUser?.role === "Freelance" ? (
                <>
                  <div className="mvp-form-grid freelancer-edit-grid">
                    <label data-gui-copy="copy1333">
                      <GuiCopy id="copy1333.0" />
                      <select
                        value={freelanceDraft.projectClass}
                        onChange={(e) =>
                          setFreelanceDraft({
                            ...freelanceDraft,
                            projectClass: e.target.value,
                          })
                        }
                      >
                        {["D", "C", "B", "A", "S"].map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </select>
                    </label>
                    <label data-gui-copy="copy1334">
                      <GuiCopy id="copy1334.0" />
                      <input
                        type="number"
                        value={freelanceDraft.credits}
                        onChange={(e) =>
                          setFreelanceDraft({
                            ...freelanceDraft,
                            credits: Number(e.target.value),
                          })
                        }
                      />
                    </label>
                    <label data-gui-copy="copy1335">
                      <GuiCopy id="copy1335.0" />
                      <input
                        type="number"
                        min="0"
                        max="5"
                        step="0.1"
                        value={freelanceDraft.note}
                        onChange={(e) =>
                          setFreelanceDraft({
                            ...freelanceDraft,
                            note: Number(e.target.value),
                          })
                        }
                      />
                    </label>
                  </div>
                  <div className="modal-actions freelancer-edit-actions">
                    <button
                      data-gui-copy="copy0747"
                      onClick={() =>
                        setFreelanceDraft({
                          name: selectedDirectoryUser.name,
                          projectClass:
                            selectedDirectoryUser.projectClass || "D",
                          credits: selectedDirectoryUser.credits ?? 0,
                          note: selectedDirectoryUser.note ?? 0,
                        })
                      }
                    >
                      <GuiCopy id="copy0747.0" />
                    </button>
                    <button
                      data-gui-copy="copy0748"
                      className="primary"
                      onClick={() => shared.onUpdateFreelancer(freelanceDraft)}
                    >
                      <GuiCopy id="copy0748.0" />
                    </button>
                  </div>
                </>
              ) : (
                <div className="directory-metrics">
                  {selectedDirectory.metrics.map((metric) => (
                    <article key={metric.label}>
                      <strong>{metric.value}</strong>
                      <span>{metric.label}</span>
                    </article>
                  ))}
                </div>
              )}
              <h3 data-gui-copy="copy0749" className="directory-section-title">
                <GuiCopy id="copy0749.0" />
              </h3>
              <div className="directory-facts">
                {selectedDirectory.facts.map((fact) => (
                  <article key={fact.label}>
                    <span>{fact.label}</span>
                    <strong>{fact.value}</strong>
                  </article>
                ))}
              </div>
              {selectedDirectoryUser && (
                <div className="modal-actions freelancer-edit-actions">
                  <button
                    type="button"
                    disabled={memberAccessSaving}
                    onClick={() =>
                      void changeMemberAccess(
                        selectedDirectoryUser.membershipStatus === "suspended"
                          ? "active"
                          : "suspended",
                      )
                    }
                  >
                    {selectedDirectoryUser.membershipStatus === "suspended"
                      ? "Réactiver l’accès"
                      : "Suspendre l’accès"}
                  </button>
                  <button
                    type="button"
                    className="danger-confirm"
                    disabled={memberAccessSaving}
                    onClick={() => void changeMemberAccess("archived")}
                  >
                    Retirer du métier
                  </button>
                </div>
              )}
              {memberAccessError && <p role="alert">{memberAccessError}</p>}
            </div>
          </section>
        </div>
      )}
      {selectedProject && (
        <div
          className="project-overlay"
          onMouseDown={() => setSelectedProject(null)}
        >
          <section
            className="project-popup"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="project-popup-head">
              <div>
                <span data-gui-copy="copy0750">
                  <GuiCopy id="copy0750.0" />
                </span>
                <h2>{selectedProject.title}</h2>
                <p>{selectedProject.meta}</p>
                <div className="project-rank-card">
                  <div className="project-class">
                    <small data-gui-copy="copy0751">
                      <GuiCopy id="copy0751.0" />
                    </small>
                    <strong>
                      {projectClassification.level.replace("Classe ", "")}
                    </strong>
                  </div>
                  <div className="project-credits">
                    <small data-gui-copy="copy0752">
                      <GuiCopy id="copy0752.0" />
                    </small>
                    <span>
                      <strong>{projectClassification.credits}</strong>
                      <i
                        data-gui-copy="copy0753"
                        className="credit-coin"
                        aria-hidden="true"
                      >
                        <GuiCopy id="copy0753.0" />
                      </i>
                    </span>
                  </div>
                </div>
              </div>
              <button
                data-gui-copy="copy0754"
                className="project-close"
                onClick={() => setSelectedProject(null)}
                aria-label="Fermer la fiche projet"
              >
                <GuiCopy id="copy0754.0" />
              </button>
            </div>
            <nav className="project-tabs" aria-label="Informations du projet">
              {projectTabs.map((tab) => (
                <button
                  key={tab}
                  className={projectTab === tab ? "active" : ""}
                  onClick={() => setProjectTab(tab)}
                >
                  {tab}
                </button>
              ))}
            </nav>
            <div className="project-popup-body">
              <div className="project-tab-title">
                <span>{projectTab}</span>
                <em>{selectedProject.tag}</em>
              </div>
              {projectTab === "Suivi" ? (
                <ProjectSessions
                  projectTitle={selectedProject.title}
                  role="Admin métier"
                />
              ) : (
                <div className="project-info-grid">
                  {projectTabItems[projectTab].map((item) => (
                    <article key={item.title}>
                      <b>{item.title}</b>
                      <p>{item.meta}</p>
                      <em>{item.tag}</em>
                    </article>
                  ))}
                </div>
              )}
              {projectTab === "Vue d’ensemble" && !selectedPortalProject && (
                <section
                  className="project-timeline"
                  aria-label="Chronologie du projet"
                >
                  <div className="timeline-heading">
                    <div>
                      <span data-gui-copy="copy0755">
                        <GuiCopy id="copy0755.0" />
                      </span>
                      <h3 data-gui-copy="copy0756">
                        <GuiCopy id="copy0756.0" />
                      </h3>
                    </div>
                    <strong>
                      {timelineClosed
                        ? "Projet clôturé · calendrier terminé"
                        : `${Math.round(timelineProgress)}% du temps écoulé`}
                    </strong>
                  </div>
                  <div className="timeline-scale">
                    <div className="timeline-arrow">
                      <i style={{ width: `${timelineProgress}%` }}></i>
                    </div>
                    <div
                      className={`timeline-today ${timelineClosed ? "closed" : ""}`}
                      style={{ left: `${timelineProgress}%` }}
                    >
                      <b data-gui-copy="copy0757">
                        {timelineClosed ? (
                          <GuiCopy id="copy0757.0" />
                        ) : (
                          <GuiCopy id="copy0757.1" />
                        )}
                      </b>
                      <span>
                        {formatTimelineDate(
                          timelineClosed ? timelineEnd : today,
                        )}
                      </span>
                    </div>
                    {timelineMilestones.map((milestone, index) => (
                      <div
                        className={`timeline-milestone ${timelineProgress >= milestone.position ? "passed" : ""}`}
                        style={{ left: `${milestone.position}%` }}
                        key={milestone.title}
                      >
                        <i>{index + 1}</i>
                        <b>{milestone.title}</b>
                        <span>{formatTimelineDate(milestone.date)}</span>
                      </div>
                    ))}
                    <div className="timeline-bound start">
                      <b data-gui-copy="copy0758">
                        <GuiCopy id="copy0758.0" />
                      </b>
                      <span>{formatTimelineDate(timelineStart)}</span>
                    </div>
                    <div className="timeline-bound end">
                      <b data-gui-copy="copy0759">
                        <GuiCopy id="copy0759.0" />
                      </b>
                      <span>{formatTimelineDate(timelineEnd)}</span>
                    </div>
                  </div>
                </section>
              )}
              {projectTab === "Vue d’ensemble" && selectedPortalProject && (
                <section className="project-timeline">
                  <div className="timeline-heading">
                    <div>
                      <span data-gui-copy="copy0760">
                        <GuiCopy id="copy0760.0" />
                      </span>
                      <h3 data-gui-copy="copy0761">
                        <GuiCopy id="copy0761.0" />
                      </h3>
                    </div>
                    {shared.currentUser.role === "Mandataire" && (
                      <button
                        data-gui-copy="copy0762"
                        onClick={() => {
                          const title =
                            window.prompt("Nom du nouveau jalon :") || "";
                          if (title) {
                            const dueAt =
                              window.prompt(
                                "Échéance (AAAA-MM-JJ), facultative :",
                              ) || "";
                            shared.onAddMilestone(
                              selectedPortalProject.id,
                              title,
                              dueAt,
                            );
                          }
                        }}
                      >
                        <GuiCopy id="copy0762.0" />
                      </button>
                    )}
                  </div>
                  <div className="mvp-card-grid">
                    {shared.milestones.filter(
                      (item) => item.projectId === selectedPortalProject.id,
                    ).length ? (
                      shared.milestones
                        .filter(
                          (item) => item.projectId === selectedPortalProject.id,
                        )
                        .map((item) => (
                          <article key={item.id}>
                            <span>{item.status.toUpperCase()}</span>
                            <h3>{item.title}</h3>
                            <p>{item.dueAt || "Sans échéance"}</p>
                            <footer>
                              {shared.currentUser.role === "Freelance" &&
                                item.status === "planned" && (
                                  <button
                                    data-gui-copy="copy0763"
                                    onClick={() =>
                                      shared.onMilestoneStatus(
                                        item.id,
                                        "in_progress",
                                      )
                                    }
                                  >
                                    <GuiCopy id="copy0763.0" />
                                  </button>
                                )}
                              {shared.currentUser.role === "Freelance" &&
                                item.status === "in_progress" && (
                                  <button
                                    data-gui-copy="copy0764"
                                    className="primary"
                                    onClick={() =>
                                      shared.onMilestoneStatus(
                                        item.id,
                                        "submitted",
                                      )
                                    }
                                  >
                                    <GuiCopy id="copy0764.0" />
                                  </button>
                                )}
                              {shared.currentUser.role === "Mandataire" &&
                                item.status === "submitted" && (
                                  <button
                                    data-gui-copy="copy0765"
                                    className="primary"
                                    onClick={() =>
                                      shared.onMilestoneStatus(
                                        item.id,
                                        "validated",
                                      )
                                    }
                                  >
                                    <GuiCopy id="copy0765.0" />
                                  </button>
                                )}
                            </footer>
                          </article>
                        ))
                    ) : (
                      <p data-gui-copy="copy0766" className="mvp-empty">
                        <GuiCopy id="copy0766.0" />
                      </p>
                    )}
                  </div>
                </section>
              )}
              {projectTab === "Vue d’ensemble" &&
                selectedPortalProject &&
                !closedProject && (
                  <div className="modal-actions">
                    {shared.currentUser.role === "Freelance" &&
                      selectedPortalProject.status === "En cours" && (
                        <button
                          data-gui-copy="copy0767"
                          className="primary"
                          onClick={() => {
                            if (
                              window.confirm(
                                "Transmettre ce projet pour validation ?",
                              )
                            )
                              shared.onProjectAction(
                                selectedPortalProject.id,
                                "request-validation",
                              );
                          }}
                        >
                          <GuiCopy id="copy0767.0" />
                        </button>
                      )}
                    {shared.currentUser.role === "Freelance" &&
                      selectedPortalProject.status ===
                        "Corrections demandées" && (
                        <button
                          data-gui-copy="copy0768"
                          className="primary"
                          onClick={() =>
                            shared.onProjectAction(
                              selectedPortalProject.id,
                              "resubmit",
                            )
                          }
                        >
                          <GuiCopy id="copy0768.0" />
                        </button>
                      )}
                    {shared.currentUser.role === "Mandataire" &&
                      selectedPortalProject.status === "En validation" && (
                        <>
                          <button
                            data-gui-copy="copy0769"
                            onClick={() => {
                              const comment =
                                window.prompt("Correction demandée :") || "";
                              if (comment)
                                shared.onProjectAction(
                                  selectedPortalProject.id,
                                  "correction",
                                  { comment },
                                );
                            }}
                          >
                            <GuiCopy id="copy0769.0" />
                          </button>
                          <button
                            data-gui-copy="copy0770"
                            className="primary"
                            onClick={() => {
                              const score = Number(
                                window.prompt(
                                  "Note du freelance (1 à 5) :",
                                  "5",
                                ),
                              );
                              if (
                                score >= 1 &&
                                score <= 5 &&
                                window.confirm(
                                  "Valider et clôturer définitivement le projet ?",
                                )
                              )
                                shared.onProjectAction(
                                  selectedPortalProject.id,
                                  "close",
                                  { score },
                                );
                            }}
                          >
                            <GuiCopy id="copy0770.0" />
                          </button>
                        </>
                      )}
                  </div>
                )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

const missionDetails: Record<
  string,
  {
    rank: "D" | "C" | "B" | "A" | "S";
    price: string;
    credits: number;
    duration: string;
    description: string;
  }
> = {
  "Mise en plan d’un pont de barillet": {
    rank: "D",
    price: "CHF 1’800",
    credits: 10,
    duration: "3 à 5 jours",
    description:
      "Réaliser deux plans de fabrication complets à partir d’une maquette 3D déjà validée.",
  },
  "Modification d’une nomenclature": {
    rank: "D",
    price: "CHF 1’250",
    credits: 15,
    duration: "2 à 3 jours",
    description:
      "Mettre à jour les références, matières et quantités d’un dossier de plans existant.",
  },
  "Construction d’un affichage simple": {
    rank: "C",
    price: "CHF 7’500",
    credits: 25,
    duration: "3 à 4 semaines",
    description:
      "Concevoir l’affichage heure, minute et petite seconde sur un mouvement mécanique existant.",
  },
  "Intégration d’une petite seconde": {
    rank: "C",
    price: "CHF 5’800",
    credits: 80,
    duration: "2 à 3 semaines",
    description:
      "Adapter un mobile de petite seconde, vérifier les entraxes et fournir les plans des composants modifiés.",
  },
  "Module de réserve de marche": {
    rank: "B",
    price: "CHF 18’500",
    credits: 45,
    duration: "6 à 8 semaines",
    description:
      "Développer un module de réserve de marche avec sa construction, ses contrôles et son dossier de plans.",
  },
  "Quantième simple": {
    rank: "B",
    price: "CHF 21’000",
    credits: 50,
    duration: "7 à 9 semaines",
    description:
      "Construire un mécanisme de date simple intégré à un calibre existant et préparer sa validation.",
  },
  "Module phase de lune": {
    rank: "A",
    price: "CHF 28’500",
    credits: 65,
    duration: "10 à 12 semaines",
    description:
      "Développer un module de phase de lune complet, de l’étude cinématique jusqu’aux livrables de validation.",
  },
  "Intégration chronographe": {
    rank: "A",
    price: "CHF 42’800",
    credits: 75,
    duration: "14 à 18 semaines",
    description:
      "Étudier et construire l’intégration d’un chronographe sur une architecture de mouvement existante.",
  },
  "Construction d’un tourbillon": {
    rank: "S",
    price: "CHF 96’000",
    credits: 90,
    duration: "24 à 30 semaines",
    description:
      "Concevoir une cage de tourbillon et son intégration dans un projet de haute horlogerie.",
  },
  "Développement d’un mouvement original": {
    rank: "S",
    price: "CHF 145’000",
    credits: 100,
    duration: "9 à 12 mois",
    description:
      "Développer l’architecture complète d’un nouveau calibre mécanique et son dossier technique.",
  },
};

const getMissionPreviewDetails = (rank: string) => {
  if (rank === "D")
    return {
      scope: "Intervention ciblée sur un dossier technique déjà structuré.",
      deliverables:
        "Plans PDF/DWG, cartouche complété et contrôle des références.",
      skills:
        "Mise en plans, cotation fonctionnelle et lecture de dossiers horlogers.",
      software: "Inventor ou Creo · Gabarits Eurêka fournis",
    };
  if (rank === "C")
    return {
      scope:
        "Adaptation ou construction simple sur une base mécanique existante.",
      deliverables:
        "Maquette 3D, plans des composants concernés et courte note de contrôle.",
      skills:
        "Construction horlogère, chaînes de cotes et intégration mécanique.",
      software: "Inventor ou Creo · Travail à distance",
    };
  if (rank === "B")
    return {
      scope:
        "Développement d’un sous-ensemble fonctionnel avec plusieurs composants.",
      deliverables:
        "Construction 3D, dossier de plans et synthèse des essais numériques.",
      skills:
        "Cinématique, dimensionnement, tolérancement et suivi de validation.",
      software: "Creo ou Inventor · Points techniques réguliers",
    };
  if (rank === "A")
    return {
      scope:
        "Développement avancé intégré à une architecture de mouvement existante.",
      deliverables:
        "Architecture, maquette complète, plans et dossier de validation intermédiaire.",
      skills:
        "Conception de complications, calculs fonctionnels et gestion des interfaces.",
      software: "CAO 3D professionnelle · Revue technique hebdomadaire",
    };
  return {
    scope:
      "Projet de haute horlogerie à forte complexité, présenté ici sans données sensibles.",
    deliverables:
      "Architecture générale, construction, dossier de plans et validation complète.",
    skills:
      "Expertise haute horlogerie, innovation mécanique et autonomie projet.",
    software: "Environnement CAO sécurisé fourni par Eurêka",
  };
};

const portalData: Record<
  string,
  Record<
    string,
    {
      intro: string;
      stats: string[];
      items: { title: string; meta: string; tag: string }[];
    }
  >
> = {
  Freelance: {
    Accueil: {
      intro: "Vos notifications et vos missions en cours.",
      stats: [],
      items: [
        {
          title: "Calibre automatique 3 aiguilles",
          meta: "EUR-024 · Échéance 18 août",
          tag: "En cours",
        },
        {
          title: "Mise en plans tourbillon",
          meta: "EUR-019 · 2 remarques reçues",
          tag: "À corriger",
        },
      ],
    },
    Projets: {
      intro:
        "Uniquement les projets sur lesquels vous travaillez actuellement ou avez déjà travaillé.",
      stats: ["1 en cours", "1 en validation", "14 clôturés"],
      items: [
        {
          title: "Intégration d’une petite seconde",
          meta: "EUR-024 · Maison Aster · Échéance 18 sept. · Classe C",
          tag: "En cours",
        },
        {
          title: "Construction d’un affichage simple",
          meta: "EUR-019 · Atelier Meridian · Livraison transmise · Classe C",
          tag: "En validation",
        },
        {
          title: "Adaptation d’un pont existant",
          meta: "EUR-012 · Orbe Manufacture · Clôturé le 22 juillet · Classe C",
          tag: "Clôturé",
        },
        {
          title: "Dossier de plans — Petite seconde",
          meta: "EUR-008 · Atelier Meridian · Clôturé le 6 juin · Classe D",
          tag: "Clôturé",
        },
        {
          title: "Correction d’une nomenclature",
          meta: "EUR-005 · Maison Aster · Clôturé le 18 avril · Classe D",
          tag: "Clôturé",
        },
      ],
    },
    "Tableau de missions": {
      intro:
        "Toutes les missions disponibles, classées de D à S avec leur valeur en crédits.",
      stats: [],
      items: [
        {
          title: "Mise en plan d’un pont de barillet",
          meta: "Mission courte · 2 plans",
          tag: "Rang D · 10 crédits",
        },
        {
          title: "Modification d’une nomenclature",
          meta: "Mise à jour d’un dossier existant",
          tag: "Rang D · 15 crédits",
        },
        {
          title: "Construction d’un affichage simple",
          meta: "Heure, minute et petite seconde",
          tag: "Rang C · 25 crédits",
        },
        {
          title: "Intégration d’une petite seconde",
          meta: "Adaptation sur mouvement existant",
          tag: "Rang C · 30 crédits",
        },
        {
          title: "Module de réserve de marche",
          meta: "Construction et mise en plans",
          tag: "Rang B · 45 crédits",
        },
        {
          title: "Quantième simple",
          meta: "Module complet sur calibre existant",
          tag: "Rang B · 50 crédits",
        },
        {
          title: "Module phase de lune",
          meta: "Développement et validation",
          tag: "Rang A · 65 crédits",
        },
        {
          title: "Intégration chronographe",
          meta: "Étude fonctionnelle et construction",
          tag: "Rang A · 75 crédits",
        },
        {
          title: "Construction d’un tourbillon",
          meta: "Projet haute horlogerie",
          tag: "Rang S · 90 crédits",
        },
        {
          title: "Développement d’un mouvement original",
          meta: "Nouveau calibre complet",
          tag: "Rang S · 100 crédits",
        },
      ],
    },
    Statistiques: {
      intro:
        "Analysez vos performances sur les projets terminés et l’évolution de votre profil.",
      stats: [
        "14 projets terminés",
        "4,7 / 5 de moyenne",
        "+28 crédits gagnés",
      ],
      items: [
        {
          title: "Respect des délais",
          meta: "13 projets livrés dans le délai prévu sur 14",
          tag: "93 %",
        },
        {
          title: "Qualité technique",
          meta: "Moyenne des évaluations validées par l’admin métier",
          tag: "4,8 / 5",
        },
        {
          title: "Validation au premier passage",
          meta: "11 livrables acceptés sans correction majeure",
          tag: "79 %",
        },
        {
          title: "Crédits gagnés",
          meta: "34 gagnés · 6 retirés depuis votre inscription",
          tag: "+28",
        },
      ],
    },
    Profil: {
      intro: "Votre niveau, vos compétences et votre historique sur Eureka.",
      stats: [],
      items: [
        {
          title: "Classe actuelle",
          meta: "Constructeur mouvement",
          tag: "Classe C",
        },
        {
          title: "Crédits disponibles",
          meta: "Maximum autorisé : 100 crédits",
          tag: "75 / 100 crédits",
        },
        {
          title: "Missions terminées",
          meta: "Depuis votre inscription",
          tag: "14 missions",
        },
      ],
    },
    "Documents de projets": {
      intro: "Téléchargez les modèles vierges utiles à vos projets.",
      stats: [],
      items: [],
    },
    "Normes & standards": {
      intro:
        "Consultez les normes et standards imposés par l’admin R&D Horlogerie. Ils sont en lecture seule.",
      stats: ["9 normes", "12 standards", "3 obligatoires"],
      items: [
        {
          title: "Standard de construction mouvement",
          meta: "Obligatoire pour EUR-024 et EUR-027",
          tag: "Lecture seule",
        },
        {
          title: "Standard de mise en plan",
          meta: "Version 4.1 définie par l’admin métier",
          tag: "Lecture seule",
        },
        { title: "NIHS 02-10", meta: "Dimensions d’emboîtage", tag: "Norme" },
      ],
    },
    Messagerie: {
      intro:
        "Échangez avec l’admin métier et les interlocuteurs autorisés de vos missions.",
      stats: ["3 non lus", "5 discussions", "2 projets"],
      items: [
        {
          title: "EUR-024 · Question sur le rouage",
          meta: "Claire : Tu peux reprendre la solution B.",
          tag: "1 non lu",
        },
        {
          title: "EUR-019 · Retour de validation",
          meta: "2 remarques techniques reçues",
          tag: "2 non lus",
        },
        {
          title: "Équipe R&D Horlogerie",
          meta: "Canal d’information du métier",
          tag: "Info",
        },
      ],
    },
    Calendrier: {
      intro: "Suivez vos livraisons, réunions et contrôles programmés.",
      stats: ["4 échéances", "2 réunions", "1 contrôle"],
      items: [
        {
          title: "Livraison étape rouage",
          meta: "Lundi 18 août · EUR-024",
          tag: "Livraison",
        },
        {
          title: "Point technique avec Claire",
          meta: "Mardi 19 août · 14:00",
          tag: "Réunion",
        },
        {
          title: "Réponse mission EUR-027",
          meta: "Mercredi 20 août · 18:00",
          tag: "Échéance",
        },
      ],
    },
    "Forum métier": {
      intro:
        "Échangez avec les professionnels du métier sans accéder aux informations confidentielles des projets.",
      stats: ["6 sujets actifs", "2 nouveaux", "32 membres"],
      items: [
        {
          title: "Tolérancement des mobiles",
          meta: "8 réponses · Dernière activité aujourd’hui",
          tag: "Technique",
        },
        {
          title: "Bonnes pratiques Inventor",
          meta: "12 réponses · Épinglé par l’admin",
          tag: "CAO",
        },
        {
          title: "Questions sur le standard de plans",
          meta: "4 réponses",
          tag: "Standard",
        },
      ],
    },
    "Salles de réunion": {
      intro:
        "Rejoignez les réunions de vos projets et les salles d’entraide autorisées entre freelances.",
      stats: ["2 salles projet", "1 entraide ouverte", "Prochaine à 14:00"],
      items: [
        {
          title: "Jalon 2 — Validation intermédiaire",
          meta: "EUR-024 · Aujourd’hui 14:00 · 4 participants",
          tag: "Projet automatique",
        },
        {
          title: "Revue finale — Tourbillon",
          meta: "EUR-019 · Jeudi 10:30 · 3 participants",
          tag: "Projet automatique",
        },
        {
          title: "Entraide — Chaînes de cotes",
          meta: "Demain 18:30 · 6 places",
          tag: "Entraide freelance",
        },
      ],
    },
    Support: {
      intro:
        "Demandez de l’aide concernant votre compte, une mission ou un problème technique.",
      stats: ["1 ticket ouvert", "4 résolus", "2 h délai moyen"],
      items: [
        {
          title: "Ticket #1042 · Accès dossier EUR-024",
          meta: "Ouvert aujourd’hui · En cours de traitement",
          tag: "Ouvert",
        },
        {
          title: "Questions techniques",
          meta: "Contacter l’administrateur du métier",
          tag: "Nouveau ticket",
        },
        {
          title: "Aide plateforme",
          meta: "Guides et réponses fréquentes",
          tag: "FAQ",
        },
      ],
    },
  },
  Mandataire: {
    Accueil: {
      intro:
        "Suivez les projets confiés à Eureka Group, vos devis et les prochaines décisions attendues.",
      stats: ["4 projets actifs", "2 devis en cours", "1 validation"],
      items: [
        {
          title: "Calibre automatique 3 aiguilles",
          meta: "EUR-024 · Avancement 68% · Prochaine étape le 18 sept.",
          tag: "En cours",
        },
        {
          title: "Module phase de lune",
          meta: "EUR-027 · Recherche du spécialiste",
          tag: "Attribution",
        },
        {
          title: "Étude barillet longue réserve",
          meta: "EUR-031 · Devis disponible",
          tag: "À valider",
        },
      ],
    },
    Projets: {
      intro:
        "Consultez l’avancement, les livrables et les validations de tous vos projets.",
      stats: ["4 actifs", "1 terminé", "1 en retard"],
      items: [
        {
          title: "EUR-024 · Calibre automatique",
          meta: "Phase : construction · Avancement 68%",
          tag: "En cours",
        },
        {
          title: "EUR-027 · Module phase de lune",
          meta: "Spécialiste en cours d’attribution",
          tag: "À attribuer",
        },
        {
          title: "EUR-019 · Tourbillon",
          meta: "Livrable final disponible",
          tag: "Validation",
        },
        {
          title: "EUR-012 · Masse oscillante",
          meta: "Terminé le 22 juillet",
          tag: "Terminé",
        },
      ],
    },
    "Demandes de devis": {
      intro:
        "Envoyez une demande à l’admin métier, puis consultez, négociez et validez les propositions reçues.",
      stats: [
        "2 demandes en cours",
        "1 proposition à valider",
        "6 devis enregistrés",
      ],
      items: [
        {
          title: "DEV-031 · Étude barillet longue réserve",
          meta: "Proposition reçue · CHF 38’400 · Délai estimé 14 semaines",
          tag: "À valider",
        },
        {
          title: "DEV-034 · Petite seconde décentrée",
          meta: "Demande envoyée · Analyse technique en cours",
          tag: "En préparation",
        },
        {
          title: "DEV-028 · Mise en plans calibre",
          meta: "Proposition acceptée le 2 août",
          tag: "Accepté",
        },
      ],
    },
    "Documents de projets": {
      intro: "Téléchargez les modèles vierges utiles à vos projets.",
      stats: [],
      items: [],
    },
    Messagerie: {
      intro: "Échangez avec l’équipe Eureka responsable de vos projets.",
      stats: ["2 non lus", "4 discussions", "3 projets"],
      items: [
        {
          title: "EUR-024 · Point d’avancement",
          meta: "Claire : Le rouage est validé.",
          tag: "1 non lu",
        },
        {
          title: "DEV-031 · Questions sur le barillet",
          meta: "Une précision est demandée",
          tag: "1 non lu",
        },
        {
          title: "Support Eureka",
          meta: "Discussion générale avec la plateforme",
          tag: "Support",
        },
      ],
    },
    Calendrier: {
      intro:
        "Visualisez les réunions, validations et dates de livraison de votre entreprise.",
      stats: ["5 échéances", "2 réunions", "1 livraison"],
      items: [
        {
          title: "Présentation intermédiaire EUR-024",
          meta: "Lundi 18 août · 10:30",
          tag: "Réunion",
        },
        {
          title: "Validation devis DEV-031",
          meta: "Mercredi 20 août",
          tag: "Décision",
        },
        {
          title: "Livraison finale EUR-019",
          meta: "Jeudi 21 août",
          tag: "Livraison",
        },
      ],
    },
    "Profil entreprise": {
      intro:
        "Gérez les informations de votre entreprise utilisées pour les projets et les contrats.",
      stats: ["Profil vérifié", "3 utilisateurs", "4 projets"],
      items: [
        {
          title: "Maison Aster SA",
          meta: "Genève · Mandataire vérifié",
          tag: "Entreprise",
        },
        {
          title: "Contacts autorisés",
          meta: "3 personnes peuvent suivre les projets",
          tag: "Accès",
        },
        {
          title: "Informations de facturation",
          meta: "Dernière vérification le 4 août",
          tag: "À jour",
        },
      ],
    },
    Support: {
      intro:
        "Contactez Eureka Group pour une question administrative, un litige ou un problème de projet.",
      stats: ["0 ticket ouvert", "3 résolus", "4 h délai moyen"],
      items: [
        {
          title: "Créer une demande de support",
          meta: "Projet, facturation ou utilisation du site",
          tag: "Nouveau",
        },
        {
          title: "Réclamation ou litige",
          meta: "Procédure confidentielle Eureka Group",
          tag: "Assistance",
        },
        {
          title: "Centre d’aide mandataire",
          meta: "Guides de création et suivi des projets",
          tag: "FAQ",
        },
      ],
    },
  },
};

function EurekaLogo() {
  return (
    <div className="page-logo">
      <i data-gui-copy="copy0771">
        <GuiCopy id="copy0771.0" />
      </i>
      <span>
        <b data-gui-copy="copy0772">
          <GuiCopy id="copy0772.0" />
        </b>
        <small data-gui-copy="copy0773">
          <GuiCopy id="copy0773.0" />
        </small>
      </span>
    </div>
  );
}

function TradeDashboard() {
  const revenueByClass = [
    { rank: "D", value: 58000, label: "CHF 58’000" },
    { rank: "C", value: 112000, label: "CHF 112’000" },
    { rank: "B", value: 146000, label: "CHF 146’000" },
    { rank: "A", value: 118000, label: "CHF 118’000" },
    { rank: "S", value: 52000, label: "CHF 52’000" },
  ];
  const maxRevenue = Math.max(...revenueByClass.map((item) => item.value));
  return (
    <section className="trade-dashboard">
      <div className="trade-kpis">
        {[
          ["Freelances enregistrés", "64", "Tous les profils du métier"],
          ["Freelances actifs", "41", "64 % des profils enregistrés"],
          ["Projets au total", "87", "Actifs et clôturés"],
          [
            "Chiffre d’affaires total",
            "CHF 486’000",
            "Toutes classes confondues",
          ],
          ["Bénéfices", "CHF 97’200", "Marge métier estimée : 20 %"],
        ].map(([label, value, detail]) => (
          <article key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
            <small>{detail}</small>
          </article>
        ))}
      </div>
      <div className="trade-dashboard-grid">
        <article className="revenue-class-chart">
          <header>
            <div>
              <span data-gui-copy="copy0774">
                <GuiCopy id="copy0774.0" />
              </span>
              <h3 data-gui-copy="copy0775">
                <GuiCopy id="copy0775.0" />
              </h3>
            </div>
            <strong data-gui-copy="copy0776">
              <GuiCopy id="copy0776.0" />
            </strong>
          </header>
          <div className="revenue-bars">
            {revenueByClass.map((item) => (
              <div key={item.rank}>
                <b>Classe {item.rank}</b>
                <span>
                  <i
                    style={{ width: `${(item.value / maxRevenue) * 100}%` }}
                  ></i>
                </span>
                <strong>{item.label}</strong>
              </div>
            ))}
          </div>
        </article>
        <article className="trade-summary-card">
          <span data-gui-copy="copy0777">
            <GuiCopy id="copy0777.0" />
          </span>
          <h3 data-gui-copy="copy0778">
            <GuiCopy id="copy0778.0" />
          </h3>
          <div>
            <b data-gui-copy="copy0779">
              <GuiCopy id="copy0779.0" />
            </b>
            <small data-gui-copy="copy0780">
              <GuiCopy id="copy0780.0" />
            </small>
          </div>
          <div>
            <b data-gui-copy="copy0781">
              <GuiCopy id="copy0781.0" />
            </b>
            <small data-gui-copy="copy0782">
              <GuiCopy id="copy0782.0" />
            </small>
          </div>
          <div>
            <b data-gui-copy="copy0783">
              <GuiCopy id="copy0783.0" />
            </b>
            <small data-gui-copy="copy0784">
              <GuiCopy id="copy0784.0" />
            </small>
          </div>
          <footer>
            <strong data-gui-copy="copy0785">
              <GuiCopy id="copy0785.0" />
            </strong>
            <span data-gui-copy="copy0786">
              <GuiCopy id="copy0786.0" />
            </span>
          </footer>
        </article>
      </div>
    </section>
  );
}

function DomainSettingsMvp() {
  const [prefix, setPrefix] = useState("EUR");
  const [milestones, setMilestones] = useState("3");
  const [margin, setMargin] = useState("5 %");
  const [newParameter, setNewParameter] = useState("");
  const [customParameters, setCustomParameters] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const addParameter = () => {
    if (!newParameter.trim()) return;
    setCustomParameters((current) => [...current, newParameter.trim()]);
    setNewParameter("");
  };
  const save = () => {
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1800);
  };
  return (
    <section className="domain-settings domain-settings-mvp">
      <div className="domain-settings-head">
        <div>
          <span data-gui-copy="copy0787">
            <GuiCopy id="copy0787.0" />
          </span>
          <h3 data-gui-copy="copy0788">
            <GuiCopy id="copy0788.0" />
          </h3>
          <p data-gui-copy="copy0789">
            <GuiCopy id="copy0789.0" />
          </p>
        </div>
        <div className="domain-owner">
          <i data-gui-copy="copy0790">
            <GuiCopy id="copy0790.0" />
          </i>
          <span>
            <small data-gui-copy="copy0791">
              <GuiCopy id="copy0791.0" />
            </small>
            <b data-gui-copy="copy0792">
              <GuiCopy id="copy0792.0" />
            </b>
            <em data-gui-copy="copy0793">
              <GuiCopy id="copy0793.0" />
            </em>
          </span>
        </div>
      </div>
      <div className="domain-settings-body">
        <aside>
          <span data-gui-copy="copy0794">
            <GuiCopy id="copy0794.0" />
          </span>
          <h4 data-gui-copy="copy0795">
            <GuiCopy id="copy0795.0" />
          </h4>
          <p data-gui-copy="copy0796">
            <GuiCopy id="copy0796.0" />
          </p>
          <div className="setting-scope">
            <i data-gui-copy="copy0797">
              <GuiCopy id="copy0797.0" />
            </i>
            <span>
              <b data-gui-copy="copy0798">
                <GuiCopy id="copy0798.0" />
              </b>
              <small data-gui-copy="copy0799">
                <GuiCopy id="copy0799.0" />
              </small>
            </span>
          </div>
        </aside>
        <main>
          <div className="setting-fields">
            <label>
              <span data-gui-copy="copy0800">
                <GuiCopy id="copy0800.0" />
              </span>
              <input
                value={prefix}
                onChange={(event) => setPrefix(event.target.value)}
              />
            </label>
            <label>
              <span data-gui-copy="copy0801">
                <GuiCopy id="copy0801.0" />
              </span>
              <input
                type="number"
                min="1"
                value={milestones}
                onChange={(event) => setMilestones(event.target.value)}
              />
            </label>
            <label>
              <span data-gui-copy="copy0802">
                <GuiCopy id="copy0802.0" />
              </span>
              <input
                value={margin}
                onChange={(event) => setMargin(event.target.value)}
              />
            </label>
          </div>
          {customParameters.length > 0 && (
            <div className="custom-settings">
              <span data-gui-copy="copy0803">
                <GuiCopy id="copy0803.0" />
              </span>
              {customParameters.map((item, index) => (
                <label key={`${item}-${index}`}>
                  <span>{item}</span>
                  <input placeholder="Définir une valeur…" />
                  <button
                    data-gui-copy="copy0804"
                    onClick={() =>
                      setCustomParameters((current) =>
                        current.filter(
                          (_, currentIndex) => currentIndex !== index,
                        ),
                      )
                    }
                  >
                    <GuiCopy id="copy0804.0" />
                  </button>
                </label>
              ))}
            </div>
          )}
          <div className="add-setting">
            <input
              value={newParameter}
              onChange={(event) => setNewParameter(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && addParameter()}
              placeholder="Nom du nouveau paramètre…"
            />
            <button data-gui-copy="copy0805" onClick={addParameter}>
              <GuiCopy id="copy0805.0" />
            </button>
          </div>
          <footer>
            <span data-gui-copy="copy0806">
              <GuiCopy id="copy0806.0" />
            </span>
            <button
              data-gui-copy="copy0807"
              className={saved ? "saved" : ""}
              onClick={save}
            >
              {saved ? (
                <GuiCopy id="copy0807.0" />
              ) : (
                <GuiCopy id="copy0807.1" />
              )}
            </button>
          </footer>
        </main>
      </div>
    </section>
  );
}

function DomainSettings() {
  const tabs = [
    "Projets",
    "Devis",
    "Facturation",
    "Classes & crédits",
    "Récompenses",
    "Responsabilités",
  ];
  const [tab, setTab] = useState("Projets");
  const [saved, setSaved] = useState(false);
  const [newParameter, setNewParameter] = useState("");
  const [customParameters, setCustomParameters] = useState<
    Record<string, string[]>
  >({});
  const [billingModes, setBillingModes] = useState([
    {
      id: 1,
      name: "Facturation à l’heure",
      unit: "Heure",
      rate: "CHF 120",
      rule: "Temps réellement déclaré",
      enabled: true,
    },
    {
      id: 2,
      name: "Facturation à la demi-journée",
      unit: "4 heures",
      rate: "CHF 450",
      rule: "Toute demi-journée commencée",
      enabled: true,
    },
    {
      id: 3,
      name: "Facturation à la journée",
      unit: "8 heures",
      rate: "CHF 850",
      rule: "Journée de travail complète",
      enabled: false,
    },
    {
      id: 4,
      name: "Facturation au forfait",
      unit: "Projet",
      rate: "Selon devis",
      rule: "Prix global validé avant attribution",
      enabled: true,
    },
    {
      id: 5,
      name: "Paiement en 3 fois",
      unit: "Échéancier",
      rate: "30 % · 40 % · 30 %",
      rule: "Acompte, jalon intermédiaire et solde",
      enabled: true,
    },
  ]);
  const [newBillingMode, setNewBillingMode] = useState("");
  const addParameter = () => {
    if (!newParameter.trim()) return;
    setCustomParameters((current) => ({
      ...current,
      [tab]: [...(current[tab] || []), newParameter.trim()],
    }));
    setNewParameter("");
  };
  const updateBillingMode = (
    id: number,
    key: "name" | "unit" | "rate" | "rule",
    value: string,
  ) =>
    setBillingModes((current) =>
      current.map((mode) =>
        mode.id === id ? { ...mode, [key]: value } : mode,
      ),
    );
  const toggleBillingMode = (id: number) =>
    setBillingModes((current) =>
      current.map((mode) =>
        mode.id === id ? { ...mode, enabled: !mode.enabled } : mode,
      ),
    );
  const addBillingMode = () => {
    if (!newBillingMode.trim()) return;
    setBillingModes((current) => [
      ...current,
      {
        id: Date.now(),
        name: newBillingMode.trim(),
        unit: "À définir",
        rate: "À définir",
        rule: "Règle à définir",
        enabled: true,
      },
    ]);
    setNewBillingMode("");
  };
  const save = () => {
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1800);
  };
  const fields: Record<
    string,
    { label: string; value: string; type?: string; hint?: string }[]
  > = {
    Projets: [
      { label: "Préfixe des projets", value: "EUR" },
      { label: "Nombre de jalons obligatoires", value: "3", type: "number" },
      { label: "Délai de validation d’un jalon", value: "5 jours ouvrés" },
      { label: "Délai du PV après une séance", value: "24 heures" },
      {
        label: "Accès après clôture",
        value: "Résumé, évaluation et PV validés",
        hint: "Les fichiers techniques restent la propriété du mandataire.",
      },
      {
        label: "Validation finale requise",
        value: "Mandataire + admin métier",
      },
    ],
    Devis: [
      { label: "Durée de validité d’un devis", value: "30 jours" },
      { label: "Marge Eurêka", value: "5 %" },
      { label: "Acompte demandé", value: "30 %" },
      { label: "Délai de réponse conseillé", value: "5 jours ouvrés" },
      { label: "Validation avant envoi", value: "Responsable du domaine" },
      {
        label: "Révision de prix autorisée",
        value: "Avant acceptation uniquement",
      },
    ],
    Facturation: [
      { label: "Devise du domaine", value: "CHF" },
      { label: "Facturation de l’acompte", value: "À l’acceptation du devis" },
      { label: "Facturation intermédiaire", value: "Après le jalon 2" },
      { label: "Solde du projet", value: "À la validation finale" },
      { label: "Délai de paiement", value: "30 jours" },
      { label: "Rappel automatique", value: "5 jours avant échéance" },
    ],
    Récompenses: [
      { label: "Note minimale sans perte", value: "3 / 5" },
      { label: "Qualité technique", value: "40 %" },
      { label: "Respect des délais", value: "25 %" },
      { label: "Communication", value: "20 %" },
      { label: "Dossier final", value: "15 %" },
      {
        label: "Validation de la récompense",
        value: "Contrôle de l’admin métier",
      },
    ],
    Responsabilités: [
      { label: "Responsable du domaine", value: "Claire Dubois" },
      { label: "Suppléant", value: "À définir" },
      { label: "Validation des classes", value: "Responsable du domaine" },
      { label: "Validation des devis", value: "Responsable ou suppléant" },
      { label: "Litiges projet", value: "Admin métier + Eurêka Group" },
      { label: "Modification des règles", value: "Journalisée et datée" },
    ],
  };
  const classes = [
    {
      rank: "D",
      min: 0,
      max: 19,
      gain: "+3",
      loss: "−2",
      scope: "Mise en plans et corrections",
    },
    {
      rank: "C",
      min: 20,
      max: 39,
      gain: "+6",
      loss: "−3",
      scope: "Adaptations et construction simple",
    },
    {
      rank: "B",
      min: 40,
      max: 59,
      gain: "+8",
      loss: "−4",
      scope: "Modules et complications simples",
    },
    {
      rank: "A",
      min: 60,
      max: 84,
      gain: "+10",
      loss: "−6",
      scope: "Développements complexes",
    },
    {
      rank: "S",
      min: 85,
      max: 100,
      gain: "+15",
      loss: "−10",
      scope: "Haute horlogerie et projets exceptionnels",
    },
  ];
  return (
    <section className="domain-settings">
      <div className="domain-settings-head">
        <div>
          <span data-gui-copy="copy0808">
            <GuiCopy id="copy0808.0" />
          </span>
          <h3 data-gui-copy="copy0809">
            <GuiCopy id="copy0809.0" />
          </h3>
          <p data-gui-copy="copy0810">
            <GuiCopy id="copy0810.0" />
          </p>
        </div>
        <div className="domain-owner">
          <i data-gui-copy="copy0811">
            <GuiCopy id="copy0811.0" />
          </i>
          <span>
            <small data-gui-copy="copy0812">
              <GuiCopy id="copy0812.0" />
            </small>
            <b data-gui-copy="copy0813">
              <GuiCopy id="copy0813.0" />
            </b>
            <em data-gui-copy="copy0814">
              <GuiCopy id="copy0814.0" />
            </em>
          </span>
        </div>
      </div>
      <nav
        className="domain-settings-tabs"
        aria-label="Catégories de paramétrage"
      >
        {tabs.map((item) => (
          <button
            className={tab === item ? "active" : ""}
            key={item}
            onClick={() => {
              setTab(item);
              setSaved(false);
            }}
          >
            {item}
          </button>
        ))}
      </nav>
      <div className="domain-settings-body">
        <aside>
          <span data-gui-copy="copy0815">
            <GuiCopy id="copy0815.0" />
          </span>
          <h4>{tab}</h4>
          <p data-gui-copy="copy0816">
            {tab === "Classes & crédits" ? (
              <GuiCopy id="copy0816.0" />
            ) : tab === "Facturation" ? (
              <GuiCopy id="copy0816.1" />
            ) : (
              <GuiCopy id="copy0816.2" />
            )}
          </p>
          <div className="setting-scope">
            <i data-gui-copy="copy0817">
              <GuiCopy id="copy0817.0" />
            </i>
            <span>
              <b data-gui-copy="copy0818">
                <GuiCopy id="copy0818.0" />
              </b>
              <small data-gui-copy="copy0819">
                <GuiCopy id="copy0819.0" />
              </small>
            </span>
          </div>
          <div className="setting-scope secure">
            <i data-gui-copy="copy0820">
              <GuiCopy id="copy0820.0" />
            </i>
            <span>
              <b data-gui-copy="copy0821">
                <GuiCopy id="copy0821.0" />
              </b>
              <small data-gui-copy="copy0822">
                <GuiCopy id="copy0822.0" />
              </small>
            </span>
          </div>
        </aside>
        <main>
          {tab === "Classes & crédits" ? (
            <>
              <div className="class-settings-title">
                <div>
                  <span data-gui-copy="copy0823">
                    <GuiCopy id="copy0823.0" />
                  </span>
                  <h4 data-gui-copy="copy0824">
                    <GuiCopy id="copy0824.0" />
                  </h4>
                </div>
                <button data-gui-copy="copy0825">
                  <GuiCopy id="copy0825.0" />
                </button>
              </div>
              <div className="class-settings-table">
                <div className="class-settings-header">
                  <span data-gui-copy="copy0826">
                    <GuiCopy id="copy0826.0" />
                  </span>
                  <span data-gui-copy="copy0827">
                    <GuiCopy id="copy0827.0" />
                  </span>
                  <span data-gui-copy="copy0828">
                    <GuiCopy id="copy0828.0" />
                  </span>
                  <span data-gui-copy="copy0829">
                    <GuiCopy id="copy0829.0" />
                  </span>
                  <span data-gui-copy="copy0830">
                    <GuiCopy id="copy0830.0" />
                  </span>
                  <span data-gui-copy="copy0831">
                    <GuiCopy id="copy0831.0" />
                  </span>
                </div>
                {classes.map((item) => (
                  <div className="class-settings-row" key={item.rank}>
                    <strong>{item.rank}</strong>
                    <label>
                      <input defaultValue={item.min} />
                    </label>
                    <label>
                      <input defaultValue={item.max} />
                    </label>
                    <label>
                      <input defaultValue={item.gain} />
                    </label>
                    <label>
                      <input defaultValue={item.loss} />
                    </label>
                    <span>{item.scope}</span>
                  </div>
                ))}
              </div>
              <div className="credit-rules">
                <label data-gui-copy="copy1336">
                  <GuiCopy id="copy1336.0" />
                  <input defaultValue="100" />
                </label>
                <label data-gui-copy="copy1337">
                  <GuiCopy id="copy1337.0" />
                  <select defaultValue="Oui, après validation">
                    <option>Oui, après validation</option>
                    <option>Non</option>
                  </select>
                </label>
                <label data-gui-copy="copy1338">
                  <GuiCopy id="copy1338.0" />
                  <select defaultValue="Automatique après contrôle">
                    <option>Automatique après contrôle</option>
                    <option>Manuel uniquement</option>
                  </select>
                </label>
              </div>
            </>
          ) : tab === "Facturation" ? (
            <>
              <div className="billing-settings-title">
                <div>
                  <span data-gui-copy="copy0832">
                    <GuiCopy id="copy0832.0" />
                  </span>
                  <h4 data-gui-copy="copy0833">
                    <GuiCopy id="copy0833.0" />
                  </h4>
                  <p data-gui-copy="copy0834">
                    <GuiCopy id="copy0834.0" />
                  </p>
                </div>
                <label data-gui-copy="copy1339">
                  <GuiCopy id="copy1339.0" />
                  <select defaultValue="CHF">
                    <option>CHF</option>
                    <option>EUR</option>
                    <option>USD</option>
                  </select>
                </label>
              </div>
              <div className="billing-mode-list">
                {billingModes.map((mode) => (
                  <article
                    className={mode.enabled ? "enabled" : ""}
                    key={mode.id}
                  >
                    <button
                      className="billing-toggle"
                      onClick={() => toggleBillingMode(mode.id)}
                      aria-label={`${mode.enabled ? "Désactiver" : "Activer"} ${mode.name}`}
                    >
                      <i></i>
                    </button>
                    <div className="billing-mode-fields">
                      <label data-gui-copy="copy1340">
                        <GuiCopy id="copy1340.0" />
                        <input
                          value={mode.name}
                          onChange={(event) =>
                            updateBillingMode(
                              mode.id,
                              "name",
                              event.target.value,
                            )
                          }
                        />
                      </label>
                      <label data-gui-copy="copy1341">
                        <GuiCopy id="copy1341.0" />
                        <input
                          value={mode.unit}
                          onChange={(event) =>
                            updateBillingMode(
                              mode.id,
                              "unit",
                              event.target.value,
                            )
                          }
                        />
                      </label>
                      <label data-gui-copy="copy1342">
                        <GuiCopy id="copy1342.0" />
                        <input
                          value={mode.rate}
                          onChange={(event) =>
                            updateBillingMode(
                              mode.id,
                              "rate",
                              event.target.value,
                            )
                          }
                        />
                      </label>
                      <label data-gui-copy="copy1343">
                        <GuiCopy id="copy1343.0" />
                        <input
                          value={mode.rule}
                          onChange={(event) =>
                            updateBillingMode(
                              mode.id,
                              "rule",
                              event.target.value,
                            )
                          }
                        />
                      </label>
                    </div>
                    <em data-gui-copy="copy0835">
                      {mode.enabled ? (
                        <GuiCopy id="copy0835.0" />
                      ) : (
                        <GuiCopy id="copy0835.1" />
                      )}
                    </em>
                  </article>
                ))}
              </div>
              <div className="billing-add">
                <input
                  value={newBillingMode}
                  onChange={(event) => setNewBillingMode(event.target.value)}
                  onKeyDown={(event) =>
                    event.key === "Enter" && addBillingMode()
                  }
                  placeholder="Ex. Paiement mensuel, au livrable…"
                />
                <button data-gui-copy="copy0836" onClick={addBillingMode}>
                  <GuiCopy id="copy0836.0" />
                </button>
              </div>
              <div className="billing-general-rules">
                <label data-gui-copy="copy1344">
                  <GuiCopy id="copy1344.0" />
                  <input defaultValue="30 jours" />
                </label>
                <label data-gui-copy="copy1345">
                  <GuiCopy id="copy1345.0" />
                  <select defaultValue="Facturation au forfait">
                    <option>Facturation au forfait</option>
                    <option>Facturation à l’heure</option>
                    <option>Facturation à la demi-journée</option>
                    <option>Paiement en 3 fois</option>
                  </select>
                </label>
                <label data-gui-copy="copy1346">
                  <GuiCopy id="copy1346.0" />
                  <select defaultValue="Validé dans le devis">
                    <option>Validé dans le devis</option>
                    <option>Choisi par l’admin métier</option>
                    <option>Choisi par le mandataire</option>
                  </select>
                </label>
              </div>
            </>
          ) : (
            <div className="setting-fields">
              {(fields[tab] || []).map((field) => (
                <label key={field.label}>
                  <span>{field.label}</span>
                  <input
                    type={field.type || "text"}
                    defaultValue={field.value}
                  />
                  {field.hint && <small>{field.hint}</small>}
                </label>
              ))}
            </div>
          )}
          {(customParameters[tab] || []).length > 0 && (
            <div className="custom-settings">
              <span data-gui-copy="copy0837">
                <GuiCopy id="copy0837.0" />
              </span>
              {customParameters[tab].map((item, index) => (
                <label key={item + index}>
                  <span>{item}</span>
                  <input placeholder="Définir une valeur…" />
                  <button
                    data-gui-copy="copy0838"
                    onClick={() =>
                      setCustomParameters((current) => ({
                        ...current,
                        [tab]: current[tab].filter((_, i) => i !== index),
                      }))
                    }
                  >
                    <GuiCopy id="copy0838.0" />
                  </button>
                </label>
              ))}
            </div>
          )}
          {tab !== "Facturation" && (
            <div className="add-setting">
              <input
                value={newParameter}
                onChange={(event) => setNewParameter(event.target.value)}
                onKeyDown={(event) => event.key === "Enter" && addParameter()}
                placeholder="Nom du nouveau paramètre…"
              />
              <button data-gui-copy="copy0839" onClick={addParameter}>
                <GuiCopy id="copy0839.0" />
              </button>
            </div>
          )}
          <footer>
            <span data-gui-copy="copy0840">
              <GuiCopy id="copy0840.0" />
            </span>
            <button className={saved ? "saved" : ""} onClick={save}>
              {saved
                ? "✓ Paramètres enregistrés"
                : "Enregistrer les modifications"}
            </button>
          </footer>
        </main>
      </div>
    </section>
  );
}

function MessagingCenter({ role }: { role: string }) {
  const [section, setSection] = useState("Boîte mail");
  const [selectedMail, setSelectedMail] = useState(0);
  const [selectedContact, setSelectedContact] = useState(0);
  const [draft, setDraft] = useState("");
  const [sentMessages, setSentMessages] = useState<Record<number, string[]>>(
    {},
  );
  const mails = [
    {
      from: "Claire Dubois",
      role: "Admin métier",
      subject: "Validation intermédiaire · EUR-024",
      preview: "Le jalon est confirmé pour jeudi à 14 h.",
      date: "10:42",
      unread: true,
      body: "Bonjour, le jalon de validation intermédiaire est confirmé pour jeudi à 14 h. Merci de déposer les derniers éléments dans le projet avant mercredi soir.",
    },
    {
      from: "Maison Aster",
      role: "Mandataire",
      subject: "Retour sur les livrables",
      preview: "Nous avons ajouté deux remarques au dossier.",
      date: "Hier",
      unread: true,
      body: "Bonjour, nous avons ajouté deux remarques au dossier de livraison. Elles concernent uniquement la présentation du plan et la nomenclature.",
    },
    {
      from: "Eurêka Group",
      role: "Plateforme",
      subject: "Mise à jour des standards métier",
      preview: "Une nouvelle version est disponible dans le partage.",
      date: "16 août",
      unread: false,
      body: "La version 2.4 des standards R&D Horlogerie est maintenant disponible dans l’onglet Partage freelance.",
    },
    {
      from: "Support IT",
      role: "Assistance technique",
      subject: "Ticket IT-108 résolu",
      preview: "Votre accès au fichier STEP a été rétabli.",
      date: "14 août",
      unread: false,
      body: "Votre accès au fichier STEP a été rétabli. Si le problème revient, vous pouvez rouvrir le ticket depuis la partie Support IT.",
    },
  ];
  const contacts = [
    {
      name: "Sophie Aubert",
      kind: "Freelance · Classe B",
      initials: "SA",
      online: true,
      last: "Je vérifie et je te redis.",
      messages: [
        "Salut, tu as déjà travaillé sur ce type de chaîne de cotes ?",
        "Oui, je peux regarder la méthode générale avec toi.",
      ],
    },
    {
      name: "Maison Aster",
      kind: "Mandataire · Client vérifié",
      initials: "MA",
      online: true,
      last: "Le document est bien reçu.",
      messages: [
        "Bonjour, le dernier document a bien été reçu.",
        "Merci, nous faisons le retour dans la journée.",
      ],
    },
    {
      name: "Claire Dubois",
      kind: "Admin métier",
      initials: "CD",
      online: false,
      last: "Le jalon est confirmé jeudi.",
      messages: [
        "Le jalon est confirmé jeudi à 14 h.",
        "Pense à déposer la version figée avant la séance.",
      ],
    },
    {
      name: "Support IT Eurêka",
      kind: "Équipe technique",
      initials: "IT",
      online: true,
      last: "Un technicien est disponible.",
      messages: [
        "Bonjour, vous êtes en ligne avec le support IT Eurêka.",
        "Décrivez votre problème et un technicien vous répondra ici.",
      ],
    },
  ];
  const contact = contacts[selectedContact];
  const sendMessage = () => {
    if (!draft.trim()) return;
    setSentMessages((current) => ({
      ...current,
      [selectedContact]: [...(current[selectedContact] || []), draft.trim()],
    }));
    setDraft("");
  };
  return (
    <section className="messaging-center">
      <nav className="messaging-tabs" aria-label="Sections de la messagerie">
        {[
          ["Boîte mail", "✉"],
          ["Chat instantané", "●"],
          ["Support IT", "?"],
        ].map(([label, icon]) => (
          <button
            key={label}
            className={section === label ? "active" : ""}
            onClick={() => setSection(label)}
          >
            <i>{icon}</i>
            <span>{label}</span>
            {label === "Boîte mail" && (
              <em data-gui-copy="copy0841">
                <GuiCopy id="copy0841.0" />
              </em>
            )}
          </button>
        ))}
      </nav>
      {section === "Boîte mail" && (
        <div className="mail-layout">
          <aside className="mail-sidebar">
            <button data-gui-copy="copy0842" className="compose-mail">
              <GuiCopy id="copy0842.0" />
            </button>
            <button data-gui-copy="copy1347" className="active">
              <GuiCopy id="copy1347.0" />
              <b data-gui-copy="copy0843">
                <GuiCopy id="copy0843.0" />
              </b>
            </button>
            <button data-gui-copy="copy0844">
              <GuiCopy id="copy0844.0" />
            </button>
            <button data-gui-copy="copy1348">
              <GuiCopy id="copy1348.0" />
              <b data-gui-copy="copy0845">
                <GuiCopy id="copy0845.0" />
              </b>
            </button>
            <button data-gui-copy="copy0846">
              <GuiCopy id="copy0846.0" />
            </button>
          </aside>
          <div className="mail-list">
            <div className="mail-list-head">
              <div>
                <span data-gui-copy="copy0847">
                  <GuiCopy id="copy0847.0" />
                </span>
                <h3 data-gui-copy="copy0848">
                  <GuiCopy id="copy0848.0" />
                </h3>
              </div>
              <label data-gui-copy="copy1349">
                <GuiCopy id="copy1349.0" />
                <input placeholder="Rechercher…" />
              </label>
            </div>
            {mails.map((mail, index) => (
              <button
                className={`${selectedMail === index ? "selected" : ""} ${mail.unread ? "unread" : ""}`}
                key={mail.subject}
                onClick={() => setSelectedMail(index)}
              >
                <i>
                  {mail.from
                    .split(" ")
                    .map((part) => part[0])
                    .join("")
                    .slice(0, 2)}
                </i>
                <span>
                  <b>{mail.from}</b>
                  <strong>{mail.subject}</strong>
                  <small>{mail.preview}</small>
                </span>
                <time>{mail.date}</time>
              </button>
            ))}
          </div>
          <article className="mail-reader">
            <div className="mail-reader-head">
              <span>{mails[selectedMail].role}</span>
              <h3>{mails[selectedMail].subject}</h3>
              <div>
                <i>
                  {mails[selectedMail].from
                    .split(" ")
                    .map((part) => part[0])
                    .join("")
                    .slice(0, 2)}
                </i>
                <p>
                  <b>{mails[selectedMail].from}</b>
                  <small>À : {role}</small>
                </p>
              </div>
            </div>
            <p>{mails[selectedMail].body}</p>
            <div className="mail-actions">
              <button data-gui-copy="copy0849">
                <GuiCopy id="copy0849.0" />
              </button>
              <button data-gui-copy="copy0850">
                <GuiCopy id="copy0850.0" />
              </button>
              <button data-gui-copy="copy0851">
                <GuiCopy id="copy0851.0" />
              </button>
            </div>
          </article>
        </div>
      )}
      {section === "Chat instantané" && (
        <div className="chat-layout">
          <aside className="chat-contacts">
            <div>
              <span data-gui-copy="copy0852">
                <GuiCopy id="copy0852.0" />
              </span>
              <button data-gui-copy="copy0853">
                <GuiCopy id="copy0853.0" />
              </button>
            </div>
            <label data-gui-copy="copy1350">
              <GuiCopy id="copy1350.0" />
              <input placeholder="Rechercher une personne…" />
            </label>
            {contacts.map((item, index) => (
              <button
                className={selectedContact === index ? "selected" : ""}
                key={item.name}
                onClick={() => setSelectedContact(index)}
              >
                <i>
                  {item.initials}
                  <em className={item.online ? "online" : ""}></em>
                </i>
                <span>
                  <b>{item.name}</b>
                  <small>{item.kind}</small>
                  <p>{item.last}</p>
                </span>
              </button>
            ))}
          </aside>
          <article className="chat-window">
            <header>
              <div className="chat-person">
                <i>
                  {contact.initials}
                  <em className={contact.online ? "online" : ""}></em>
                </i>
                <span>
                  <b>{contact.name}</b>
                  <small data-gui-copy="copy0854">
                    {contact.online ? (
                      <GuiCopy id="copy0854.0" />
                    ) : (
                      <GuiCopy id="copy0854.1" />
                    )}
                  </small>
                </span>
              </div>
              <div>
                <button data-gui-copy="copy0855">
                  <GuiCopy id="copy0855.0" />
                </button>
                <button data-gui-copy="copy0856">
                  <GuiCopy id="copy0856.0" />
                </button>
                <button data-gui-copy="copy0857">
                  <GuiCopy id="copy0857.0" />
                </button>
              </div>
            </header>
            <div className="chat-messages">
              <time data-gui-copy="copy0858">
                <GuiCopy id="copy0858.0" />
              </time>
              {contact.messages.map((message, index) => (
                <div className={index % 2 ? "mine" : ""} key={message}>
                  <span>{message}</span>
                  <small data-gui-copy="copy0859">
                    {index % 2 ? (
                      <GuiCopy id="copy0859.0" />
                    ) : (
                      <GuiCopy id="copy0859.1" />
                    )}
                  </small>
                </div>
              ))}
              {(sentMessages[selectedContact] || []).map((message, index) => (
                <div className="mine" key={message + index}>
                  <span>{message}</span>
                  <small data-gui-copy="copy0860">
                    <GuiCopy id="copy0860.0" />
                  </small>
                </div>
              ))}
            </div>
            <div className="chat-compose">
              <button data-gui-copy="copy0861">
                <GuiCopy id="copy0861.0" />
              </button>
              <input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => event.key === "Enter" && sendMessage()}
                placeholder={`Écrire à ${contact.name}…`}
              />
              <button data-gui-copy="copy0862" onClick={sendMessage}>
                <GuiCopy id="copy0862.0" />
              </button>
            </div>
          </article>
          <aside className="chat-details">
            <i>{contact.initials}</i>
            <h3>{contact.name}</h3>
            <span>{contact.kind}</span>
            <div>
              <button data-gui-copy="copy0863">
                <GuiCopy id="copy0863.0" />
              </button>
              <button data-gui-copy="copy0864">
                <GuiCopy id="copy0864.0" />
              </button>
              <button data-gui-copy="copy0865">
                <GuiCopy id="copy0865.0" />
              </button>
            </div>
            <p data-gui-copy="copy0866">
              <GuiCopy id="copy0866.0" />
            </p>
          </aside>
        </div>
      )}
      {section === "Support IT" && (
        <div className="it-center">
          <div className="it-intro">
            <i data-gui-copy="copy0867">
              <GuiCopy id="copy0867.0" />
            </i>
            <div>
              <span data-gui-copy="copy0868">
                <GuiCopy id="copy0868.0" />
              </span>
              <h3 data-gui-copy="copy0869">
                <GuiCopy id="copy0869.0" />
              </h3>
              <p data-gui-copy="copy0870">
                <GuiCopy id="copy0870.0" />
              </p>
            </div>
            <button
              data-gui-copy="copy0871"
              onClick={() => {
                setSelectedContact(3);
                setSection("Chat instantané");
              }}
            >
              <GuiCopy id="copy0871.0" />
            </button>
          </div>
          <div className="it-actions">
            <button>
              <i data-gui-copy="copy0872">
                <GuiCopy id="copy0872.0" />
              </i>
              <b data-gui-copy="copy0873">
                <GuiCopy id="copy0873.0" />
              </b>
              <span data-gui-copy="copy0874">
                <GuiCopy id="copy0874.0" />
              </span>
            </button>
            <button>
              <i data-gui-copy="copy0875">
                <GuiCopy id="copy0875.0" />
              </i>
              <b data-gui-copy="copy0876">
                <GuiCopy id="copy0876.0" />
              </b>
              <span data-gui-copy="copy0877">
                <GuiCopy id="copy0877.0" />
              </span>
            </button>
            <button>
              <i data-gui-copy="copy0878">
                <GuiCopy id="copy0878.0" />
              </i>
              <b data-gui-copy="copy0879">
                <GuiCopy id="copy0879.0" />
              </b>
              <span data-gui-copy="copy0880">
                <GuiCopy id="copy0880.0" />
              </span>
            </button>
          </div>
          <div className="it-tickets">
            <div>
              <span data-gui-copy="copy0881">
                <GuiCopy id="copy0881.0" />
              </span>
              <h3 data-gui-copy="copy0882">
                <GuiCopy id="copy0882.0" />
              </h3>
            </div>
            <article>
              <i className="open"></i>
              <span>
                <b data-gui-copy="copy0883">
                  <GuiCopy id="copy0883.0" />
                </b>
                <small data-gui-copy="copy0884">
                  <GuiCopy id="copy0884.0" />
                </small>
              </span>
              <em data-gui-copy="copy0885">
                <GuiCopy id="copy0885.0" />
              </em>
            </article>
            <article>
              <i></i>
              <span>
                <b data-gui-copy="copy0886">
                  <GuiCopy id="copy0886.0" />
                </b>
                <small data-gui-copy="copy0887">
                  <GuiCopy id="copy0887.0" />
                </small>
              </span>
              <em data-gui-copy="copy0888">
                <GuiCopy id="copy0888.0" />
              </em>
            </article>
          </div>
        </div>
      )}
    </section>
  );
}

function SimpleMessaging({ role }: { role: string }) {
  const conversations = [
    {
      name: "Claire Dubois",
      role: "Admin métier",
      initials: "CD",
      preview: "Le jalon est confirmé pour jeudi.",
      messages: [
        "Bonjour, le jalon est confirmé pour jeudi à 14 h.",
        "Parfait, je dépose les éléments avant la séance.",
      ],
    },
    {
      name: "Maison Aster",
      role: "Mandataire",
      initials: "MA",
      preview: "Le document est bien reçu.",
      messages: [
        "Bonjour, le document est bien reçu.",
        "Merci, nous revenons vers vous après vérification.",
      ],
    },
    {
      name: "Support Eurêka",
      role: "Assistance",
      initials: "IT",
      preview: "Comment pouvons-nous vous aider ?",
      messages: ["Bonjour, vous êtes en ligne avec le support Eurêka."],
    },
  ];
  const [selected, setSelected] = useState(0);
  const [draft, setDraft] = useState("");
  const [sent, setSent] = useState<Record<number, string[]>>({});
  const conversation = conversations[selected];
  const send = () => {
    if (!draft.trim()) return;
    setSent((current) => ({
      ...current,
      [selected]: [...(current[selected] || []), draft.trim()],
    }));
    setDraft("");
  };
  return (
    <section className="simple-messaging">
      <aside>
        <header>
          <div>
            <span data-gui-copy="copy0889">
              <GuiCopy id="copy0889.0" />
            </span>
            <h3 data-gui-copy="copy0890">
              <GuiCopy id="copy0890.0" />
            </h3>
          </div>
          <button data-gui-copy="copy0891" aria-label="Nouvelle conversation">
            <GuiCopy id="copy0891.0" />
          </button>
        </header>
        {conversations.map((item, index) => (
          <button
            className={selected === index ? "active" : ""}
            key={item.name}
            onClick={() => setSelected(index)}
          >
            <i>{item.initials}</i>
            <span>
              <b>{item.name}</b>
              <small>{item.role}</small>
              <p>{item.preview}</p>
            </span>
          </button>
        ))}
      </aside>
      <article>
        <header>
          <i>{conversation.initials}</i>
          <div>
            <h3>{conversation.name}</h3>
            <span>{conversation.role}</span>
          </div>
        </header>
        <div className="simple-message-thread">
          <time data-gui-copy="copy0892">
            <GuiCopy id="copy0892.0" />
          </time>
          {conversation.messages.map((message, index) => (
            <p className={index % 2 ? "mine" : ""} key={message}>
              {message}
              <small>{index % 2 ? role : conversation.name}</small>
            </p>
          ))}
          {(sent[selected] || []).map((message, index) => (
            <p className="mine" key={`${message}-${index}`}>
              {message}
              <small data-gui-copy="copy0893">
                <GuiCopy id="copy0893.0" />
              </small>
            </p>
          ))}
        </div>
        <footer>
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && send()}
            placeholder={`Écrire à ${conversation.name}…`}
          />
          <button data-gui-copy="copy0894" onClick={send}>
            <GuiCopy id="copy0894.0" />
          </button>
        </footer>
      </article>
    </section>
  );
}

function SimpleCalendar() {
  const days = Array.from({ length: 30 }, (_, index) => index + 1);
  const [events, setEvents] = useState([
    { day: 8, title: "Point projet EUR-024", time: "10:30" },
    { day: 18, title: "Validation intermédiaire", time: "14:00" },
    { day: 24, title: "Livraison technique", time: "09:00" },
  ]);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [time, setTime] = useState("09:00");
  const addEvent = () => {
    if (!selectedDay || !title.trim()) return;
    setEvents((current) => [
      ...current,
      { day: selectedDay, title: title.trim(), time },
    ]);
    setTitle("");
    setSelectedDay(null);
  };
  return (
    <section className="simple-calendar">
      <header>
        <button data-gui-copy="copy0895" aria-label="Mois précédent">
          <GuiCopy id="copy0895.0" />
        </button>
        <div>
          <span data-gui-copy="copy0896">
            <GuiCopy id="copy0896.0" />
          </span>
          <h3 data-gui-copy="copy0897">
            <GuiCopy id="copy0897.0" />
          </h3>
        </div>
        <button data-gui-copy="copy0898" aria-label="Mois suivant">
          <GuiCopy id="copy0898.0" />
        </button>
      </header>
      <div className="calendar-weekdays">
        {["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"].map((day) => (
          <b key={day}>{day}</b>
        ))}
      </div>
      <div className="calendar-grid">
        <span className="calendar-empty"></span>
        {days.map((day) => {
          const dayEvents = events.filter((event) => event.day === day);
          return (
            <button
              key={day}
              className={day === 6 ? "today" : ""}
              onClick={() => setSelectedDay(day)}
            >
              <strong>{day}</strong>
              {dayEvents.map((event) => (
                <small key={`${event.time}-${event.title}`}>
                  <b>{event.time}</b>
                  {event.title}
                </small>
              ))}
              <i data-gui-copy="copy0899">
                <GuiCopy id="copy0899.0" />
              </i>
            </button>
          );
        })}
      </div>
      {selectedDay && (
        <div
          className="calendar-modal-backdrop"
          onMouseDown={() => setSelectedDay(null)}
        >
          <section onMouseDown={(event) => event.stopPropagation()}>
            <button
              data-gui-copy="copy0900"
              className="account-modal-close"
              onClick={() => setSelectedDay(null)}
            >
              <GuiCopy id="copy0900.0" />
            </button>
            <span data-gui-copy="copy0901">
              <GuiCopy id="copy0901.0" />
            </span>
            <h3>{selectedDay} septembre 2026</h3>
            <label data-gui-copy="copy1351">
              <GuiCopy id="copy1351.0" />
              <input
                autoFocus
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Ex. Réunion de projet"
              />
            </label>
            <label data-gui-copy="copy1352">
              <GuiCopy id="copy1352.0" />
              <input
                type="time"
                value={time}
                onChange={(event) => setTime(event.target.value)}
              />
            </label>
            <footer>
              <button
                data-gui-copy="copy0902"
                onClick={() => setSelectedDay(null)}
              >
                <GuiCopy id="copy0902.0" />
              </button>
              <button
                data-gui-copy="copy0903"
                className="primary"
                onClick={addEvent}
              >
                <GuiCopy id="copy0903.0" />
              </button>
            </footer>
          </section>
        </div>
      )}
    </section>
  );
}

function ForumDiscussionPopup({
  question,
  onClose,
  onProfile,
}: {
  question: { title: string; meta: string; tag: string };
  onClose: () => void;
  onProfile: (name: string) => void;
}) {
  const [ratings, setRatings] = useState<Record<number, number>>({});
  const [helped, setHelped] = useState<number[]>([]);
  const [acceptedAnswers, setAcceptedAnswers] = useState<number[]>([]);
  const [questionClosed, setQuestionClosed] = useState(false);
  const answers = [
    {
      id: 0,
      name: "Sophie Aubert",
      initials: "SA",
      level: "B",
      job: "Ingénieure complications",
      text: "Je commence par une liste de contrôle fonctionnelle, puis je fais une revue séparée des interfaces et de la cotation. Ça évite de mélanger les deux analyses.",
      rating: 4.9,
      votes: 12,
    },
    {
      id: 1,
      name: "Nicolas Rey",
      initials: "NR",
      level: "S",
      job: "Spécialiste haute horlogerie",
      text: "Je conseille aussi de conserver une version figée avant chaque revue. La comparaison des versions aide beaucoup à identifier les écarts.",
      rating: 4.7,
      votes: 8,
    },
    {
      id: 2,
      name: "Élodie Marchand",
      initials: "EM",
      level: "C",
      job: "Constructrice habillage",
      text: "Pour les dossiers partagés, une nomenclature de contrôle commune permet à chacun de vérifier les mêmes points.",
      rating: 4.3,
      votes: 5,
    },
  ];
  const toggleHelped = (id: number) =>
    setHelped((current) => {
      if (current.includes(id)) {
        setRatings((values) => {
          const next = { ...values };
          delete next[id];
          return next;
        });
        return current.filter((item) => item !== id);
      }
      return [...current, id];
    });
  const toggleAccepted = (id: number) =>
    setAcceptedAnswers((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );
  const rankedAnswers = [...answers].sort(
    (a, b) =>
      b.votes +
        (helped.includes(b.id) && ratings[b.id] ? 1 : 0) -
        (a.votes + (helped.includes(a.id) && ratings[a.id] ? 1 : 0)) ||
      (ratings[b.id] || b.rating) - (ratings[a.id] || a.rating),
  );
  return (
    <div className="project-overlay" onMouseDown={onClose}>
      <section className="forum-popup" onMouseDown={(e) => e.stopPropagation()}>
        <button
          data-gui-copy="copy0904"
          className="project-close"
          onClick={onClose}
        >
          <GuiCopy id="copy0904.0" />
        </button>
        <span className="forum-category">
          {question.tag} · Discussion freelance
        </span>
        <h2>{question.title}</h2>
        <p className="forum-meta">{question.meta}</p>
        {questionClosed ? (
          <div className="question-closed-banner">
            <i data-gui-copy="copy0905">
              <GuiCopy id="copy0905.0" />
            </i>
            <div>
              <b data-gui-copy="copy0906">
                <GuiCopy id="copy0906.0" />
              </b>
              <span>
                {acceptedAnswers.length} réponse
                {acceptedAnswers.length > 1 ? "s" : ""} retenue
                {acceptedAnswers.length > 1 ? "s" : ""} comme solution. La
                discussion reste consultable en lecture seule.
              </span>
            </div>
          </div>
        ) : (
          <div data-gui-copy="copy0907" className="forum-warning">
            <GuiCopy id="copy0907.0" />
          </div>
        )}
        <article className="forum-question-card">
          <button
            className="forum-author"
            onClick={() => onProfile("Marc Lenoir")}
          >
            <i data-gui-copy="copy0908">
              <GuiCopy id="copy0908.0" />
            </i>
            <span>
              <b data-gui-copy="copy0909">
                <GuiCopy id="copy0909.0" />
              </b>
              <small data-gui-copy="copy0910">
                <GuiCopy id="copy0910.0" />
              </small>
            </span>
          </button>
          <p data-gui-copy="copy0911">
            <GuiCopy id="copy0911.0" />
          </p>
          <small data-gui-copy="copy0912">
            <GuiCopy id="copy0912.0" />
          </small>
        </article>
        <div className="answer-ranking-info">
          <b data-gui-copy="copy0913">
            <GuiCopy id="copy0913.0" />
          </b>
          <span data-gui-copy="copy0914">
            <GuiCopy id="copy0914.0" />
          </span>
        </div>
        <h3 data-gui-copy="copy1353" className="forum-answers-title">
          <GuiCopy id="copy1353.0" />
          <span>{answers.length}</span>
        </h3>
        <div className="forum-answers">
          {rankedAnswers.map((answer, index) => {
            const selectedRating = ratings[answer.id] || 0;
            const hasHelped = helped.includes(answer.id);
            const isAccepted = acceptedAnswers.includes(answer.id);
            const displayedRating = selectedRating || answer.rating;
            const helperCount =
              answer.votes + (hasHelped && selectedRating ? 1 : 0);
            return (
              <article
                className={`forum-answer-card ${index === 0 ? "top-ranked" : ""} ${isAccepted ? "accepted-answer" : ""}`}
                key={answer.name}
              >
                {isAccepted && (
                  <div
                    data-gui-copy="copy0915"
                    className="accepted-answer-badge"
                  >
                    <GuiCopy id="copy0915.0" />
                  </div>
                )}
                {index === 0 && !isAccepted && (
                  <div data-gui-copy="copy0916" className="best-answer-badge">
                    <GuiCopy id="copy0916.0" />
                  </div>
                )}
                <div className="answer-number">CLASSÉE N° {index + 1}</div>
                <button
                  className="forum-author"
                  onClick={() => onProfile(answer.name)}
                >
                  <i>{answer.initials}</i>
                  <span>
                    <b>{answer.name}</b>
                    <small>
                      {answer.job} · Classe {answer.level} · Voir la fiche
                    </small>
                  </span>
                </button>
                <p>{answer.text}</p>
                {!questionClosed && (
                  <button
                    className={`author-solution-check ${isAccepted ? "selected" : ""}`}
                    onClick={() => toggleAccepted(answer.id)}
                  >
                    <i data-gui-copy="copy0917">
                      {isAccepted ? (
                        <GuiCopy id="copy0917.0" />
                      ) : (
                        <GuiCopy id="copy0917.1" />
                      )}
                    </i>
                    <span>
                      <b data-gui-copy="copy0918">
                        {isAccepted ? (
                          <GuiCopy id="copy0918.0" />
                        ) : (
                          <GuiCopy id="copy0918.1" />
                        )}
                      </b>
                      <small data-gui-copy="copy0919">
                        <GuiCopy id="copy0919.0" />
                      </small>
                    </span>
                  </button>
                )}
                <div className="community-evaluation">
                  <button
                    disabled={questionClosed}
                    className={`helped-check ${hasHelped ? "checked" : ""}`}
                    onClick={() => toggleHelped(answer.id)}
                  >
                    <i data-gui-copy="copy0920">
                      {hasHelped ? (
                        <GuiCopy id="copy0920.0" />
                      ) : (
                        <GuiCopy id="copy0920.1" />
                      )}
                    </i>
                    <span>
                      <b data-gui-copy="copy0921">
                        <GuiCopy id="copy0921.0" />
                      </b>
                      <small>{helperCount} freelances aidés</small>
                    </span>
                  </button>
                  {hasHelped && !questionClosed && (
                    <div className="required-rating">
                      <div>
                        <b data-gui-copy="copy0922">
                          <GuiCopy id="copy0922.0" />
                        </b>
                        <small data-gui-copy="copy0923">
                          <GuiCopy id="copy0923.0" />
                        </small>
                      </div>
                      <div className="rating-stars">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            data-gui-copy="copy0924"
                            className={star <= selectedRating ? "active" : ""}
                            key={star}
                            onClick={() =>
                              setRatings((current) => ({
                                ...current,
                                [answer.id]: star,
                              }))
                            }
                          >
                            <GuiCopy id="copy0924.0" />
                          </button>
                        ))}
                      </div>
                      {selectedRating ? (
                        <span className="rating-confirmed">
                          ✓ Note enregistrée : {selectedRating}/5
                        </span>
                      ) : (
                        <span
                          data-gui-copy="copy0925"
                          className="rating-required"
                        >
                          <GuiCopy id="copy0925.0" />
                        </span>
                      )}
                    </div>
                  )}
                  <div className="answer-score">
                    <small data-gui-copy="copy0926">
                      <GuiCopy id="copy0926.0" />
                    </small>
                    <strong>{Number(displayedRating).toFixed(1)} / 5</strong>
                    <span>
                      {answer.votes + (selectedRating ? 1 : 0)} évaluations
                    </span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
        <div data-gui-copy="copy0927" className="helpful-explanation">
          <GuiCopy id="copy0927.0" />
        </div>
        {questionClosed ? (
          <div data-gui-copy="copy0928" className="closed-readonly">
            <GuiCopy id="copy0928.0" />
          </div>
        ) : (
          <>
            <section className="close-question-panel">
              <div>
                <span data-gui-copy="copy0929">
                  <GuiCopy id="copy0929.0" />
                </span>
                <h3 data-gui-copy="copy0930">
                  <GuiCopy id="copy0930.0" />
                </h3>
                <p data-gui-copy="copy0931">
                  <GuiCopy id="copy0931.0" />
                </p>
              </div>
              <button
                disabled={acceptedAnswers.length === 0}
                onClick={() => setQuestionClosed(true)}
              >
                Fermer la question{" "}
                {acceptedAnswers.length > 0
                  ? `· ${acceptedAnswers.length} réponse${acceptedAnswers.length > 1 ? "s" : ""}`
                  : ""}
              </button>
            </section>
            <label className="forum-reply">
              <textarea placeholder="Écrire une réponse…" />
              <button data-gui-copy="copy0932">
                <GuiCopy id="copy0932.0" />
              </button>
            </label>
          </>
        )}
      </section>
    </div>
  );
}

function UserPortal({
  role,
  active,
  onNavigate,
  shared,
  quickAccesses,
  setQuickAccesses,
}: {
  role: string;
  active: string;
  onNavigate: (section: string) => void;
  shared: MvpSharedProps;
  quickAccesses: string[];
  setQuickAccesses: React.Dispatch<React.SetStateAction<string[]>>;
}) {
  const fallback = "Accueil";
  const customScreen =
    active === "Documents" ||
    (role === "Mandataire" &&
      (active === "Devis" || active === "Postulations"));
  const displayActive =
    portalData[role]?.[active] || customScreen ? active : fallback;
  const data = portalData[role]?.[active] || portalData[role][fallback];
  const [filter, setFilter] = useState("Tous");
  const [selectedProject, setSelectedProject] = useState<{
    title: string;
    meta: string;
    tag: string;
  } | null>(null);
  const [selectedMission, setSelectedMission] = useState<{
    title: string;
    meta: string;
    tag: string;
  } | null>(null);
  const [selectedForum, setSelectedForum] = useState<{
    title: string;
    meta: string;
    tag: string;
  } | null>(null);
  const [newForumOpen, setNewForumOpen] = useState(false);
  const [forumScope, setForumScope] = useState("Toutes les questions");
  const [forumCategory, setForumCategory] = useState("Toutes");
  const [forumSubcategory, setForumSubcategory] = useState("Toutes");
  const [forumSearch, setForumSearch] = useState("");
  const [selectedForumProfile, setSelectedForumProfile] = useState<
    string | null
  >(null);
  const [selectedMeeting, setSelectedMeeting] = useState<{
    title: string;
    type: string;
    date: string;
    objective: string;
    participants: string[];
  } | null>(null);
  const [newMeetingOpen, setNewMeetingOpen] = useState(false);
  const [projectTab, setProjectTab] = useState("Vue d’ensemble");
  const [projectDocuments, setProjectDocuments] = useState<
    Record<
      string,
      { name: string; format: string; uploadedBy: string; url: string }[]
    >
  >({});
  const [projectUploadStatus, setProjectUploadStatus] = useState("");
  const [sharedLibraryFiles, setSharedLibraryFiles] = useState<
    { title: string; name: string; format: string; url: string }[]
  >([]);
  const [selectedReference, setSelectedReference] = useState<{
    title: string;
    type: string;
    format: string;
    version: string;
    description: string;
  } | null>(null);
  useEffect(() => setFilter("Tous"), [displayActive]);
  const missionBoard =
    role === "Freelance" && displayActive === "Tableau de missions";
  const projectBoard = displayActive === "Projets";
  const sharedDocumentsBoard = displayActive === "Documents";
  const mandataireRequestBoard =
    role === "Mandataire" && displayActive === "Demandes de devis";
  const mandataireQuoteBoard =
    role === "Mandataire" && displayActive === "Devis";
  const mandataireApplicationsBoard =
    role === "Mandataire" && displayActive === "Postulations";
  const statisticsBoard =
    role === "Freelance" && displayActive === "Statistiques";
  const forumBoard = role === "Freelance" && displayActive === "Forum métier";
  const meetingBoard =
    role === "Freelance" && displayActive === "Salles de réunion";
  const messagingBoard = displayActive === "Messagerie";
  const calendarBoard = displayActive === "Calendrier";
  const documentTemplatesBoard = displayActive === "Documents de projets";
  const standardsBoard = displayActive === "Normes & standards";
  useEffect(() => {
    const category = documentTemplatesBoard
      ? "Documents de projets"
      : standardsBoard
        ? "Normes & standards"
        : "";
    if (!category) {
      setSharedLibraryFiles([]);
      return;
    }
    const folders =
      role === "Freelance" ? shared.freelanceFolders : shared.mandataireFolders;
    const categoryName = category.toLowerCase();
    setSharedLibraryFiles(
      folders
        .filter((folder) => folder.name.trim().toLowerCase() === categoryName)
        .flatMap((folder) =>
          folder.documents.map((document) => ({
            title: document.name,
            name: document.fileName,
            format:
              document.fileName.split(".").pop()?.toUpperCase() || "FICHIER",
            url: document.url,
          })),
        ),
    );
  }, [
    documentTemplatesBoard,
    standardsBoard,
    role,
    shared.freelanceFolders,
    shared.mandataireFolders,
  ]);
  const referenceDocuments = [
    {
      title: "Standard de construction mouvement",
      type: "PDF",
      format: "PDF",
      version: "Version 3.2",
      description:
        "Règles de construction, bonnes pratiques et critères techniques applicables aux mouvements.",
    },
    {
      title: "Standard de mise en plan",
      type: "PDF",
      format: "PDF",
      version: "Version 4.1",
      description:
        "Présentation des plans, cotation, tolérancement et informations obligatoires.",
    },
    {
      title: "NIHS 02-10 — Dimensions d’emboîtage",
      type: "PDF",
      format: "PDF",
      version: "Norme en vigueur",
      description:
        "Référence dimensionnelle utilisée pour les interfaces d’emboîtage horloger.",
    },
    {
      title: "NIHS 91-10 — Étanchéité",
      type: "PDF",
      format: "PDF",
      version: "Norme en vigueur",
      description:
        "Méthodes et critères de contrôle de l’étanchéité avant la validation d’un projet.",
    },
    {
      title: "ISO 3159 — Chronomètres-bracelets",
      type: "PDF",
      format: "PDF",
      version: "Édition contrôlée",
      description:
        "Prescriptions relatives aux chronomètres-bracelets à oscillateur balancier-spiral.",
    },
    {
      title: "Normes internes Eurêka R&D",
      type: "Word",
      format: "DOCX",
      version: "Version 2.6",
      description:
        "Exigences complémentaires définies par l’administration métier pour les projets Eurêka.",
    },
    {
      title: "Nomenclature des composants",
      type: "Excel",
      format: "XLSX",
      version: "Version 3.0",
      description:
        "Codification commune des composants et règles de désignation utilisées dans les dossiers.",
    },
    {
      title: "Guide de contrôle des dossiers CAO",
      type: "OneNote",
      format: "ONE",
      version: "Version 2.0",
      description:
        "Méthode de contrôle des assemblages, références et versions avant livraison.",
    },
  ];
  const documentTemplates =
    role === "Freelance"
      ? [
          {
            title: "PV de séance",
            type: "Word",
            format: "DOCX",
            destination: "Suivi",
            description:
              "Compte rendu d’une séance, décisions prises et prochaines actions.",
          },
          {
            title: "Fiche de livraison technique",
            type: "Word",
            format: "DOCX",
            destination: "Documents",
            description:
              "Liste des fichiers livrés, versions et contrôles réalisés.",
          },
          {
            title: "Notes de séance",
            type: "OneNote",
            format: "ONE",
            destination: "Suivi",
            description:
              "Support de prise de notes avant la rédaction du PV définitif.",
          },
          {
            title: "Relevé de corrections",
            type: "Excel",
            format: "XLSX",
            destination: "Documents",
            description:
              "Suivi des remarques, responsables, statuts et dates de correction.",
          },
        ]
      : [
          {
            title: "Cahier des charges",
            type: "Word",
            format: "DOCX",
            destination: "Cahier des charges",
            description:
              "Objectifs, contraintes, livrables attendus et critères de validation.",
          },
          {
            title: "Fiche de demande de mission",
            type: "Word",
            format: "DOCX",
            destination: "Missions",
            description:
              "Périmètre de la mission, compétences recherchées et échéances.",
          },
          {
            title: "Validation d’un livrable",
            type: "PDF",
            format: "PDF",
            destination: "Cahier des charges",
            description:
              "Acceptation, réserves éventuelles et décision du mandataire.",
          },
          {
            title: "Grille de besoins du projet",
            type: "Excel",
            format: "XLSX",
            destination: "Missions",
            description:
              "Inventaire structuré des besoins et priorités du projet.",
          },
        ];
  const meetingRooms = [
    {
      title: "Jalon 2 — Validation intermédiaire",
      type: "Projet automatique",
      date: "Aujourd’hui · 14:00–15:00",
      objective:
        "Valider l’architecture du rouage et les interfaces avant la mise en plans.",
      participants: [
        "Marc Lenoir",
        "Claire Dubois",
        "Julien Morel",
        "Sophie Aubert",
      ],
    },
    {
      title: "Revue finale — Tourbillon",
      type: "Projet automatique",
      date: "Jeudi · 10:30–11:30",
      objective:
        "Présenter les livrables finaux et clôturer les remarques techniques.",
      participants: ["Marc Lenoir", "Claire Dubois", "Antoine Keller"],
    },
    {
      title: "Entraide — Chaînes de cotes",
      type: "Entraide freelance",
      date: "Demain · 18:30–19:15",
      objective:
        "Échanger sur les méthodes générales de contrôle des chaînes de cotes.",
      participants: ["Marc Lenoir", "Sophie Aubert", "Élodie Marchand"],
    },
  ];
  const forumQuestions = [
    {
      title: "Tolérancement des mobiles",
      meta: "8 réponses · Dernière activité aujourd’hui",
      tag: "Technique",
      subcategory: "Tolérancement",
      author: "Marc Lenoir",
      mine: true,
    },
    {
      title: "Bonnes pratiques Inventor",
      meta: "12 réponses · Épinglé par l’admin",
      tag: "CAO & logiciels",
      subcategory: "Inventor",
      author: "Sophie Aubert",
      mine: false,
    },
    {
      title: "Questions sur le standard de plans",
      meta: "4 réponses",
      tag: "Normes & standards",
      subcategory: "Mise en plan",
      author: "Marc Lenoir",
      mine: true,
    },
    {
      title: "Contrôle d’un engrenage après construction",
      meta: "6 réponses · Activité hier",
      tag: "Technique",
      subcategory: "Rouage & engrenages",
      author: "Nicolas Rey",
      mine: false,
    },
    {
      title: "Organisation d’une revue CAO à distance",
      meta: "3 réponses",
      tag: "Organisation",
      subcategory: "Suivi de projet",
      author: "Élodie Marchand",
      mine: false,
    },
  ];
  const forumSubcategories =
    forumCategory === "Toutes"
      ? [
          "Toutes",
          "Tolérancement",
          "Inventor",
          "Mise en plan",
          "Rouage & engrenages",
          "Suivi de projet",
        ]
      : forumCategory === "Technique"
        ? ["Toutes", "Tolérancement", "Rouage & engrenages"]
        : forumCategory === "CAO & logiciels"
          ? ["Toutes", "Inventor"]
          : forumCategory === "Normes & standards"
            ? ["Toutes", "Mise en plan"]
            : ["Toutes", "Suivi de projet"];
  const visibleForumQuestions = forumQuestions.filter(
    (q) =>
      (forumScope === "Toutes les questions" || q.mine) &&
      (forumCategory === "Toutes" || q.tag === forumCategory) &&
      (forumSubcategory === "Toutes" || q.subcategory === forumSubcategory) &&
      `${q.title} ${q.meta} ${q.author}`
        .toLowerCase()
        .includes(forumSearch.toLowerCase()),
  );
  const tags = missionBoard
    ? ["Tous", "Rang D", "Rang C", "Rang B", "Rang A", "Rang S"]
    : ["Tous", ...Array.from(new Set(data.items.map((i) => i.tag)))];
  const projectsForTrade = shared.acceptedProjects.filter(
    (project) => project.tradeId === shared.currentUser.tradeId,
  );
  const portalProjects =
    role === "Mandataire"
      ? projectsForTrade.filter(
          (project) => project.mandataireId === shared.currentUser.id,
        )
      : projectsForTrade.filter(
          (project) => project.freelancerId === shared.currentUser.id,
        );
  const selectedPortalProject = portalProjects.find(
    (project) => project.title === selectedProject?.title,
  );
  const availableMissions = projectsForTrade.filter(
    (project) =>
      (project.status === "À attribuer" || project.status === "Publié") &&
      !project.freelancerId,
  );
  const dynamicPortalItems = projectBoard
    ? portalProjects.map((p) => ({
        title: p.title,
        meta: `${p.id} · CHF ${p.price.toLocaleString("fr-CH")} · Classe ${p.projectClass}`,
        tag: p.status,
      }))
    : missionBoard
      ? availableMissions.map((p) => ({
          title: p.title,
          meta: `Projet publié · CHF ${p.price.toLocaleString("fr-CH")}`,
          tag: `Rang ${p.projectClass} · ${p.credits} crédits`,
        }))
      : [];
  const baseShown =
    projectBoard || missionBoard ? dynamicPortalItems : data.items;
  const shown =
    documentTemplatesBoard ||
    standardsBoard ||
    sharedDocumentsBoard ||
    mandataireRequestBoard ||
    mandataireQuoteBoard ||
    mandataireApplicationsBoard ||
    (role === "Freelance" && displayActive === "Accueil")
      ? []
      : filter === "Tous"
        ? baseShown
        : baseShown.filter((i) =>
            missionBoard ? i.tag.startsWith(filter) : i.tag === filter,
          );
  const openProject = (item: { title: string; meta: string; tag: string }) => {
    setSelectedProject(item);
    setProjectTab("Vue d’ensemble");
  };
  const rankOrder: Record<string, number> = { D: 0, C: 1, B: 2, A: 3, S: 4 };
  const loggedFreelancer =
    shared.currentUser.role === "Freelance" ? shared.currentUser : undefined;
  const freelanceRank =
    loggedFreelancer?.projectClass || shared.freelancer.projectClass;
  const freelanceCredits =
    loggedFreelancer?.credits ?? shared.freelancer.credits;
  const dynamicSelectedMission = selectedMission
    ? availableMissions.find(
        (project) => project.title === selectedMission.title,
      )
    : undefined;
  const selectedMissionDetails = selectedMission
    ? missionDetails[selectedMission.title] ||
      (dynamicSelectedMission
        ? {
            rank: dynamicSelectedMission.projectClass as
              | "D"
              | "C"
              | "B"
              | "A"
              | "S",
            price: `CHF ${dynamicSelectedMission.price.toLocaleString("fr-CH")}`,
            credits: dynamicSelectedMission.credits,
            duration: "À définir",
            description:
              "Mission créée après acceptation du devis par le mandataire.",
          }
        : null)
    : null;
  const closedProject = selectedProject?.tag === "Clôturé";
  const projectTabs = closedProject
    ? ["Vue d’ensemble", "Évaluation", "PV validés", "Documents"]
    : [
        "Vue d’ensemble",
        "Cahier des charges",
        "Missions",
        "Documents",
        "Suivi",
      ];
  const projectTabItems: Record<
    string,
    { title: string; meta: string; tag: string }[]
  > = {
    "Vue d’ensemble": selectedPortalProject
      ? [
          {
            title: "Identifiant du projet",
            meta: selectedPortalProject.id,
            tag:
              selectedPortalProject.id === localDemoProjectId
                ? "Simulation locale"
                : "Persistant",
          },
          {
            title: "État du projet",
            meta: selectedPortalProject.status,
            tag: selectedPortalProject.status,
          },
          {
            title: "Budget accepté",
            meta: `CHF ${selectedPortalProject.price.toLocaleString("fr-CH")}`,
            tag: "Virement manuel",
          },
          {
            title: "Classe et crédits",
            meta: `Classe ${selectedPortalProject.projectClass} · ${selectedPortalProject.credits} crédits immobilisés`,
            tag:
              selectedPortalProject.id === localDemoProjectId
                ? "Simulation locale"
                : "Calcul serveur",
          },
        ]
      : closedProject
        ? [
            {
              title: "Archive du projet",
              meta: selectedProject?.meta || "",
              tag: "Accès limité",
            },
            {
              title: "Éléments conservés",
              meta: "Résumé non confidentiel, évaluation finale et procès-verbaux validés.",
              tag: "Lecture seule",
            },
            {
              title: "Propriété du projet",
              meta: "Les données techniques et les livrables restent la propriété du mandataire.",
              tag: "Client",
            },
            {
              title: "Durée de conservation",
              meta: "Les droits d’accès définitifs seront paramétrés par l’admin métier.",
              tag: "À définir",
            },
          ]
        : [
            {
              title: "Mandataire",
              meta: "Maison Aster",
              tag: "Client vérifié",
            },
            {
              title: "État du projet",
              meta: selectedProject?.meta || "",
              tag: selectedProject?.tag || "En cours",
            },
            {
              title: "Responsable métier",
              meta: "Claire Dubois",
              tag: "R&D Horlogerie",
            },
            {
              title: "Budget validé",
              meta: getProjectClassification(selectedProject?.title || "")
                .price,
              tag: "Forfait",
            },
          ],
    "Cahier des charges": [
      {
        title: "Objectif",
        meta: "Développer une solution horlogère complète selon les exigences validées.",
        tag: "Validé",
      },
      {
        title: "Contraintes principales",
        meta: "Encombrement, réserve de marche, fiabilité et industrialisation.",
        tag: "4 exigences",
      },
      {
        title: "Livrables attendus",
        meta: "Maquette CAO, dossier de plans et dossier de validation.",
        tag: "3 livrables",
      },
    ],
    Missions: [
      {
        title: "Construction du rouage",
        meta: "Attribuée à Marc Lenoir · Avancement 70%",
        tag: "En cours",
      },
      {
        title: "Mise en plans",
        meta: "Attribution prévue après validation de la construction",
        tag: "À venir",
      },
      {
        title: "Contrôle fonctionnel",
        meta: "Spécialiste à sélectionner",
        tag: "À attribuer",
      },
    ],
    Documents: closedProject
      ? [
          {
            title: "Documents techniques du client",
            meta: "Plans, fichiers CAO, cahier des charges et livrables sources retirés après la clôture.",
            tag: "🔒 Accès retiré",
          },
          {
            title: "Droits d’archive à définir",
            meta: "L’admin métier pourra paramétrer précisément les documents conservés selon le contrat du projet.",
            tag: "Paramétrable",
          },
        ]
      : [
          {
            title: "Cahier des charges V2.3",
            meta: "PDF · Mis à jour le 12 août",
            tag: "Document",
          },
          {
            title: "Maquette CAO intermédiaire",
            meta: "Inventor · Déposée hier",
            tag: "CAO",
          },
          {
            title: "Compte rendu de validation",
            meta: "PDF · 3 remarques ouvertes",
            tag: "À revoir",
          },
        ],
    Suivi: [
      {
        title: "Avancement général",
        meta: "Construction en cours · prochaine étape le 18 septembre",
        tag: "68%",
      },
      {
        title: "Dernière activité",
        meta: "3 documents déposés par le freelance",
        tag: "Aujourd’hui",
      },
      {
        title: "Prochaine décision",
        meta: "Validation intermédiaire par l’admin métier",
        tag: "À planifier",
      },
    ],
    Évaluation: [
      {
        title: "Évaluation finale",
        meta: "Qualité technique 4,8 · Délais 5,0 · Communication 4,5 · Dossier final 4,7",
        tag: "4,8 / 5",
      },
      {
        title: "Crédits attribués",
        meta: "Évaluation contrôlée et validée par l’admin métier",
        tag: "+8 crédits",
      },
      {
        title: "Commentaire du mandataire",
        meta: "Travail rigoureux, livrables complets et échanges professionnels.",
        tag: "Validé",
      },
    ],
    "PV validés": [
      {
        title: "PV — Cadrage du projet",
        meta: "Document final signé · Lecture seule",
        tag: "Accessible",
      },
      {
        title: "PV — Validation intermédiaire",
        meta: "Document final signé · Lecture seule",
        tag: "Accessible",
      },
      {
        title: "PV — Clôture et livraison",
        meta: "Document final signé · Lecture seule",
        tag: "Accessible",
      },
    ],
  };
  const projectName = (selectedProject?.title || "").toLowerCase();
  const classification = getProjectClassification(selectedProject?.title || "");
  const closedTimelineEnd = projectName.includes("nomenclature")
    ? new Date(2026, 3, 18)
    : projectName.includes("dossier de plans")
      ? new Date(2026, 5, 6)
      : new Date(2026, 6, 22);
  const timelineEnd = closedProject
    ? closedTimelineEnd
    : selectedPortalProject?.id === localDemoProjectId
      ? new Date(2026, 11, 15)
      : projectName.includes("tourbillon")
        ? new Date(2026, 7, 29)
        : projectName.includes("phase de lune")
          ? new Date(2026, 8, 24)
          : projectName.includes("barillet")
            ? new Date(2026, 9, 4)
            : new Date(2026, 8, 18);
  const timelineStart = closedProject
    ? new Date(timelineEnd.getTime() - 45 * 24 * 60 * 60 * 1000)
    : new Date(2026, 7, 4);
  const today = new Date();
  const timelineProgress = closedProject
    ? 100
    : Math.max(
        0,
        Math.min(
          100,
          ((today.getTime() - timelineStart.getTime()) /
            (timelineEnd.getTime() - timelineStart.getTime())) *
            100,
        ),
      );
  const formatDate = (date: Date) =>
    date
      .toLocaleDateString("fr-CH", { day: "2-digit", month: "short" })
      .replace(".", "");
  const milestones = [
    { title: "Cadrage validé", position: 22 },
    { title: "Validation intermédiaire", position: 52 },
    { title: "Livraison technique", position: 82 },
  ].map((m) => ({
    ...m,
    date: new Date(
      timelineStart.getTime() +
        (timelineEnd.getTime() - timelineStart.getTime()) * (m.position / 100),
    ),
  }));
  const documentTabOwners: Record<string, string> = {
    "Cahier des charges": "Mandataire",
    Missions: "Mandataire",
    Documents: "Freelance",
    Suivi: "Freelance",
  };
  const documentTabDescriptions: Record<string, string> = {
    "Cahier des charges": "Document de référence transmis par le mandataire.",
    Missions: "Documents de mission transmis par le mandataire.",
    Documents: "Documents de construction déposés par le freelance.",
    Suivi: "Uniquement les procès-verbaux de séances déposés par le freelance.",
  };
  const documentAreas: Record<string, string> = {
    "Cahier des charges": "cahier_des_charges",
    Missions: "mission",
    Documents: "documents",
    Suivi: "suivi",
  };
  const projectDocumentKey = selectedProject
    ? `${selectedProject.title}::${projectTab}`
    : "";
  useEffect(() => {
    if (
      !selectedProject ||
      !selectedPortalProject ||
      closedProject ||
      !documentTabOwners[projectTab]
    )
      return;
    const currentProject = selectedProject.title;
    const currentTab = projectTab;
    const stateKey = `${currentProject}::${currentTab}`;
    if (selectedPortalProject.id === localDemoProjectId) {
      const sampleDocument =
        currentTab === "Cahier des charges"
          ? {
              name: "Cahier-des-charges.pdf",
              format: "PDF",
              uploadedBy: "Sophie Laurent",
              url: "",
            }
          : currentTab === "Missions"
            ? {
                name: "Premiere-proposition-technique.pdf",
                format: "PDF",
                uploadedBy: "Sophie Laurent",
                url: "",
              }
            : currentTab === "Documents"
              ? {
                  name: "Plan-du-prototype.step",
                  format: "STEP",
                  uploadedBy: "Camille Dubois",
                  url: "",
                }
              : {
                  name: "Compte-rendu-de-seance.pdf",
                  format: "PDF",
                  uploadedBy: "Camille Dubois",
                  url: "",
                };
      setProjectDocuments((current) => ({
        ...current,
        [stateKey]: current[stateKey] || [sampleDocument],
      }));
      setProjectUploadStatus("");
      return;
    }
    setProjectUploadStatus("Chargement des documents…");
    fetch(
      `/api/v1/documents?tradeId=${encodeURIComponent(shared.currentUser.tradeId)}&projectId=${encodeURIComponent(selectedPortalProject.id)}&area=${encodeURIComponent(documentAreas[currentTab])}`,
    )
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok)
          throw new Error(payload.error || "Chargement impossible");
        return payload;
      })
      .then((payload) => {
        setProjectDocuments((current) => ({
          ...current,
          [stateKey]: (payload.documents || []).map(
            (document: {
              original_name: string;
              mime_type: string;
              downloadUrl: string;
            }) => ({
              name: document.original_name,
              format:
                document.original_name.split(".").pop()?.toUpperCase() ||
                "FICHIER",
              uploadedBy: "Membre autorisé",
              url: document.downloadUrl,
            }),
          ),
        }));
        setProjectUploadStatus("");
      })
      .catch((error) =>
        setProjectUploadStatus(
          error instanceof Error
            ? error.message
            : "Impossible de charger les documents.",
        ),
      );
  }, [
    selectedProject,
    selectedPortalProject,
    projectTab,
    closedProject,
    shared.currentUser.tradeId,
  ]);
  const addProjectDocuments = async (tab: string, files: FileList | null) => {
    if (!files || !selectedProject || !selectedPortalProject) return;
    const selectedFiles = Array.from(files);
    const stateKey = `${selectedProject.title}::${tab}`;
    if (selectedPortalProject.id === localDemoProjectId) {
      const uploaded = selectedFiles.map((file) => ({
        name: file.name,
        format: file.name.split(".").pop()?.toUpperCase() || "FICHIER",
        uploadedBy: shared.currentUser.name,
        url: "",
      }));
      setProjectDocuments((current) => ({
        ...current,
        [stateKey]: [...uploaded, ...(current[stateKey] || [])],
      }));
      setProjectUploadStatus(
        "Fichiers ajoutés à la simulation locale uniquement.",
      );
      return;
    }
    setProjectUploadStatus(
      `Envoi de ${selectedFiles.length} fichier${selectedFiles.length > 1 ? "s" : ""}…`,
    );
    try {
      const uploaded: {
        name: string;
        format: string;
        uploadedBy: string;
        url: string;
      }[] = [];
      for (const file of selectedFiles) {
        const form = new FormData();
        form.append("file", file);
        form.append("tradeId", shared.currentUser.tradeId);
        form.append("projectId", selectedPortalProject.id);
        form.append("area", documentAreas[tab]);
        const response = await fetch("/api/v1/documents", {
          method: "POST",
          body: form,
        });
        const payload = await response.json();
        if (!response.ok)
          throw new Error(payload.error || `Impossible d’envoyer ${file.name}`);
        uploaded.push({
          name: payload.originalName,
          format:
            payload.originalName.split(".").pop()?.toUpperCase() || "FICHIER",
          uploadedBy: shared.currentUser.name,
          url: payload.downloadUrl,
        });
      }
      setProjectDocuments((current) => ({
        ...current,
        [stateKey]: [...uploaded, ...(current[stateKey] || [])],
      }));
      setProjectUploadStatus(
        `${selectedFiles.length} fichier${selectedFiles.length > 1 ? "s enregistrés" : " enregistré"} avec succès.`,
      );
      window.setTimeout(() => setProjectUploadStatus(""), 2500);
    } catch (error) {
      setProjectUploadStatus(
        error instanceof Error
          ? error.message
          : "Impossible d’envoyer le fichier.",
      );
    }
  };
  return (
    <div className={"simple-page portal-" + role.toLowerCase()}>
      <div className="role-top">
        <EurekaLogo />
        {role === "Freelance" && (
          <div className="freelance-level">
            <span>
              <small data-gui-copy="copy0933">
                <GuiCopy id="copy0933.0" />
              </small>
              <b>{freelanceRank}</b>
            </span>
            <span>
              <small data-gui-copy="copy0934">
                <GuiCopy id="copy0934.0" />
              </small>
              <strong>
                {freelanceCredits} / 100
                <i
                  data-gui-copy="copy0935"
                  className="credit-coin"
                  aria-hidden="true"
                >
                  <GuiCopy id="copy0935.0" />
                </i>
              </strong>
            </span>
            <span>
              <small data-gui-copy="copy0936">
                <GuiCopy id="copy0936.0" />
              </small>
              <strong>
                {(
                  loggedFreelancer?.note ?? shared.freelancer.note
                ).toLocaleString("fr-CH")}{" "}
                ★
              </strong>
            </span>
          </div>
        )}
      </div>
      <div className="simple-heading">
        <span>
          ESPACE {role.toUpperCase()} ·{" "}
          {shared.currentUser.tradeName.toUpperCase()}
        </span>
        <h2>{displayActive}</h2>
        <i></i>
      </div>
      {mandataireRequestBoard && (
        <MandataireQuoteFlow
          mode="requests"
          quotes={shared.quotes.filter(
            (quote) =>
              quote.tradeId === shared.currentUser.tradeId &&
              quote.mandataireId === shared.currentUser.id,
          )}
          onCreate={shared.onCreateQuote}
          onAccept={shared.onAcceptQuote}
          onConfirmPayment={shared.onConfirmQuotePayment}
          onDecision={shared.onQuoteDecision}
        />
      )}
      {mandataireQuoteBoard && (
        <MandataireQuoteFlow
          mode="quotes"
          quotes={shared.quotes.filter(
            (quote) =>
              quote.tradeId === shared.currentUser.tradeId &&
              quote.mandataireId === shared.currentUser.id,
          )}
          onCreate={shared.onCreateQuote}
          onAccept={shared.onAcceptQuote}
          onConfirmPayment={shared.onConfirmQuotePayment}
          onDecision={shared.onQuoteDecision}
        />
      )}
      {mandataireApplicationsBoard && (
        <MandataireApplicationsBoard shared={shared} />
      )}
      {sharedDocumentsBoard && (
        <SharedDocumentsFlow
          folders={
            role === "Freelance"
              ? shared.freelanceFolders
              : shared.mandataireFolders
          }
        />
      )}
      {messagingBoard && <MessagingCenter role={role} />}
      {calendarBoard && <SimpleCalendar />}
      {documentTemplatesBoard && (
        <section className="document-templates-hub">
          <div className="document-template-grid">
            {documentTemplates.map((template) => (
              <article key={template.title}>
                <div className="template-file-icon">
                  <b>{template.format}</b>
                  <i data-gui-copy="copy0937">
                    <GuiCopy id="copy0937.0" />
                  </i>
                </div>
                <span data-gui-copy="copy0938">
                  {role === "Freelance" ? (
                    <GuiCopy id="copy0938.0" />
                  ) : (
                    <GuiCopy id="copy0938.1" />
                  )}
                </span>
                <h4>{template.title}</h4>
                <strong className="template-type">
                  Type de fichier : {template.type} · {template.format}
                </strong>
                <p>{template.description}</p>
                <small data-gui-copy="copy1354">
                  <GuiCopy id="copy1354.0" />
                  <b>Projet → {template.destination}</b>
                </small>
                <footer>
                  {sharedLibraryFiles.find(
                    (file) => file.title === template.title,
                  ) ? (
                    <a
                      data-gui-copy="copy0939"
                      href={
                        sharedLibraryFiles.find(
                          (file) => file.title === template.title,
                        )?.url
                      }
                      download={
                        sharedLibraryFiles.find(
                          (file) => file.title === template.title,
                        )?.name
                      }
                    >
                      <GuiCopy id="copy0939.0" />
                    </a>
                  ) : (
                    <button data-gui-copy="copy0940" disabled>
                      <GuiCopy id="copy0940.0" />
                    </button>
                  )}
                </footer>
              </article>
            ))}
          </div>
        </section>
      )}
      {standardsBoard && (
        <section className="document-templates-hub standards-library">
          <div className="document-template-grid">
            {referenceDocuments.map((document) => (
              <article key={document.title}>
                <div className="template-file-icon">
                  <b>{document.format}</b>
                  <i data-gui-copy="copy0941">
                    <GuiCopy id="copy0941.0" />
                  </i>
                </div>
                <span data-gui-copy="copy0942">
                  <GuiCopy id="copy0942.0" />
                </span>
                <h4>{document.title}</h4>
                <strong className="template-type">
                  Type de fichier : {document.type} · {document.format}
                </strong>
                <p>{document.description}</p>
                <small data-gui-copy="copy1355">
                  <b>{document.version}</b>
                  <GuiCopy id="copy1355.0" />
                </small>
                <footer>
                  {sharedLibraryFiles.find(
                    (file) => file.title === document.title,
                  ) ? (
                    <a
                      data-gui-copy="copy0943"
                      className="consult-document"
                      href={
                        sharedLibraryFiles.find(
                          (file) => file.title === document.title,
                        )?.url
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      <GuiCopy id="copy0943.0" />
                    </a>
                  ) : (
                    <button
                      data-gui-copy="copy0944"
                      className="consult-document"
                      disabled
                    >
                      <GuiCopy id="copy0944.0" />
                    </button>
                  )}
                </footer>
              </article>
            ))}
          </div>
          {selectedReference && (
            <div
              className="reference-viewer-backdrop"
              onMouseDown={() => setSelectedReference(null)}
            >
              <section
                className="reference-viewer"
                onMouseDown={(event) => event.stopPropagation()}
              >
                <button
                  data-gui-copy="copy0945"
                  className="account-modal-close"
                  onClick={() => setSelectedReference(null)}
                >
                  <GuiCopy id="copy0945.0" />
                </button>
                <span>
                  LECTURE SEULE · {selectedReference.type.toUpperCase()}
                </span>
                <h2>{selectedReference.title}</h2>
                <small>{selectedReference.version}</small>
                <div className="reference-document-page">
                  <h3 data-gui-copy="copy0946">
                    <GuiCopy id="copy0946.0" />
                  </h3>
                  <p>{selectedReference.description}</p>
                  <p data-gui-copy="copy0947">
                    <GuiCopy id="copy0947.0" />
                  </p>
                  <div>
                    <b data-gui-copy="copy0948">
                      <GuiCopy id="copy0948.0" />
                    </b>
                    <span data-gui-copy="copy0949">
                      <GuiCopy id="copy0949.0" />
                    </span>
                  </div>
                </div>
                <footer>
                  <button
                    data-gui-copy="copy0950"
                    onClick={() => setSelectedReference(null)}
                  >
                    <GuiCopy id="copy0950.0" />
                  </button>
                </footer>
              </section>
            </div>
          )}
        </section>
      )}
      {displayActive === "Accueil" &&
        (role === "Freelance" || role === "Mandataire") && (
          <QuickAccessHome
            accesses={quickAccesses}
            onNavigate={onNavigate}
            onRemove={(section) =>
              setQuickAccesses((current) =>
                current.filter((item) => item !== section),
              )
            }
            copy={{
              heading: "copy0951.0",
              title: "copy0952.0",
              icon: "copy0954.0",
              open: "copy0955.0",
              remove: "copy0956.0",
            }}
          />
        )}
      {forumBoard && (
        <>
          <div className="forum-toolbar">
            <div>
              <b data-gui-copy="copy0960">
                <GuiCopy id="copy0960.0" />
              </b>
              <span data-gui-copy="copy0961">
                <GuiCopy id="copy0961.0" />
              </span>
            </div>
            <button
              data-gui-copy="copy0962"
              onClick={() => setNewForumOpen(true)}
            >
              <GuiCopy id="copy0962.0" />
            </button>
            <div className="forum-navigation">
              <nav>
                {["Toutes les questions", "Mes questions"].map((scope) => (
                  <button
                    className={forumScope === scope ? "active" : ""}
                    key={scope}
                    onClick={() => setForumScope(scope)}
                  >
                    {scope}
                  </button>
                ))}
              </nav>
              <label className="forum-search">
                <span data-gui-copy="copy0963">
                  <GuiCopy id="copy0963.0" />
                </span>
                <input
                  value={forumSearch}
                  onChange={(e) => setForumSearch(e.target.value)}
                  placeholder="Rechercher une question…"
                />
              </label>
            </div>
            <div className="forum-filter-group">
              <small data-gui-copy="copy0964">
                <GuiCopy id="copy0964.0" />
              </small>
              <div>
                {[
                  "Toutes",
                  "Technique",
                  "CAO & logiciels",
                  "Normes & standards",
                  "Organisation",
                ].map((category) => (
                  <button
                    className={forumCategory === category ? "active" : ""}
                    key={category}
                    onClick={() => {
                      setForumCategory(category);
                      setForumSubcategory("Toutes");
                    }}
                  >
                    {category}
                  </button>
                ))}
              </div>
            </div>
            <div className="forum-filter-group subcategories">
              <small data-gui-copy="copy0965">
                <GuiCopy id="copy0965.0" />
              </small>
              <div>
                {forumSubcategories.map((subcategory) => (
                  <button
                    className={forumSubcategory === subcategory ? "active" : ""}
                    key={subcategory}
                    onClick={() => setForumSubcategory(subcategory)}
                  >
                    {subcategory}
                  </button>
                ))}
              </div>
            </div>
            <section className="forum-topics">
              {visibleForumQuestions.map((item) => (
                <button key={item.title} onClick={() => setSelectedForum(item)}>
                  <span>
                    {item.tag} · {item.subcategory}
                  </span>
                  <h3>{item.title}</h3>
                  <p>{item.meta}</p>
                  <small>
                    Posée par {item.author}
                    {item.mine ? " · Ma question" : ""}
                  </small>
                  <em data-gui-copy="copy0966">
                    <GuiCopy id="copy0966.0" />
                  </em>
                </button>
              ))}
            </section>
            {visibleForumQuestions.length === 0 && (
              <div data-gui-copy="copy0967" className="forum-empty">
                <GuiCopy id="copy0967.0" />
              </div>
            )}
          </div>
          {selectedForum && (
            <ForumDiscussionPopup
              question={selectedForum}
              onClose={() => setSelectedForum(null)}
              onProfile={setSelectedForumProfile}
            />
          )}
          {selectedForumProfile && (
            <div
              className="profile-overlay"
              onMouseDown={() => setSelectedForumProfile(null)}
            >
              <section
                className="forum-profile-card"
                onMouseDown={(e) => e.stopPropagation()}
              >
                <button
                  data-gui-copy="copy0968"
                  className="project-close"
                  onClick={() => setSelectedForumProfile(null)}
                >
                  <GuiCopy id="copy0968.0" />
                </button>
                <div className="forum-profile-head">
                  <i>
                    {selectedForumProfile
                      .split(" ")
                      .map((name) => name[0])
                      .join("")}
                  </i>
                  <div>
                    <span data-gui-copy="copy0969">
                      <GuiCopy id="copy0969.0" />
                    </span>
                    <h2>{selectedForumProfile}</h2>
                    <p data-gui-copy="copy0970">
                      {selectedForumProfile === "Nicolas Rey" ? (
                        <GuiCopy id="copy0970.0" />
                      ) : selectedForumProfile === "Sophie Aubert" ? (
                        <GuiCopy id="copy0970.1" />
                      ) : selectedForumProfile === "Élodie Marchand" ? (
                        <GuiCopy id="copy0970.2" />
                      ) : (
                        <GuiCopy id="copy0970.3" />
                      )}
                    </p>
                  </div>
                </div>
                <div className="forum-profile-stats">
                  <article>
                    <strong data-gui-copy="copy0971">
                      <GuiCopy id="copy0971.0" />
                    </strong>
                    <span data-gui-copy="copy0972">
                      <GuiCopy id="copy0972.0" />
                    </span>
                  </article>
                  <article>
                    <strong data-gui-copy="copy0973">
                      <GuiCopy id="copy0973.0" />
                    </strong>
                    <span data-gui-copy="copy0974">
                      <GuiCopy id="copy0974.0" />
                    </span>
                  </article>
                  <article>
                    <strong data-gui-copy="copy0975">
                      <GuiCopy id="copy0975.0" />
                    </strong>
                    <span data-gui-copy="copy0976">
                      <GuiCopy id="copy0976.0" />
                    </span>
                  </article>
                </div>
                <h3 data-gui-copy="copy0977">
                  <GuiCopy id="copy0977.0" />
                </h3>
                <div className="forum-profile-skills">
                  <span data-gui-copy="copy0978">
                    <GuiCopy id="copy0978.0" />
                  </span>
                  <span data-gui-copy="copy0979">
                    <GuiCopy id="copy0979.0" />
                  </span>
                  <span data-gui-copy="copy0980">
                    <GuiCopy id="copy0980.0" />
                  </span>
                  <span data-gui-copy="copy0981">
                    <GuiCopy id="copy0981.0" />
                  </span>
                </div>
                <button data-gui-copy="copy0982" className="forum-profile-open">
                  <GuiCopy id="copy0982.0" />
                </button>
              </section>
            </div>
          )}
          {newForumOpen && (
            <div
              className="project-overlay"
              onMouseDown={() => setNewForumOpen(false)}
            >
              <section
                className="forum-popup new-topic"
                onMouseDown={(e) => e.stopPropagation()}
              >
                <button
                  data-gui-copy="copy0983"
                  className="project-close"
                  onClick={() => setNewForumOpen(false)}
                >
                  <GuiCopy id="copy0983.0" />
                </button>
                <span data-gui-copy="copy0984" className="forum-category">
                  <GuiCopy id="copy0984.0" />
                </span>
                <h2 data-gui-copy="copy0985">
                  <GuiCopy id="copy0985.0" />
                </h2>
                <div className="forum-taxonomy">
                  <label data-gui-copy="copy1356">
                    <GuiCopy id="copy1356.0" />
                    <select>
                      <option>Technique horlogère</option>
                      <option>CAO & logiciels</option>
                      <option>Normes & standards</option>
                      <option>Organisation du travail</option>
                    </select>
                  </label>
                  <label data-gui-copy="copy1357">
                    <GuiCopy id="copy1357.0" />
                    <select>
                      <option>Rouage & engrenages</option>
                      <option>Barillet & réserve de marche</option>
                      <option>Échappement</option>
                      <option>Tolérancement & chaînes de cotes</option>
                      <option>Mise en plan</option>
                      <option>Prototypage & validation</option>
                    </select>
                  </label>
                </div>
                <label
                  data-gui-copy="copy1358"
                  className="forum-question-title"
                >
                  <GuiCopy id="copy1358.0" />
                  <small data-gui-copy="copy0986">
                    <GuiCopy id="copy0986.0" />
                  </small>
                  <input placeholder="Ex. Contrôle de l’entraxe entre deux mobiles" />
                </label>
                <label data-gui-copy="copy1359">
                  <GuiCopy id="copy1359.0" />
                  <textarea placeholder="Expliquez votre problème sans citer le client ni joindre de données confidentielles…" />
                </label>
                <div data-gui-copy="copy0987" className="forum-warning">
                  <GuiCopy id="copy0987.0" />
                </div>
                <button
                  data-gui-copy="copy0988"
                  className="forum-publish"
                  onClick={() => setNewForumOpen(false)}
                >
                  <GuiCopy id="copy0988.0" />
                </button>
              </section>
            </div>
          )}
        </>
      )}
      {meetingBoard && (
        <>
          <section className="meeting-hub">
            <div className="meeting-hub-head">
              <div>
                <span data-gui-copy="copy0989">
                  <GuiCopy id="copy0989.0" />
                </span>
                <h3 data-gui-copy="copy0990">
                  <GuiCopy id="copy0990.0" />
                </h3>
                <p data-gui-copy="copy0991">
                  <GuiCopy id="copy0991.0" />
                </p>
              </div>
              <button
                data-gui-copy="copy0992"
                onClick={() => setNewMeetingOpen(true)}
              >
                <GuiCopy id="copy0992.0" />
              </button>
            </div>
            <div className="meeting-security">
              <i data-gui-copy="copy0993">
                <GuiCopy id="copy0993.0" />
              </i>
              <div>
                <b data-gui-copy="copy0994">
                  <GuiCopy id="copy0994.0" />
                </b>
                <span data-gui-copy="copy0995">
                  <GuiCopy id="copy0995.0" />
                </span>
              </div>
            </div>
            <div className="meeting-section-title">
              <span data-gui-copy="copy0996">
                <GuiCopy id="copy0996.0" />
              </span>
              <h3 data-gui-copy="copy0997">
                <GuiCopy id="copy0997.0" />
              </h3>
            </div>
            <div className="meeting-rooms">
              {meetingRooms
                .filter((room) => room.type === "Projet automatique")
                .map((room, index) => (
                  <button
                    key={room.title}
                    onClick={() => setSelectedMeeting(room)}
                  >
                    <div className="meeting-live-icon">
                      <i></i>
                      <b data-gui-copy="copy0998">
                        {index === 0 ? (
                          <GuiCopy id="copy0998.0" />
                        ) : (
                          <GuiCopy id="copy0998.1" />
                        )}
                      </b>
                    </div>
                    <span>{room.type}</span>
                    <h3>{room.title}</h3>
                    <time>{room.date}</time>
                    <p>{room.objective}</p>
                    <small>
                      {room.participants.length} participants autorisés · Accès
                      projet sécurisé
                    </small>
                    <em data-gui-copy="copy0999">
                      <GuiCopy id="copy0999.0" />
                    </em>
                  </button>
                ))}
            </div>
            <div className="meeting-section-title help">
              <span data-gui-copy="copy1000">
                <GuiCopy id="copy1000.0" />
              </span>
              <h3 data-gui-copy="copy1001">
                <GuiCopy id="copy1001.0" />
              </h3>
            </div>
            <div className="meeting-rooms help-rooms">
              {meetingRooms
                .filter((room) => room.type === "Entraide freelance")
                .map((room) => (
                  <button
                    key={room.title}
                    onClick={() => setSelectedMeeting(room)}
                  >
                    <div className="meeting-live-icon community">
                      <i></i>
                      <b data-gui-copy="copy1002">
                        <GuiCopy id="copy1002.0" />
                      </b>
                    </div>
                    <span>{room.type}</span>
                    <h3>{room.title}</h3>
                    <time>{room.date}</time>
                    <p>{room.objective}</p>
                    <small>
                      {room.participants.length} participants · Aucun fichier
                      projet autorisé
                    </small>
                    <em data-gui-copy="copy1003">
                      <GuiCopy id="copy1003.0" />
                    </em>
                  </button>
                ))}
            </div>
          </section>
          {selectedMeeting && (
            <div
              className="project-overlay"
              onMouseDown={() => setSelectedMeeting(null)}
            >
              <section
                className="meeting-popup"
                onMouseDown={(e) => e.stopPropagation()}
              >
                <button
                  data-gui-copy="copy1004"
                  className="project-close"
                  onClick={() => setSelectedMeeting(null)}
                >
                  <GuiCopy id="copy1004.0" />
                </button>
                <span>{selectedMeeting.type}</span>
                <h2>{selectedMeeting.title}</h2>
                <time>{selectedMeeting.date}</time>
                <div
                  className={`meeting-access ${selectedMeeting.type === "Projet automatique" ? "project" : "community"}`}
                >
                  <i data-gui-copy="copy1005">
                    {selectedMeeting.type === "Projet automatique" ? (
                      <GuiCopy id="copy1005.0" />
                    ) : (
                      <GuiCopy id="copy1005.1" />
                    )}
                  </i>
                  <div>
                    <b data-gui-copy="copy1006">
                      {selectedMeeting.type === "Projet automatique" ? (
                        <GuiCopy id="copy1006.0" />
                      ) : (
                        <GuiCopy id="copy1006.1" />
                      )}
                    </b>
                    <p data-gui-copy="copy1007">
                      {selectedMeeting.type === "Projet automatique" ? (
                        <GuiCopy id="copy1007.0" />
                      ) : (
                        <GuiCopy id="copy1007.1" />
                      )}
                    </p>
                  </div>
                </div>
                <article className="meeting-objective">
                  <small data-gui-copy="copy1008">
                    <GuiCopy id="copy1008.0" />
                  </small>
                  <p>{selectedMeeting.objective}</p>
                </article>
                <h3 data-gui-copy="copy1009">
                  <GuiCopy id="copy1009.0" />
                </h3>
                <div className="meeting-participants">
                  {selectedMeeting.participants.map((name) => (
                    <button
                      key={name}
                      onClick={() => setSelectedForumProfile(name)}
                    >
                      <i>
                        {name
                          .split(" ")
                          .map((part) => part[0])
                          .join("")}
                      </i>
                      <span>{name}</span>
                    </button>
                  ))}
                </div>
                <button data-gui-copy="copy1010" className="join-meeting">
                  <GuiCopy id="copy1010.0" />
                </button>
              </section>
            </div>
          )}
          {newMeetingOpen && (
            <div
              className="project-overlay"
              onMouseDown={() => setNewMeetingOpen(false)}
            >
              <section
                className="meeting-popup create-meeting"
                onMouseDown={(e) => e.stopPropagation()}
              >
                <button
                  data-gui-copy="copy1011"
                  className="project-close"
                  onClick={() => setNewMeetingOpen(false)}
                >
                  <GuiCopy id="copy1011.0" />
                </button>
                <span data-gui-copy="copy1012">
                  <GuiCopy id="copy1012.0" />
                </span>
                <h2 data-gui-copy="copy1013">
                  <GuiCopy id="copy1013.0" />
                </h2>
                <label data-gui-copy="copy1360">
                  <GuiCopy id="copy1360.0" />
                  <input placeholder="Ex. Méthodes générales de tolérancement" />
                </label>
                <div className="meeting-form-grid">
                  <label data-gui-copy="copy1361">
                    <GuiCopy id="copy1361.0" />
                    <input type="date" />
                  </label>
                  <label data-gui-copy="copy1362">
                    <GuiCopy id="copy1362.0" />
                    <input type="time" />
                  </label>
                  <label data-gui-copy="copy1363">
                    <GuiCopy id="copy1363.0" />
                    <select>
                      <option>30 minutes</option>
                      <option>45 minutes</option>
                      <option>1 heure</option>
                    </select>
                  </label>
                  <label data-gui-copy="copy1364">
                    <GuiCopy id="copy1364.0" />
                    <select>
                      <option>4 freelances</option>
                      <option>6 freelances</option>
                      <option>8 freelances</option>
                    </select>
                  </label>
                </div>
                <label data-gui-copy="copy1365">
                  <GuiCopy id="copy1365.0" />
                  <textarea placeholder="Décrivez le sujet général, sans citer de projet ni de client…" />
                </label>
                <div className="meeting-rules">
                  <b data-gui-copy="copy1014">
                    <GuiCopy id="copy1014.0" />
                  </b>
                  <span data-gui-copy="copy1015">
                    <GuiCopy id="copy1015.0" />
                  </span>
                </div>
                <label data-gui-copy="copy1366" className="meeting-confirm">
                  <input type="checkbox" />
                  <GuiCopy id="copy1366.0" />
                </label>
                <button
                  data-gui-copy="copy1016"
                  className="join-meeting"
                  onClick={() => setNewMeetingOpen(false)}
                >
                  <GuiCopy id="copy1016.0" />
                </button>
              </section>
            </div>
          )}
        </>
      )}
      {meetingBoard && selectedForumProfile && (
        <div
          className="profile-overlay"
          onMouseDown={() => setSelectedForumProfile(null)}
        >
          <section
            className="forum-profile-card"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button
              data-gui-copy="copy1017"
              className="project-close"
              onClick={() => setSelectedForumProfile(null)}
            >
              <GuiCopy id="copy1017.0" />
            </button>
            <div className="forum-profile-head">
              <i>
                {selectedForumProfile
                  .split(" ")
                  .map((name) => name[0])
                  .join("")}
              </i>
              <div>
                <span data-gui-copy="copy1018">
                  <GuiCopy id="copy1018.0" />
                </span>
                <h2>{selectedForumProfile}</h2>
                <p data-gui-copy="copy1019">
                  <GuiCopy id="copy1019.0" />
                </p>
              </div>
            </div>
            <div className="forum-profile-stats">
              <article>
                <strong data-gui-copy="copy1020">
                  <GuiCopy id="copy1020.0" />
                </strong>
                <span data-gui-copy="copy1021">
                  <GuiCopy id="copy1021.0" />
                </span>
              </article>
              <article>
                <strong data-gui-copy="copy1022">
                  <GuiCopy id="copy1022.0" />
                </strong>
                <span data-gui-copy="copy1023">
                  <GuiCopy id="copy1023.0" />
                </span>
              </article>
              <article>
                <strong data-gui-copy="copy1024">
                  <GuiCopy id="copy1024.0" />
                </strong>
                <span data-gui-copy="copy1025">
                  <GuiCopy id="copy1025.0" />
                </span>
              </article>
            </div>
            <button data-gui-copy="copy1026" className="forum-profile-open">
              <GuiCopy id="copy1026.0" />
            </button>
          </section>
        </div>
      )}
      {displayActive !== "Accueil" &&
        !projectBoard &&
        !statisticsBoard &&
        !messagingBoard &&
        !calendarBoard &&
        !missionBoard &&
        !documentTemplatesBoard &&
        !standardsBoard &&
        !sharedDocumentsBoard &&
        !mandataireRequestBoard &&
        !mandataireQuoteBoard &&
        !mandataireApplicationsBoard && (
          <div className="simple-filters">
            {tags.slice(0, 6).map((t) => (
              <button
                key={t}
                className={filter === t ? "selected" : ""}
                onClick={() => setFilter(t)}
              >
                {t}
              </button>
            ))}
          </div>
        )}
      {statisticsBoard ? (
        <section className="freelance-statistics">
          <div className="freelance-stat-kpis">
            <article>
              <small data-gui-copy="copy1027">
                <GuiCopy id="copy1027.0" />
              </small>
              <strong data-gui-copy="copy1367">
                <GuiCopy id="copy1367.0" />
                <i data-gui-copy="copy1028">
                  <GuiCopy id="copy1028.0" />
                </i>
              </strong>
              <span data-gui-copy="copy1029">
                <GuiCopy id="copy1029.0" />
              </span>
            </article>
            <article>
              <small data-gui-copy="copy1030">
                <GuiCopy id="copy1030.0" />
              </small>
              <strong data-gui-copy="copy1031">
                <GuiCopy id="copy1031.0" />
              </strong>
              <span data-gui-copy="copy1032">
                <GuiCopy id="copy1032.0" />
              </span>
            </article>
            <article>
              <small data-gui-copy="copy1033">
                <GuiCopy id="copy1033.0" />
              </small>
              <strong>
                +28{" "}
                <i
                  data-gui-copy="copy1034"
                  className="credit-coin"
                  aria-hidden="true"
                >
                  <GuiCopy id="copy1034.0" />
                </i>
              </strong>
              <span data-gui-copy="copy1035">
                <GuiCopy id="copy1035.0" />
              </span>
            </article>
            <article>
              <small data-gui-copy="copy1036">
                <GuiCopy id="copy1036.0" />
              </small>
              <strong data-gui-copy="copy1037">
                <GuiCopy id="copy1037.0" />
              </strong>
              <span data-gui-copy="copy1038">
                <GuiCopy id="copy1038.0" />
              </span>
            </article>
          </div>
          <div className="freelance-stat-grid">
            <article className="performance-bars">
              <span data-gui-copy="copy1039">
                <GuiCopy id="copy1039.0" />
              </span>
              <h3 data-gui-copy="copy1040">
                <GuiCopy id="copy1040.0" />
              </h3>
              {[
                ["Qualité technique", 96],
                ["Respect des délais", 93],
                ["Communication", 88],
                ["Dossier final", 91],
              ].map(([label, value]) => (
                <div className="performance-row" key={String(label)}>
                  <div>
                    <b>{label}</b>
                    <em>{value}%</em>
                  </div>
                  <span>
                    <i style={{ width: `${value}%` }}></i>
                  </span>
                </div>
              ))}
            </article>
            <article className="credit-history">
              <span data-gui-copy="copy1041">
                <GuiCopy id="copy1041.0" />
              </span>
              <h3 data-gui-copy="copy1042">
                <GuiCopy id="copy1042.0" />
              </h3>
              {[
                ["Masse oscillante squelettée", "+8"],
                ["Petite seconde", "+6"],
                ["Nomenclature calibre", "+4"],
                ["Tourbillon — correction", "-2"],
              ].map(([label, value]) => (
                <div key={label}>
                  <b>{label}</b>
                  <strong
                    className={String(value).startsWith("-") ? "negative" : ""}
                  >
                    {value}{" "}
                    <i
                      data-gui-copy="copy1043"
                      className="credit-coin"
                      aria-hidden="true"
                    >
                      <GuiCopy id="copy1043.0" />
                    </i>
                  </strong>
                </div>
              ))}
            </article>
          </div>
        </section>
      ) : displayActive === "Accueil" ||
        messagingBoard ||
        calendarBoard ||
        sharedDocumentsBoard ||
        mandataireRequestBoard ||
        mandataireQuoteBoard ||
        mandataireApplicationsBoard ? null : (
        <div
          className={`simple-tiles ${projectBoard ? "project-tiles" : ""} ${missionBoard ? "mission-board-tiles" : ""}`}
        >
          {shown.map((item) => {
            const dynamicProject = projectsForTrade.find(
              (project) => project.title === item.title,
            );
            const itemClass = dynamicProject
              ? {
                  level: `Classe ${dynamicProject.projectClass}`,
                  credits: dynamicProject.credits,
                  price: `CHF ${dynamicProject.price.toLocaleString("fr-CH")}`,
                }
              : getProjectClassification(item.title);
            const mission =
              missionDetails[item.title] ||
              (dynamicProject
                ? {
                    rank: dynamicProject.projectClass as
                      | "D"
                      | "C"
                      | "B"
                      | "A"
                      | "S",
                    price: `CHF ${dynamicProject.price.toLocaleString("fr-CH")}`,
                    credits: dynamicProject.credits,
                    duration: "À définir",
                    description:
                      "Mission créée après acceptation du devis par le mandataire.",
                  }
                : undefined);
            const locked =
              missionBoard &&
              mission &&
              (rankOrder[mission.rank] > rankOrder[freelanceRank] ||
                mission.credits > freelanceCredits);
            return (
              <button
                className={locked ? "mission-locked" : ""}
                key={item.title}
                onClick={() =>
                  projectBoard
                    ? openProject(item)
                    : missionBoard && setSelectedMission(item)
                }
              >
                {missionBoard && mission && (
                  <>
                    <span className="mission-card-class">{mission.rank}</span>
                    {locked && (
                      <span data-gui-copy="copy1044" className="mission-lock">
                        <GuiCopy id="copy1044.0" />
                      </span>
                    )}
                  </>
                )}
                {projectBoard && (
                  <span className="project-tile-class">
                    {itemClass.level.replace("Classe ", "")}
                  </span>
                )}
                <b>{item.title}</b>
                {item.meta && <small>{item.meta}</small>}
                {missionBoard && mission && (
                  <span className="mission-card-data">
                    <i>
                      <small data-gui-copy="copy1045">
                        <GuiCopy id="copy1045.0" />
                      </small>
                      <strong>{mission.price}</strong>
                    </i>
                    <i>
                      <small data-gui-copy="copy1046">
                        <GuiCopy id="copy1046.0" />
                      </small>
                      <strong>
                        {mission.credits}
                        <span
                          data-gui-copy="copy1047"
                          className="credit-coin"
                          aria-hidden="true"
                        >
                          <GuiCopy id="copy1047.0" />
                        </span>
                      </strong>
                    </i>
                    <i>
                      <small data-gui-copy="copy1048">
                        <GuiCopy id="copy1048.0" />
                      </small>
                      <strong>{mission.duration}</strong>
                    </i>
                  </span>
                )}
                {projectBoard && (
                  <span className="project-tile-rank">
                    <strong className="project-tile-price">
                      {itemClass.price}
                    </strong>
                    <i>
                      <span>{itemClass.credits}</span>
                      <span
                        data-gui-copy="copy1049"
                        className="credit-coin"
                        aria-hidden="true"
                      >
                        <GuiCopy id="copy1049.0" />
                      </span>
                    </i>
                  </span>
                )}
                <em>
                  {locked
                    ? rankOrder[mission.rank] > rankOrder[freelanceRank]
                      ? `Classe ${mission.rank} requise`
                      : `${mission.credits} crédits requis`
                    : missionBoard
                      ? "Mission accessible"
                      : item.tag}
                </em>
              </button>
            );
          })}
        </div>
      )}
      {selectedMission &&
        selectedMissionDetails &&
        (() => {
          const locked =
            rankOrder[selectedMissionDetails.rank] > rankOrder[freelanceRank] ||
            selectedMissionDetails.credits > freelanceCredits;
          const preview = getMissionPreviewDetails(selectedMissionDetails.rank);
          const reward = getMissionReward(selectedMissionDetails.rank);
          const applicationProject = availableMissions.find(
            (project) => project.title === selectedMission.title,
          );
          const missionApplications = applicationProject
            ? shared.applications.filter(
                (application) =>
                  application.projectId === applicationProject.id &&
                  application.tradeId === shared.currentUser.tradeId,
              )
            : [];
          const alreadyApplied = missionApplications.some(
            (application) => application.freelancerId === shared.currentUser.id,
          );
          const applicationsFull = missionApplications.length >= 3;
          return (
            <div
              className="project-overlay"
              onMouseDown={() => setSelectedMission(null)}
            >
              <section
                className="mission-detail-popup mission-confidential-popup"
                onMouseDown={(e) => e.stopPropagation()}
              >
                <button
                  data-gui-copy="copy1050"
                  className="project-close"
                  onClick={() => setSelectedMission(null)}
                  aria-label="Fermer la mission"
                >
                  <GuiCopy id="copy1050.0" />
                </button>
                <div className="mission-detail-header">
                  <div className="mission-detail-rank">
                    {selectedMissionDetails.rank}
                  </div>
                  <div>
                    <span className="mission-detail-label">
                      APERÇU CONFIDENTIEL ·{" "}
                      {shared.currentUser.tradeName.toUpperCase()}
                    </span>
                    <h2>{selectedMission.title}</h2>
                    <p data-gui-copy="copy1051">
                      <GuiCopy id="copy1051.0" />
                    </p>
                  </div>
                </div>
                <div className="mission-detail-data">
                  <article>
                    <small data-gui-copy="copy1052">
                      <GuiCopy id="copy1052.0" />
                    </small>
                    <strong>{selectedMissionDetails.price}</strong>
                  </article>
                  <article>
                    <small data-gui-copy="copy1053">
                      <GuiCopy id="copy1053.0" />
                    </small>
                    <strong>
                      {selectedMissionDetails.credits}
                      <i
                        data-gui-copy="copy1054"
                        className="credit-coin"
                        aria-hidden="true"
                      >
                        <GuiCopy id="copy1054.0" />
                      </i>
                    </strong>
                  </article>
                  <article>
                    <small data-gui-copy="copy1055">
                      <GuiCopy id="copy1055.0" />
                    </small>
                    <strong>{selectedMissionDetails.duration}</strong>
                  </article>
                </div>
                <div className="mission-preview-grid">
                  <article className="mission-preview-summary">
                    <span data-gui-copy="copy1056">
                      <GuiCopy id="copy1056.0" />
                    </span>
                    <h3 data-gui-copy="copy1057">
                      <GuiCopy id="copy1057.0" />
                    </h3>
                    <p>{selectedMissionDetails.description}</p>
                  </article>
                  <article>
                    <span data-gui-copy="copy1058">
                      <GuiCopy id="copy1058.0" />
                    </span>
                    <h3 data-gui-copy="copy1059">
                      <GuiCopy id="copy1059.0" />
                    </h3>
                    <p>{preview.scope}</p>
                  </article>
                  <article>
                    <span data-gui-copy="copy1060">
                      <GuiCopy id="copy1060.0" />
                    </span>
                    <h3 data-gui-copy="copy1061">
                      <GuiCopy id="copy1061.0" />
                    </h3>
                    <p>{preview.deliverables}</p>
                  </article>
                  <article>
                    <span data-gui-copy="copy1062">
                      <GuiCopy id="copy1062.0" />
                    </span>
                    <h3 data-gui-copy="copy1063">
                      <GuiCopy id="copy1063.0" />
                    </h3>
                    <p>{preview.skills}</p>
                  </article>
                  <article>
                    <span data-gui-copy="copy1064">
                      <GuiCopy id="copy1064.0" />
                    </span>
                    <h3 data-gui-copy="copy1065">
                      <GuiCopy id="copy1065.0" />
                    </h3>
                    <p>{preview.software}</p>
                  </article>
                </div>
                <div className="mission-confidential-note">
                  <i data-gui-copy="copy1066">
                    <GuiCopy id="copy1066.0" />
                  </i>
                  <div>
                    <b data-gui-copy="copy1067">
                      <GuiCopy id="copy1067.0" />
                    </b>
                    <span data-gui-copy="copy1068">
                      <GuiCopy id="copy1068.0" />
                    </span>
                  </div>
                </div>
                <section className="mission-reward-box">
                  <div className="mission-reward-title">
                    <div>
                      <span data-gui-copy="copy1069">
                        <GuiCopy id="copy1069.0" />
                      </span>
                      <h3 data-gui-copy="copy1070">
                        <GuiCopy id="copy1070.0" />
                      </h3>
                      <p data-gui-copy="copy1071">
                        <GuiCopy id="copy1071.0" />
                      </p>
                    </div>
                    <strong>
                      jusqu’à +{reward.max}
                      <small data-gui-copy="copy1072">
                        <GuiCopy id="copy1072.0" />
                      </small>
                    </strong>
                  </div>
                  <div className="evaluation-scale">
                    {[
                      ["5 ★", reward.max],
                      ["4 ★", Math.max(2, reward.max - 3)],
                      ["3 ★", 1],
                      ["2 ★", -2],
                      ["1 ★", reward.loss],
                    ].map(([note, credits]) => (
                      <span key={String(note)}>
                        <b>{note}</b>
                        <i className={Number(credits) >= 0 ? "gain" : "loss"}>
                          {Number(credits) > 0 ? "+" : ""}
                          {credits} crédits
                        </i>
                      </span>
                    ))}
                  </div>
                  <small
                    data-gui-copy="copy1073"
                    className="mission-reward-criteria"
                  >
                    <GuiCopy id="copy1073.0" />
                  </small>
                </section>
                {locked ? (
                  <div className="mission-access-denied">
                    <i data-gui-copy="copy1074">
                      <GuiCopy id="copy1074.0" />
                    </i>
                    <div>
                      <b data-gui-copy="copy1075">
                        <GuiCopy id="copy1075.0" />
                      </b>
                      <span>
                        {rankOrder[selectedMissionDetails.rank] >
                        rankOrder[freelanceRank]
                          ? `Cette mission demande la classe ${selectedMissionDetails.rank}. Votre classe actuelle est ${freelanceRank}.`
                          : `Cette mission demande ${selectedMissionDetails.credits} crédits. Vous en possédez actuellement ${freelanceCredits}.`}
                      </span>
                    </div>
                  </div>
                ) : (
                  <>
                    {applicationProject ? (
                      <button
                        data-gui-copy="copy1076"
                        className="mission-accept"
                        disabled={alreadyApplied || applicationsFull}
                        onClick={() =>
                          shared.onApplyToMission(
                            applicationProject.id,
                            shared.currentUser.id,
                          )
                        }
                      >
                        {alreadyApplied ? (
                          <GuiCopy id="copy1076.0" />
                        ) : applicationsFull ? (
                          <GuiCopy id="copy1076.1" />
                        ) : (
                          <GuiCopy id="copy1076.2" />
                        )}
                      </button>
                    ) : (
                      <button
                        data-gui-copy="copy1077"
                        className="mission-accept"
                        disabled
                      >
                        <GuiCopy id="copy1077.0" />
                      </button>
                    )}
                  </>
                )}
              </section>
            </div>
          );
        })()}
      {selectedProject && (
        <div
          className="project-overlay"
          onMouseDown={() => setSelectedProject(null)}
        >
          <section
            className="project-popup"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="project-popup-head">
              <div>
                <span>
                  PROJET · {shared.currentUser.tradeName.toUpperCase()}
                </span>
                <h2>{selectedProject.title}</h2>
                <p>{selectedProject.meta}</p>
                <div className="project-rank-card">
                  <div className="project-class">
                    <small data-gui-copy="copy1078">
                      <GuiCopy id="copy1078.0" />
                    </small>
                    <strong>
                      {classification.level.replace("Classe ", "")}
                    </strong>
                  </div>
                  <div className="project-credits">
                    <small data-gui-copy="copy1079">
                      <GuiCopy id="copy1079.0" />
                    </small>
                    <span>
                      <strong>{classification.credits}</strong>
                      <i
                        data-gui-copy="copy1080"
                        className="credit-coin"
                        aria-hidden="true"
                      >
                        <GuiCopy id="copy1080.0" />
                      </i>
                    </span>
                  </div>
                </div>
              </div>
              <button
                data-gui-copy="copy1081"
                className="project-close"
                onClick={() => setSelectedProject(null)}
                aria-label="Fermer la fiche projet"
              >
                <GuiCopy id="copy1081.0" />
              </button>
            </div>
            <nav className="project-tabs" aria-label="Informations du projet">
              {projectTabs.map((tab) => (
                <button
                  key={tab}
                  className={projectTab === tab ? "active" : ""}
                  onClick={() => setProjectTab(tab)}
                >
                  {tab}
                </button>
              ))}
            </nav>
            <div className="project-popup-body">
              <div className="project-tab-title">
                <span>{projectTab}</span>
                <em>{selectedProject.tag}</em>
              </div>
              {projectTab === "Vue d’ensemble" || closedProject ? (
                <div className="project-info-grid">
                  {projectTabItems[projectTab].map((item) => (
                    <article key={item.title}>
                      <b>{item.title}</b>
                      <p>{item.meta}</p>
                      <em>{item.tag}</em>
                    </article>
                  ))}
                </div>
              ) : (
                <section className="project-document-space">
                  <div className="project-document-intro">
                    <div>
                      <small data-gui-copy="copy1082">
                        <GuiCopy id="copy1082.0" />
                      </small>
                      <h3>{projectTab}</h3>
                      <p>{documentTabDescriptions[projectTab]}</p>
                    </div>
                    {documentTabOwners[projectTab] === role && (
                      <label
                        className="project-upload-plus"
                        title={`Uploader dans ${projectTab}`}
                      >
                        <span data-gui-copy="copy1083">
                          <GuiCopy id="copy1083.0" />
                        </span>
                        <b data-gui-copy="copy1084">
                          <GuiCopy id="copy1084.0" />
                        </b>
                        <input
                          type="file"
                          multiple
                          accept=".doc,.docx,.xls,.xlsx,.pdf,.one,.onepkg,.step,.stp,.ipt,.iam,.dwg,.dxf,.zip"
                          onChange={(event) => {
                            addProjectDocuments(projectTab, event.target.files);
                            event.currentTarget.value = "";
                          }}
                        />
                      </label>
                    )}
                  </div>
                  {projectUploadStatus && (
                    <div className="project-upload-status" role="status">
                      {projectUploadStatus}
                    </div>
                  )}
                  {projectDocuments[projectDocumentKey]?.length ? (
                    <div className="project-document-list">
                      {projectDocuments[projectDocumentKey].map(
                        (file, index) => (
                          <article key={`${file.name}-${index}`}>
                            <i data-gui-copy="copy1085">
                              <GuiCopy id="copy1085.0" />
                            </i>
                            <div>
                              <b>{file.name}</b>
                              <small>
                                {file.format} ·{" "}
                                {projectTab === "Suivi"
                                  ? "PV de séance"
                                  : "Document du projet"}{" "}
                                · Déposé par {file.uploadedBy.toLowerCase()}
                              </small>
                            </div>
                            <a
                              data-gui-copy="copy1086"
                              href={file.url}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <GuiCopy id="copy1086.0" />
                            </a>
                          </article>
                        ),
                      )}
                    </div>
                  ) : (
                    <div className="project-document-empty">
                      <i data-gui-copy="copy1087">
                        <GuiCopy id="copy1087.0" />
                      </i>
                      <b data-gui-copy="copy1088">
                        <GuiCopy id="copy1088.0" />
                      </b>
                      <p>
                        {documentTabOwners[projectTab] === role
                          ? "Utilisez le bouton + pour ajouter le premier document."
                          : `Les documents seront ajoutés par le ${documentTabOwners[projectTab].toLowerCase()}.`}
                      </p>
                    </div>
                  )}
                </section>
              )}
              {projectTab === "Vue d’ensemble" && (
                <section
                  className="project-timeline"
                  aria-label="Chronologie du projet"
                >
                  <div className="timeline-heading">
                    <div>
                      <span data-gui-copy="copy1089">
                        <GuiCopy id="copy1089.0" />
                      </span>
                      <h3 data-gui-copy="copy1090">
                        <GuiCopy id="copy1090.0" />
                      </h3>
                    </div>
                    <strong>
                      {closedProject
                        ? "Projet clôturé · calendrier terminé"
                        : `${Math.round(timelineProgress)}% du temps écoulé`}
                    </strong>
                  </div>
                  <div className="timeline-scale">
                    <div className="timeline-arrow">
                      <i style={{ width: `${timelineProgress}%` }}></i>
                    </div>
                    <div
                      className={`timeline-today ${closedProject ? "closed" : ""}`}
                      style={{ left: `${timelineProgress}%` }}
                    >
                      <b data-gui-copy="copy1091">
                        {closedProject ? (
                          <GuiCopy id="copy1091.0" />
                        ) : (
                          <GuiCopy id="copy1091.1" />
                        )}
                      </b>
                      <span>
                        {formatDate(closedProject ? timelineEnd : today)}
                      </span>
                    </div>
                    {milestones.map((milestone, index) => (
                      <div
                        className={`timeline-milestone ${timelineProgress >= milestone.position ? "passed" : ""}`}
                        style={{ left: `${milestone.position}%` }}
                        key={milestone.title}
                      >
                        <i>{index + 1}</i>
                        <b>{milestone.title}</b>
                        <span>{formatDate(milestone.date)}</span>
                      </div>
                    ))}
                    <div className="timeline-bound start">
                      <b data-gui-copy="copy1092">
                        <GuiCopy id="copy1092.0" />
                      </b>
                      <span>{formatDate(timelineStart)}</span>
                    </div>
                    <div className="timeline-bound end">
                      <b data-gui-copy="copy1093">
                        <GuiCopy id="copy1093.0" />
                      </b>
                      <span>{formatDate(timelineEnd)}</span>
                    </div>
                  </div>
                </section>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

const roleLabels: Record<string, PlatformRole> = {
  freelance: "Freelance",
  mandataire: "Mandataire",
  specialiste_metier: "Admin métier",
  admin_metier: "Admin métier",
  admin_eureka: "Admin Eurêka",
  pending: "En attente",
};

export default function Home() {
  const [landing, setLanding] = useState(true);

  useEffect(() => {
    const sections = [
      ...Object.values(navByRole)
        .flat()
        .map(([name]) => name),
      "Mon bloc note",
    ];
    if (
      isApplicationEntry(window.location.search, window.location.hash, sections)
    ) {
      setLanding(false);
    } else {
      window.history.replaceState(
        { eurekaLanding: true },
        "",
        window.location.href,
      );
    }
    const onPopState = (event: PopStateEvent) => {
      if (event.state?.eurekaLanding) setLanding(true);
      else if (event.state?.eurekaApp || event.state?.eurekaLaunch)
        setLanding(false);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const openApplication = () => {
    window.history.replaceState(
      { eurekaLanding: true },
      "",
      window.location.href,
    );
    window.history.pushState({ eurekaLaunch: true }, "", window.location.href);
    setLanding(false);
  };

  return (
    <GuiCopyProvider>
      {landing ? <LandingPage onLogin={openApplication} /> : <Application />}
      <GuiEditor enabled={!landing} />
    </GuiCopyProvider>
  );
}

function Application() {
  const [currentUser, setCurrentUser] = useState<PlatformUser | null>(null);
  const [accessStatus, setAccessStatus] = useState<
    "loading" | "anonymous" | "no-access" | "ready" | "error"
  >("loading");
  const [localDevelopment, setLocalDevelopment] = useState(false);
  const [localEditorMode, setLocalEditorMode] = useState(false);
  const [previewRole, setPreviewRole] = useState<
    "Admin Eurêka" | "Admin métier" | "Mandataire" | "Freelance" | null
  >(null);
  const [identity, setIdentity] = useState<
    { name: string; email: string } | undefined
  >();
  const [actionMessage, setActionMessage] = useState("");
  const [actionSuccess, setActionSuccess] = useState(false);
  const [notifications, setNotifications] = useState<
    {
      id: string;
      title: string;
      message: string;
      target_path?: string;
      read_at?: string;
    }[]
  >([]);
  const [notificationError, setNotificationError] = useState("");
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [tradeSettings, setTradeSettings] = useState<TradeSetting[]>([]);
  const [milestones, setMilestones] = useState<ProjectMilestone[]>([]);
  const [active, setActiveState] = useState("Accueil");
  useEffect(() => {
    if (active !== "Mon bloc note") return;
    setActiveState("Ma boîte à outils");
    window.history.replaceState(
      { eurekaApp: true, section: "Ma boîte à outils" },
      "",
      `${window.location.pathname}${window.location.search}#${encodeURIComponent("Ma boîte à outils")}`,
    );
  }, [active]);
  const [adminQuickAccesses, setAdminQuickAccesses] = useState([
    "Projets",
    "Demandes de devis",
    "Freelances",
  ]);
  const [freelanceQuickAccesses, setFreelanceQuickAccesses] = useState([
    "Projets",
    "Tableau de missions",
  ]);
  const [mandataireQuickAccesses, setMandataireQuickAccesses] = useState([
    "Projets",
    "Demandes de devis",
    "Devis",
  ]);
  const [globalProjects, setGlobalProjects] = useState<GlobalProject[]>([]);
  const [globalTypography, setGlobalTypography] = useState<GlobalTypography>(
    defaultGlobalTypography,
  );
  const [globalNotes, setGlobalNotes] = useState<GlobalProjectNote[]>([]);
  const [localDemoGlobalNotes, setLocalDemoGlobalNotes] = useState<
    GlobalProjectNote[]
  >([]);
  const [localDemoGlobalProjects, setLocalDemoGlobalProjects] = useState<
    GlobalProject[]
  >([
    {
      id: localDemoGlobalProjectId,
      title: "Lancement de la nouvelle plateforme Eurêka",
      isExample: true,
      summary:
        "Projet transversal pour préparer le lancement de la plateforme : coordination des espaces, validation des parcours et retours des équipes.",
      status: "pending",
      createdBy: localDemoGlobalAdminId,
      creatorName: "Admin Eurêka",
      createdAt: "2026-11-10T09:00:00.000Z",
      myStatus: "accepted",
      participants: [
        {
          userId: localDemoGlobalAdminId,
          name: "Admin Eurêka",
          role: "Admin Eurêka",
          status: "accepted",
        },
        {
          userId: localDemoAdminId,
          name: "Alex Martin",
          role: "Admin métier",
          status: "accepted",
        },
        {
          userId: localDemoMandataireId,
          name: "Sophie Laurent",
          role: "Mandataire",
          status: "pending",
        },
        {
          userId: localDemoFreelancerId,
          name: "Camille Dubois",
          role: "Freelance",
          status: "pending",
        },
      ],
      permissions: [
        {
          userId: localDemoAdminId,
          canImport: true,
          canExport: false,
          canMove: true,
          canDelete: false,
          canModify: true,
        },
        {
          userId: localDemoMandataireId,
          canImport: true,
          canExport: true,
          canMove: false,
          canDelete: false,
          canModify: false,
        },
        {
          userId: localDemoFreelancerId,
          canImport: false,
          canExport: false,
          canMove: false,
          canDelete: false,
          canModify: false,
        },
      ],
      milestones: [
        {
          id: "SIM-GMILESTONE-CADRAGE",
          title: "Validation du cadrage",
          dueAt: localDemoRelativeDate(-2).slice(0, 10),
        },
        {
          id: "SIM-GMILESTONE-REVUE",
          title: "Revue intermédiaire",
          dueAt: localDemoRelativeDate(7).slice(0, 10),
        },
        {
          id: "SIM-GMILESTONE-LIVRAISON",
          title: "Validation du prototype",
          dueAt: localDemoRelativeDate(21).slice(0, 10),
        },
      ],
      taskSubjects: [
        { id: "SIM-GSUBJECT-CONCEPTION", name: "Conception" },
        { id: "SIM-GSUBJECT-PROTOTYPE", name: "Prototype" },
      ],
      folders: [],
      documents: [],
      notes: [],
      tasks: [
        {
          id: "SIM-GTASK-CONCEPTION",
          title: "Valider les premières pistes",
          subject: "Conception",
          description: "Exemple de tâche pour tester la vue du sujet.",
          assigneeUserId: localDemoAdminId,
          assigneeName: "Alex Martin",
          status: "in_progress",
          priority: "normal",
          documents: [],
          activity: [],
        },
        {
          id: "SIM-GTASK-PROTOTYPE",
          title: "Préparer le prototype",
          subject: "Prototype",
          description: "Exemple de tâche en attente.",
          assigneeUserId: localDemoFreelancerId,
          assigneeName: "Camille Dubois",
          status: "todo",
          priority: "high",
          documents: [],
          activity: [],
        },
      ],
      sessions: [
        {
          id: "SIM-GSESSION-PAST",
          title: "Réunion de lancement",
          objective: "Exemple de séance passée.",
          scheduledAt: localDemoRelativeDate(-7),
          status: "held",
          sessionType: "session",
          participantIds: [localDemoGlobalAdminId, localDemoAdminId],
        },
        {
          id: "SIM-GSESSION-MILESTONE",
          title: "Validation du cadrage",
          objective: "Exemple de jalon passé.",
          scheduledAt: localDemoRelativeDate(-2),
          status: "held",
          sessionType: "milestone",
          participantIds: [localDemoGlobalAdminId, localDemoMandataireId],
        },
        {
          id: "SIM-GSESSION-NEXT",
          title: "Revue de conception",
          objective: "Exemple de prochaine séance.",
          scheduledAt: localDemoRelativeDate(2),
          status: "planned",
          sessionType: "session",
          participantIds: [
            localDemoGlobalAdminId,
            localDemoAdminId,
            localDemoMandataireId,
          ],
        },
        {
          id: "SIM-GSESSION-FUTURE",
          title: "Revue du prototype",
          objective: "Exemple de séance à venir.",
          scheduledAt: localDemoRelativeDate(14),
          status: "planned",
          sessionType: "session",
          participantIds: [localDemoGlobalAdminId, localDemoFreelancerId],
        },
      ],
      timeEntries: [
        {
          id: "SIM-GTIME-1",
          subject: "Conception",
          personId: localDemoAdminId,
          personName: "Alex Martin",
          minutes: 180,
          startedAt: localDemoRelativeDate(-27, 9),
          endedAt: localDemoRelativeDate(-27, 12),
        },
        {
          id: "SIM-GTIME-2",
          subject: "Prototype",
          personId: localDemoFreelancerId,
          personName: "Camille Dubois",
          minutes: 180,
          startedAt: localDemoRelativeDate(-23, 10),
          endedAt: localDemoRelativeDate(-23, 13),
        },
        {
          id: "SIM-GTIME-3",
          subject: "Conception",
          personId: localDemoMandataireId,
          personName: "Sophie Laurent",
          minutes: 120,
          startedAt: localDemoRelativeDate(-19, 13),
          endedAt: localDemoRelativeDate(-19, 15),
        },
        {
          id: "SIM-GTIME-4",
          subject: "Prototype",
          personId: localDemoFreelancerId,
          personName: "Camille Dubois",
          minutes: 180,
          startedAt: localDemoRelativeDate(-14, 10),
          endedAt: localDemoRelativeDate(-14, 13),
        },
        {
          id: "SIM-GTIME-5",
          subject: "Conception",
          personId: localDemoAdminId,
          personName: "Alex Martin",
          minutes: 120,
          startedAt: localDemoRelativeDate(-6, 9),
          endedAt: localDemoRelativeDate(-6, 11),
        },
        {
          id: "SIM-GTIME-6",
          subject: "Conception",
          personId: localDemoMandataireId,
          personName: "Sophie Laurent",
          minutes: 120,
          startedAt: localDemoRelativeDate(-4, 13),
          endedAt: localDemoRelativeDate(-4, 15),
        },
        {
          id: "SIM-GTIME-7",
          subject: "Prototype",
          personId: localDemoFreelancerId,
          personName: "Camille Dubois",
          minutes: 240,
          startedAt: localDemoRelativeDate(-1, 10),
          endedAt: localDemoRelativeDate(-1, 14),
        },
      ],
    },
  ]);
  const [localEditorSessionOverrides, setLocalEditorSessionOverrides] =
    useState<Record<string, GlobalProjectSession[]>>({});
  const [requestedGlobalProjectId, setRequestedGlobalProjectId] = useState<
    string | null
  >(null);
  const [metier, setMetier] = useState("R&D Horlogerie");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountPanel, setAccountPanel] = useState<
    "profil" | "parametres" | "securite" | null
  >(null);
  const [query, setQuery] = useState("");
  const [name, setName] = useState("R&D Horlogerie");
  const [accent, setAccent] = useState("#d69b3a");
  const [saved, setSaved] = useState(false);
  const [trades, setTrades] = useState<PlatformTrade[]>([]);
  const [users, setUsers] = useState<PlatformUser[]>([]);
  const [localDemoMemberAccess, setLocalDemoMemberAccess] = useState<
    Record<
      string,
      { status: "active" | "suspended" | "archived"; suspendedUntil?: string }
    >
  >({});
  const [membershipRequests, setMembershipRequests] = useState<
    MembershipRequest[]
  >([]);
  const [adminInvitations, setAdminInvitations] = useState<AdminInvitation[]>(
    [],
  );
  const [pendingInfo, setPendingInfo] = useState<
    { kind: "admin" | "membership"; label: string } | undefined
  >();
  const [applications, setApplications] = useState<MissionApplication[]>([]);
  const [quotes, setQuotes] = useState<QuoteRequest[]>([]);
  const [acceptedProjects, setAcceptedProjects] = useState<AcceptedProject[]>(
    [],
  );
  const [localDemoProject, setLocalDemoProject] = useState<AcceptedProject>({
    id: localDemoProjectId,
    title: "Prototype de calibre automatique",
    projectClass: "A",
    credits: 75,
    price: 42800,
    status: "En cours",
    tradeId: localDemoTradeId,
    mandataireId: localDemoMandataireId,
    freelancerId: localDemoFreelancerId,
  });
  const [localDemoMilestones, setLocalDemoMilestones] = useState<
    ProjectMilestone[]
  >([
    {
      id: "SIM-JALON-001",
      projectId: localDemoProjectId,
      title: "Cahier des charges validé",
      dueAt: "12 nov. 2026",
      status: "completed",
    },
    {
      id: "SIM-JALON-002",
      projectId: localDemoProjectId,
      title: "Première proposition technique",
      dueAt: "19 nov. 2026",
      status: "in_progress",
    },
    {
      id: "SIM-JALON-003",
      projectId: localDemoProjectId,
      title: "Validation du prototype",
      dueAt: "30 nov. 2026",
      status: "planned",
    },
  ]);
  const [localDemoApplications, setLocalDemoApplications] = useState<
    MissionApplication[]
  >([]);
  const [localDemoInvoices, setLocalDemoInvoices] = useState<Invoice[]>([
    {
      id: "SIM-FACTURE-001",
      reference: "SIM-F-001",
      projectTitle: "Prototype de calibre automatique",
      amount: 12840,
      status: "pending",
      issueDate: "2026-11-01",
      dueDate: "2026-11-30",
    },
  ]);
  const [localDemoFreelancer, setLocalDemoFreelancer] =
    useState<FreelancerState>({
      name: "Camille Dubois",
      projectClass: "A",
      credits: 120,
      note: 4.8,
    });
  const [freelancer, setFreelancer] = useState<FreelancerState>({
    name: "",
    projectClass: "D",
    credits: 0,
    note: 0,
  });
  const [freelanceFolders, setFreelanceFolders] = useState<SharedFolder[]>([]);
  const [mandataireFolders, setMandataireFolders] = useState<SharedFolder[]>(
    [],
  );
  const [localDemoFreelanceFolders, setLocalDemoFreelanceFolders] = useState<
    SharedFolder[]
  >([
    {
      id: "SIM-DOSSIER-FREELANCE",
      name: "Documents du projet",
      documents: [
        {
          id: "SIM-DOC-FREELANCE",
          name: "Cahier des charges",
          description: "Document de démonstration",
          fileName: "cahier-des-charges.pdf",
          url: "",
        },
      ],
    },
  ]);
  const [localDemoMandataireFolders, setLocalDemoMandataireFolders] = useState<
    SharedFolder[]
  >([
    {
      id: "SIM-DOSSIER-MANDATAIRE",
      name: "Documents du projet",
      documents: [
        {
          id: "SIM-DOC-MANDATAIRE",
          name: "Compte rendu de lancement",
          description: "Document de démonstration",
          fileName: "compte-rendu.pdf",
          url: "",
        },
      ],
    },
  ]);
  useEffect(() => {
    const isLocalHost = ["localhost", "127.0.0.1", "::1"].includes(
      window.location.hostname,
    );
    setLocalDevelopment(isLocalHost);
    if (!isLocalHost) return;
    try {
      const savedTypography = localStorage.getItem(
        "eureka-local-global-typography",
      );
      if (savedTypography)
        setGlobalTypography({
          ...defaultGlobalTypography,
          ...JSON.parse(savedTypography),
        });
    } catch (error) {
      console.error("local_typography_load_error", error);
    }
    const storedRole = localStorage.getItem("eureka-local-preview-role");
    if (
      storedRole === "Admin Eurêka" ||
      storedRole === "Admin métier" ||
      storedRole === "Mandataire" ||
      storedRole === "Freelance"
    ) {
      setPreviewRole(storedRole);
    }
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty(
      "--eureka-font-title",
      `${globalTypography.title}px`,
    );
    root.style.setProperty(
      "--eureka-font-subtitle",
      `${globalTypography.subtitle}px`,
    );
    root.style.setProperty("--eureka-font-body", `${globalTypography.body}px`);
    root.style.setProperty(
      "--eureka-font-secondary",
      `${globalTypography.secondary}px`,
    );
    root.style.setProperty(
      "--eureka-font-button",
      `${globalTypography.button}px`,
    );
    root.style.setProperty("--eureka-font-tab", `${globalTypography.tab}px`);
    root.style.setProperty(
      "--eureka-font-input",
      `${globalTypography.input}px`,
    );
    root.style.setProperty(
      "--eureka-font-table",
      `${globalTypography.table}px`,
    );
    root.style.setProperty("--eureka-font-card", `${globalTypography.card}px`);
  }, [globalTypography]);
  useEffect(() => {
    if (!localDevelopment) return;
    setLocalDemoGlobalProjects((projects) =>
      projects.map((project) => {
        try {
          const stored = localStorage.getItem(
            `eureka-example-specification-${project.id}`,
          );
          return stored
            ? { ...project, specification: JSON.parse(stored) }
            : project;
        } catch (error) {
          console.error("local_specification_load_error", error);
          return project;
        }
      }),
    );
  }, [localDevelopment]);
  const canUseLocalEditor =
    localDevelopment && localEditorMode && currentUser?.role === "Admin Eurêka";
  const role = canUseLocalEditor
    ? previewRole || currentUser.role
    : currentUser?.role || "Freelance";
  const localProjectSimulation =
    canUseLocalEditor &&
    ["Admin métier", "Mandataire", "Freelance"].includes(role);
  const localPreviewUserId = localProjectSimulation
    ? role === "Admin métier"
      ? localDemoAdminId
      : role === "Mandataire"
        ? localDemoMandataireId
        : localDemoFreelancerId
    : currentUser?.id;
  const simulatedGlobalUsers: PlatformUser[] = [
    {
      id: localDemoAdminId,
      name: "Alex Martin",
      role: "Admin métier",
      tradeId: localDemoTradeId,
      tradeName: "R&D Horlogerie — Simulation",
      status: "active",
    },
    {
      id: localDemoMandataireId,
      name: "Sophie Laurent",
      role: "Mandataire",
      tradeId: localDemoTradeId,
      tradeName: "R&D Horlogerie — Simulation",
      status: "active",
    },
    {
      id: localDemoFreelancerId,
      name: localDemoFreelancer.name,
      role: "Freelance",
      tradeId: localDemoTradeId,
      tradeName: "R&D Horlogerie — Simulation",
      status: "active",
      projectClass: localDemoFreelancer.projectClass,
      credits: localDemoFreelancer.credits,
      note: localDemoFreelancer.note,
    },
  ];
  const currentNav = navByRole[role];
  const setActive = useCallback(
    (section: string) => {
      if (active === section) return;
      setActiveState(section);
      const url = `${window.location.pathname}${window.location.search}#${encodeURIComponent(section)}`;
      window.history.pushState({ eurekaApp: true, section }, "", url);
    },
    [active],
  );
  useEffect(() => {
    const replaceHomeEntry = () => {
      setActiveState("Accueil");
      const url = `${window.location.pathname}${window.location.search}#Accueil`;
      window.history.replaceState(
        { eurekaApp: true, section: "Accueil" },
        "",
        url,
      );
      window.history.pushState(
        { eurekaApp: true, section: "Accueil", navigationGuard: true },
        "",
        url,
      );
    };
    const initialState = window.history.state as {
      eurekaApp?: boolean;
      eurekaLaunch?: boolean;
      section?: string;
    } | null;
    if (initialState?.eurekaLaunch) {
      setActiveState("Accueil");
      window.history.replaceState(
        { eurekaApp: true, section: "Accueil" },
        "",
        `${window.location.pathname}${window.location.search}#Accueil`,
      );
    } else if (!initialState?.eurekaApp) {
      replaceHomeEntry();
    } else if (initialState.section) {
      setActiveState(initialState.section);
    }
    const handlePopState = (event: PopStateEvent) => {
      const state = event.state as {
        eurekaApp?: boolean;
        eurekaLanding?: boolean;
        section?: string;
        navigationGuard?: boolean;
      } | null;
      if (state?.eurekaLanding) return;
      if (!state?.eurekaApp) {
        replaceHomeEntry();
        return;
      }
      const section = state.section || "Accueil";
      setActiveState(section);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);
  useEffect(() => {
    const raw = localStorage.getItem("eureka-metier-settings");
    if (raw) {
      const v = JSON.parse(raw);
      setName(v.name || "R&D Horlogerie");
      setMetier(v.name || "R&D Horlogerie");
      setAccent(v.accent || "#d69b3a");
    }
  }, []);
  const loadSession = useCallback(async (summary?: any) => {
    setActionMessage("");
    let sessionReady = false;
    try {
      let currentSummary = summary;
      if (!currentSummary) {
        const summaryResponse = await fetch("/api/v1/session/summary", {
          cache: "no-store",
        });
        if (summaryResponse.status === 401) {
          setCurrentUser(null);
          setPendingInfo(undefined);
          setAccessStatus("anonymous");
          return;
        }
        currentSummary = await summaryResponse.json();
        if (!summaryResponse.ok)
          throw new Error(currentSummary.error || "Session indisponible");
      }
      setIdentity({
        name: currentSummary.currentUser.name,
        email: currentSummary.currentUser.email,
      });
      const summaryMembership = currentSummary.memberships?.[0];
      const summaryTrade = currentSummary.trades?.find(
        (trade: any) => trade.id === summaryMembership?.trade_id,
      );
      const summaryUser: PlatformUser | undefined = currentSummary.currentUser
        .globalAdmin
        ? {
            id: currentSummary.currentUser.id,
            email: currentSummary.currentUser.email,
            eurekaEmail: currentSummary.currentUser.eurekaEmail,
            name: currentSummary.currentUser.name,
            role: "Admin Eurêka",
            tradeId: "all-trades",
            tradeName: "Tous les métiers",
          }
        : summaryMembership
          ? {
              id: currentSummary.currentUser.id,
              membershipId: summaryMembership.id,
              email: currentSummary.currentUser.email,
              eurekaEmail: currentSummary.currentUser.eurekaEmail,
              name: currentSummary.currentUser.name,
              role: roleLabels[summaryMembership.role] || "Freelance",
              tradeId: summaryMembership.trade_id,
              tradeName: summaryTrade?.name || "Métier",
              projectClass: summaryMembership.project_class || undefined,
              credits: summaryMembership.credits,
              note: summaryMembership.rating,
            }
          : undefined;
      if (!summaryUser) {
        const ownRequest = currentSummary.membershipRequests?.[0];
        const adminPending = currentSummary.pendingAdminInvitation;
        setPendingInfo(
          adminPending
            ? {
                kind: "admin",
                label:
                  adminPending.role === "admin_eureka"
                    ? "Admin global"
                    : "Admin métier · " + (adminPending.trade_name || ""),
              }
            : ownRequest
              ? {
                  kind: "membership",
                  label: `${roleLabels[ownRequest.requested_role]} · ${ownRequest.trade_name}`,
                }
              : undefined,
        );
        setCurrentUser(null);
        setAccessStatus("no-access");
        return;
      }
      setPendingInfo(undefined);
      setCurrentUser(summaryUser);
      setFreelancer({
        name: summaryUser.name,
        projectClass: summaryUser.projectClass || "D",
        credits: summaryUser.credits || 0,
        note: summaryUser.note || 0,
      });
      setAccessStatus("ready");
      sessionReady = true;
      void (async () => {
        try {
          const response = await fetch("/api/v1/session/details", {
            cache: "no-store",
          });
          if (response.status === 401) {
            setCurrentUser(null);
            setPendingInfo(undefined);
            setAccessStatus("anonymous");
            return;
          }
          const data = await response.json();
          if (!response.ok)
            throw new Error(data.error || "Session indisponible");
          setIdentity({
            name: data.currentUser.name,
            email: data.currentUser.email,
          });
          const mappedUsers: PlatformUser[] = (data.users || []).map(
            (user: any) => ({
              id: user.id,
              membershipId: user.membership_id || undefined,
              membershipStatus: user.membership_status || undefined,
              suspendedUntil: user.suspended_until || undefined,
              email: user.email,
              eurekaEmail: user.eureka_email || undefined,
              name: user.display_name,
              role: roleLabels[user.role] || "Freelance",
              tradeId: user.trade_id,
              tradeName: user.trade_name,
              status: user.status,
              hasPendingMembershipRequest:
                user.has_pending_membership_request === 1,
              projectClass: user.project_class || undefined,
              credits: user.credits ?? undefined,
              reservedCredits: user.reserved_credits ?? undefined,
              note: user.rating ?? undefined,
            }),
          );
          const mappedTrades: PlatformTrade[] = (data.trades || []).map(
            (trade: any) => ({
              id: trade.id,
              name: trade.name,
              adminName:
                mappedUsers.find(
                  (user) =>
                    user.tradeId === trade.id && user.role === "Admin métier",
                )?.name || "Admin Métier à inviter",
              adhesionDocument: {
                id: `adh-${trade.id}`,
                name: `Document d’adhésion — ${trade.name}`,
                description: "Document fourni par l’Admin Métier",
                fileName: "Document_adhesion.docx",
                url: "#",
              },
            }),
          );
          setUsers(mappedUsers);
          setTrades(mappedTrades);
          setNotifications(data.notifications || []);
          setInvoices(
            (data.invoices || []).map((invoice: any) => ({
              id: invoice.id,
              reference: invoice.reference,
              projectTitle: invoice.project_title,
              amount: Number(invoice.amount_cents) / 100,
              status: invoice.status,
              issueDate: invoice.issue_date,
              dueDate: invoice.due_date,
            })),
          );
          setTradeSettings(
            (data.tradeSettings || []).map((setting: any) => {
              let parsed = { value: setting.value_json };
              try {
                parsed = JSON.parse(setting.value_json);
              } catch {}
              return {
                id: setting.id,
                key: setting.setting_key,
                value: parsed.value || setting.value_json,
                status: setting.status,
              };
            }),
          );
          setMilestones(
            (data.milestones || []).map((milestone: any) => ({
              id: milestone.id,
              projectId: milestone.project_id,
              title: milestone.title,
              dueAt: milestone.due_at,
              status: milestone.status,
            })),
          );
          setGlobalProjects(
            (data.globalProjects || []).map((project: any) => ({
              id: project.id,
              projectNumber: project.project_number || undefined,
              title: project.title,
              summary: project.summary,
              status: project.status,
              createdBy: project.created_by,
              creatorName: project.creator_name,
              createdAt: project.created_at,
              myStatus: project.my_status,
              participants: (project.participants || []).map(
                (participant: any) => ({
                  userId: participant.user_id,
                  name: participant.display_name,
                  email: participant.email,
                  role: participant.role,
                  status: participant.status,
                  invitedAt: participant.invited_at,
                  acceptedAt: participant.accepted_at,
                }),
              ),
              permissions: (project.permissions || []).map(
                (permission: any) => ({
                  userId: permission.user_id,
                  canImport: Boolean(permission.can_import),
                  canExport: Boolean(permission.can_export),
                  canMove: Boolean(permission.can_move),
                  canDelete: Boolean(permission.can_delete),
                  canModify: Boolean(permission.can_modify),
                }),
              ),
              milestones: (project.milestones || []).map((milestone: any) => ({
                id: milestone.id,
                title: milestone.title,
                dueAt: milestone.due_at || undefined,
              })),
              taskSubjects: (project.task_subjects || []).map(
                (subject: any) => ({ id: subject.id, name: subject.name }),
              ),
              folders: (project.folders || []).map((folder: any) => ({
                id: folder.id,
                projectId: folder.project_id,
                parentId: folder.parent_id || undefined,
                name: folder.name,
                createdAt: folder.created_at || undefined,
              })),
              documents: (project.documents || []).map((document: any) => ({
                id: document.id,
                projectId: document.project_id,
                folderId: document.folder_id || undefined,
                sourceKind: document.source_kind,
                sourceId: document.source_id || undefined,
                originalName: document.original_name,
                mimeType: document.mime_type,
                sizeBytes: Number(document.size_bytes),
                uploadedBy: document.uploaded_by || undefined,
                createdAt: document.created_at,
                downloadUrl: document.download_url,
              })),
              sessions: (project.sessions || []).map((session: any) => ({
                ...session,
                id: session.id,
                title: session.title,
                objective: session.objective || "",
                scheduledAt: session.scheduled_at,
                status: session.status,
                sessionType: session.session_type,
                participantIds:
                  (typeof session.participant_ids === "string"
                    ? JSON.parse(session.participant_ids || "[]")
                    : session.participant_ids) || [],
              })),
              notes: (project.notes || []).map((note: any) => ({
                id: note.id,
                projectId: note.project_id || undefined,
                projectTitle: project.title,
                title: note.title,
                subject: note.subject,
                description: note.description,
                authorUserId: note.author_user_id,
                authorName: note.author_name,
                createdAt: note.created_at,
                status: note.status || "todo",
              })),
              tasks: (project.tasks || []).map((task: any) => ({
                id: task.id,
                title: task.title,
                subject: task.subject || "Général",
                description: task.description || "",
                dueAt: task.due_at || undefined,
                assigneeUserId: task.assignee_user_id || undefined,
                assigneeName: task.assignee_name || undefined,
                status: task.status,
                priority: task.priority || "normal",
                documents: (task.documents || []).map((document: any) => ({
                  id: document.id,
                  originalName: document.original_name,
                  mimeType: document.mime_type,
                  sizeBytes: Number(document.size_bytes),
                  uploadedBy: document.uploaded_by_name || undefined,
                  createdAt: document.created_at,
                  downloadUrl: document.download_url,
                })),
                activity: (task.activity || []).map((event: any) => ({
                  id: event.id,
                  eventType: event.event_type,
                  summary: event.summary,
                  actorName: event.actor_name,
                  actorUserId: event.actor_user_id || undefined,
                  createdAt: event.created_at,
                })),
              })),
            })),
          );
          setGlobalProjects((projects) =>
            projects.map((project) => {
              const source = (data.globalProjects || []).find(
                (candidate: any) => candidate.id === project.id,
              );
              let overviewPreference: string[] = [];
              try {
                overviewPreference = JSON.parse(
                  source?.overview_preferences || "[]",
                );
              } catch {}
              let participantIds: string[] = [];
              try {
                participantIds = JSON.parse(
                  source?.session_participant_ids || "[]",
                );
              } catch {}
              let specification: GlobalProjectSpecification | null = null;
              if (source?.specification) {
                let content = source.specification.content_json;
                try {
                  if (typeof content === "string")
                    content = JSON.parse(content);
                } catch {}
                specification = {
                  content:
                    content && typeof content === "object" ? content : {},
                  locked: Boolean(source.specification.locked),
                  lockedBy: source.specification.locked_by || undefined,
                  updatedAt: source.specification.updated_at || undefined,
                };
              }
              return {
                ...project,
                isExample: Boolean(source?.is_example),
                specification,
                overviewPreference,
                permissions: (source?.permissions || []).map(
                  (permission: any) => ({
                    userId: permission.user_id,
                    canImport: Boolean(permission.can_import),
                    canExport: Boolean(permission.can_export),
                    canMove: Boolean(permission.can_move),
                    canDelete: Boolean(permission.can_delete),
                    canModify: Boolean(permission.can_modify),
                  }),
                ),
                folders: (source?.folders || []).map((folder: any) => ({
                  id: folder.id,
                  projectId: folder.project_id,
                  parentId: folder.parent_id || undefined,
                  name: folder.name,
                  createdAt: folder.created_at,
                })),
                documents: (source?.documents || []).map((document: any) => ({
                  id: document.id,
                  projectId: document.project_id,
                  folderId: document.folder_id || undefined,
                  sourceKind: document.source_kind,
                  sourceId: document.source_id || undefined,
                  originalName: document.original_name,
                  mimeType: document.mime_type,
                  sizeBytes: Number(document.size_bytes),
                  uploadedBy: document.uploaded_by || undefined,
                  createdAt: document.created_at,
                  downloadUrl: document.download_url,
                })),
                sessions: (source?.sessions || []).map((session: any) => {
                  let ids: string[] = [];
                  let report: GlobalProjectSessionReport = {
                    ...emptyGlobalProjectSessionReport,
                  };
                  try {
                    ids = JSON.parse(session.participant_ids || "[]");
                  } catch {}
                  try {
                    report =
                      typeof session.report === "string"
                        ? {
                            ...emptyGlobalProjectSessionReport,
                            ...JSON.parse(session.report),
                          }
                        : {
                            ...emptyGlobalProjectSessionReport,
                            ...session.report,
                          };
                  } catch {}
                  return {
                    id: session.id,
                    title: session.title,
                    objective: session.objective,
                    scheduledAt: session.scheduled_at,
                    status: session.status,
                    sessionType:
                      session.session_type === "milestone"
                        ? "milestone"
                        : "session",
                    participantIds: ids,
                    report,
                    reportStatus: session.report_status || "draft",
                    reportAuthorId: session.report_author_id || undefined,
                    reportSubmittedAt: session.report_submitted_at || undefined,
                    reportValidatedBy: session.report_validated_by || undefined,
                    reportValidatedAt: session.report_validated_at || undefined,
                    documents: (session.documents || []).map(
                      (document: any) => ({
                        id: document.id,
                        originalName: document.original_name,
                        mimeType: document.mime_type,
                        sizeBytes: Number(document.size_bytes),
                        uploadedBy: document.uploaded_by || undefined,
                        createdAt: document.created_at,
                        downloadUrl: document.download_url,
                      }),
                    ),
                  };
                }),
                timeEntries: (source?.time_entries || []).map((entry: any) => ({
                  id: entry.id,
                  sessionId: entry.session_id || undefined,
                  taskId: entry.task_id || undefined,
                  subject: entry.subject,
                  personId: entry.person_id,
                  personName: entry.person_name,
                  minutes: Number(entry.minutes),
                  startedAt: entry.started_at,
                  endedAt: entry.ended_at,
                })),
                notes: (source?.notes || []).map((note: any) => ({
                  id: note.id,
                  projectId: project.id,
                  projectTitle: project.title,
                  title: note.title,
                  subject: note.subject,
                  description: note.description,
                  authorUserId: note.author_user_id,
                  authorName: note.author_name || "Utilisateur retiré",
                  createdAt: note.created_at,
                  status: note.status || "todo",
                })),
              };
            }),
          );
          let typography: GlobalTypography = {
            ...defaultGlobalTypography,
            ...data.globalTypography,
          };
          if (
            ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname)
          ) {
            try {
              const localTypography = localStorage.getItem(
                "eureka-local-global-typography",
              );
              if (localTypography)
                typography = { ...typography, ...JSON.parse(localTypography) };
            } catch (error) {
              console.error("local_typography_load_error", error);
            }
          }
          setGlobalTypography(typography);
          setGlobalNotes(
            (data.globalNotes || []).map((note: any) => ({
              id: note.id,
              projectId: note.project_id || undefined,
              projectTitle: note.project_title || undefined,
              title: note.title,
              subject: note.subject,
              description: note.description,
              authorUserId: note.author_user_id,
              authorName: note.author_name || "Utilisateur retiré",
              createdAt: note.created_at,
              status: note.status || "todo",
            })),
          );
          const currentMembership = data.memberships?.[0];
          const mappedCurrent: PlatformUser | undefined = data.currentUser
            .globalAdmin
            ? {
                id: data.currentUser.id,
                email: data.currentUser.email,
                eurekaEmail: data.currentUser.eurekaEmail,
                name: data.currentUser.name,
                role: "Admin Eurêka",
                tradeId: "all-trades",
                tradeName: "Tous les métiers",
              }
            : currentMembership
              ? {
                  id: data.currentUser.id,
                  membershipId: currentMembership.id,
                  email: data.currentUser.email,
                  eurekaEmail: data.currentUser.eurekaEmail,
                  name: data.currentUser.name,
                  role: roleLabels[currentMembership.role] || "Freelance",
                  tradeId: currentMembership.trade_id,
                  tradeName:
                    mappedTrades.find(
                      (trade) => trade.id === currentMembership.trade_id,
                    )?.name || "Métier",
                  projectClass: currentMembership.project_class || undefined,
                  credits: currentMembership.credits,
                  note: currentMembership.rating,
                }
              : undefined;
          setAdminInvitations(
            (data.adminInvitations || []).map((invitation: any) => ({
              id: invitation.id,
              name: invitation.display_name,
              email: invitation.email || undefined,
              role:
                invitation.role === "admin_eureka"
                  ? "Admin Eurêka"
                  : "Admin métier",
              tradeId: invitation.trade_id || undefined,
              tradeName:
                invitation.role === "admin_eureka"
                  ? "Tous les métiers"
                  : invitation.trade_name || "Métier obligatoire",
              status: invitation.status,
              accountUserId: invitation.account_user_id || undefined,
            })),
          );
          if (!mappedCurrent) {
            const ownRequest = data.membershipRequests?.[0];
            const adminPending = data.pendingAdminInvitation;
            setPendingInfo(
              adminPending
                ? {
                    kind: "admin",
                    label:
                      adminPending.role === "admin_eureka"
                        ? "Admin global"
                        : "Admin métier · " + (adminPending.trade_name || ""),
                  }
                : ownRequest
                  ? {
                      kind: "membership",
                      label: `${roleLabels[ownRequest.requested_role]} · ${ownRequest.trade_name}`,
                    }
                  : undefined,
            );
            setCurrentUser(null);
            setAccessStatus("no-access");
            return;
          }
          setPendingInfo(undefined);
          setCurrentUser(mappedCurrent);
          setFreelancer({
            name: mappedCurrent.name,
            projectClass: mappedCurrent.projectClass || "D",
            credits: mappedCurrent.credits || 0,
            note: mappedCurrent.note || 0,
          });
          const workflowDocs = data.workflowDocuments || [];
          const docFor = (field: string, value: string | undefined) =>
            workflowDocs.find((doc: any) => doc[field] === value);
          const mappedQuotes: QuoteRequest[] = (data.quoteRequests || []).map(
            (request: any) => {
              const versions = (data.quotes || [])
                .filter((quote: any) => quote.quote_request_id === request.id)
                .sort((a: any, b: any) => b.version - a.version);
              const quote = versions[0];
              const requestDoc = docFor("quote_request_id", request.id);
              const quoteDoc = quote ? docFor("quote_id", quote.id) : undefined;
              return {
                id: quote?.id || request.id,
                internalNumber: request.id,
                mandataireNumber: request.personal_number,
                projectName: request.project_name,
                requestFile: {
                  id: requestDoc?.id || "",
                  name: "Demande de devis",
                  description: "Document transmis par le mandataire",
                  fileName: requestDoc?.original_name || "Document non joint",
                  url: requestDoc?.download_url || "#",
                },
                status:
                  quote?.status === "accepted"
                    ? "accepted"
                    : quote?.status === "sent"
                      ? "sent"
                      : "pending",
                paymentStatus: quote?.payment_status,
                projectClass: quote?.project_class,
                credits: quote?.required_credits,
                price: quote ? Number(quote.amount_cents) / 100 : undefined,
                eurekaQuoteNumber: quote?.eureka_number,
                eurekaProjectName: quote?.project_name,
                eurekaFile: quoteDoc
                  ? {
                      id: quoteDoc.id,
                      name: "Devis Eurêka",
                      description: "Document transmis par l’Admin Métier",
                      fileName: quoteDoc.original_name,
                      url: quoteDoc.download_url,
                    }
                  : undefined,
                tradeId: request.trade_id,
                mandataireId:
                  mappedUsers.find(
                    (user) =>
                      user.membershipId === request.mandataire_membership_id,
                  )?.id || "",
              };
            },
          );
          setQuotes(mappedQuotes);
          const projectRows = data.projects || [];
          const mappedProjects: AcceptedProject[] = [
            ...(data.missions || [])
              .filter((mission: any) => mission.status === "published")
              .map((mission: any) => ({
                id: mission.id,
                title: mission.title,
                projectClass: mission.required_class,
                credits: mission.required_credits,
                price: Number(mission.amount_cents) / 100,
                status: "À attribuer",
                tradeId: mission.trade_id,
                mandataireId:
                  mappedUsers.find(
                    (user) =>
                      user.membershipId === mission.mandataire_membership_id,
                  )?.id || "",
              })),
            ...projectRows.map((project: any) => ({
              id: project.id,
              title: project.title,
              projectClass: project.project_class,
              credits: project.reserved_credits,
              price: Number(project.amount_cents) / 100,
              status:
                project.status === "closed"
                  ? "Clôturé"
                  : project.status === "validation_requested"
                    ? "En validation"
                    : project.status === "correction_requested"
                      ? "Corrections demandées"
                      : "En cours",
              tradeId: project.trade_id,
              mandataireId:
                mappedUsers.find(
                  (user) =>
                    user.membershipId === project.mandataire_membership_id,
                )?.id || "",
              freelancerId: mappedUsers.find(
                (user) =>
                  user.membershipId === project.freelancer_membership_id,
              )?.id,
            })),
          ];
          setAcceptedProjects(mappedProjects);
          setApplications(
            (data.applications || [])
              .filter((application: any) => application.status === "submitted")
              .map((application: any) => ({
                id: application.id,
                projectId: application.mission_id,
                freelancerId: application.user_id,
                tradeId: application.trade_id,
              })),
          );
          setMembershipRequests(
            (data.membershipRequests || []).map((request: any) => {
              const document = docFor("membership_request_id", request.id);
              return {
                id: request.id,
                name: request.display_name,
                requestedRole: roleLabels[request.requested_role] as
                  | "Freelance"
                  | "Mandataire",
                tradeId: request.trade_id,
                tradeName: request.trade_name,
                document: {
                  id: document?.id || "",
                  name: "Document d’adhésion",
                  description: "Pièce transmise",
                  fileName: document?.original_name || "Document non joint",
                  url: document?.download_url || "#",
                },
              };
            }),
          );
          const mapFolders = (
            audience: "freelance" | "mandataire",
          ): SharedFolder[] =>
            (data.shareFolders || [])
              .filter((folder: any) => folder.audience === audience)
              .map((folder: any) => ({
                id: folder.id,
                name: folder.name,
                documents: (data.shareDocuments || [])
                  .filter((doc: any) => doc.share_folder_id === folder.id)
                  .map((doc: any) => ({
                    id: doc.id,
                    name:
                      doc.original_name.replace(/\.[^.]+$/, "") ||
                      doc.original_name,
                    description: "Document publié par l’Admin Métier",
                    fileName: doc.original_name,
                    url: doc.download_url,
                  })),
              }));
          setFreelanceFolders(mapFolders("freelance"));
          setMandataireFolders(mapFolders("mandataire"));
          setAccessStatus("ready");
        } catch (error) {
          setActionMessage(
            "Connexion établie. Le chargement de vos données détaillées continue.",
          );
        }
      })();
      return;
    } catch (error) {
      if (sessionReady) {
        setActionMessage(
          "Connexion établie. Le chargement de vos données détaillées continue.",
        );
        return;
      }
      setCurrentUser(null);
      setAccessStatus("error");
      setActionMessage(
        error instanceof Error
          ? error.message
          : "Impossible de charger la plateforme.",
      );
    }
  }, []);
  useEffect(() => {
    void loadSession();
  }, [loadSession]);
  useEffect(() => {
    if (!currentUser?.id) return;
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch("/api/v1/notifications", {
          cache: "no-store",
        });
        const data = await response.json();
        if (!response.ok)
          throw new Error(
            data.error || "Actualisation des notifications impossible.",
          );
        if (active) {
          setNotifications(data.notifications);
          setNotificationError("");
        }
      } catch (error) {
        if (active)
          setNotificationError(
            error instanceof Error
              ? error.message
              : "Actualisation des notifications impossible.",
          );
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [currentUser?.id]);
  const runAction = async (
    path: string,
    options: RequestInit,
    successMessage?: string,
  ) => {
    setActionMessage("");
    setActionSuccess(false);
    if (localDevelopment) {
      setActionMessage(
        "Aucune modification enregistrée : l’application locale est en lecture seule pour protéger les données en ligne.",
      );
      return null;
    }
    const response = await fetch(path, options);
    const result = await response
      .json()
      .catch(() => ({ error: "Réponse invalide" }));
    if (!response.ok) {
      setActionMessage(result.error || "Action impossible.");
      return null;
    }
    await loadSession();
    if (successMessage) {
      setActionSuccess(true);
      setActionMessage(successMessage);
    }
    return result;
  };
  const createGlobalProject: MvpSharedProps["onCreateGlobalProject"] = async (
    projectNumber,
    title,
    summary,
    participantIds,
  ) => {
    if (canUseLocalEditor) {
      const selectedUsers = [...users, ...simulatedGlobalUsers].filter(
        (user, index, all) =>
          participantIds.includes(user.id) &&
          all.findIndex((candidate) => candidate.id === user.id) === index,
      );
      if (
        !projectNumber.trim() ||
        !title.trim() ||
        !summary.trim() ||
        selectedUsers.length !== participantIds.length
      )
        return false;
      const projectId = `SIM-GLOBAL-LOCAL-${localDemoGlobalProjects.length}`;
      setLocalDemoGlobalProjects((projects) => [
        {
          id: projectId,
          projectNumber,
          title,
          summary,
          status: "pending",
          createdBy: currentUser!.id,
          creatorName: currentUser!.name,
          createdAt: new Date().toISOString(),
          myStatus: "accepted",
          participants: [
            {
              userId: currentUser!.id,
              name: currentUser!.name,
              role: "Admin Eurêka",
              status: "accepted",
            },
            ...selectedUsers.map((user) => ({
              userId: user.id,
              name: user.name,
              email: user.email,
              role: user.role,
              status: "pending" as const,
            })),
          ],
          milestones: [],
          taskSubjects: [],
          folders: [],
          documents: [],
          notes: [],
          tasks: [],
        },
        ...projects,
      ]);
      setActionSuccess(true);
      setActionMessage(
        "Simulation locale : projet créé et invitations simulées, sans écriture dans la base.",
      );
      return true;
    }
    return Boolean(
      await runAction(
        "/api/v1/global-projects",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            projectNumber,
            title,
            summary,
            participantIds,
          }),
        },
        "Projet créé et invitations envoyées.",
      ),
    );
  };
  const createGlobalExample: MvpSharedProps["onCreateGlobalExample"] =
    async () => {
      if (canUseLocalEditor) return localDemoGlobalProjectId;
      const result = await runAction(
        "/api/v1/example-project",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        },
        "Projet exemple prêt à être personnalisé.",
      );
      return typeof result?.id === "string" ? result.id : null;
    };
  const inviteGlobalExampleParticipants: MvpSharedProps["onInviteGlobalExampleParticipants"] =
    async (projectId, participantIds) => {
      if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
        const selected = [...users, ...simulatedGlobalUsers].filter(
          (person, index, all) =>
            participantIds.includes(person.id) &&
            all.findIndex((candidate) => candidate.id === person.id) === index,
        );
        setLocalDemoGlobalProjects((projects) =>
          projects.map((project) =>
            project.id !== projectId
              ? project
              : {
                  ...project,
                  participants: [
                    ...project.participants,
                    ...selected
                      .filter(
                        (person) =>
                          !project.participants.some(
                            (existing) => existing.userId === person.id,
                          ),
                      )
                      .map((person) => ({
                        userId: person.id,
                        name: person.name,
                        email: person.email,
                        role: person.role,
                        status: "pending" as const,
                      })),
                  ],
                },
          ),
        );
        setActionSuccess(true);
        setActionMessage(
          "Simulation locale : invitation ajoutée au projet exemple.",
        );
        return true;
      }
      return Boolean(
        await runAction(
          `/api/v1/global-projects/${projectId}/participants`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ participantIds }),
          },
          "Invitation envoyée pour tester les droits.",
        ),
      );
    };
  const saveGlobalSpecification: MvpSharedProps["onSaveGlobalSpecification"] =
    async (projectId, content) => {
      if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
        const next = localDemoGlobalProjects.map((project) =>
          project.id === projectId
            ? {
                ...project,
                specification: {
                  content,
                  locked: project.specification?.locked || false,
                },
              }
            : project,
        );
        setLocalDemoGlobalProjects(next);
        localStorage.setItem(
          `eureka-example-specification-${projectId}`,
          JSON.stringify(
            next.find((project) => project.id === projectId)?.specification,
          ),
        );
        setActionSuccess(true);
        setActionMessage(
          "Simulation locale : cahier des charges enregistré sur cet appareil.",
        );
        return true;
      }
      return Boolean(
        await runAction(
          `/api/v1/global-projects/${projectId}/specification`,
          {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ content }),
          },
          "Cahier des charges enregistré.",
        ),
      );
    };
  const setGlobalSpecificationLock: MvpSharedProps["onSetGlobalSpecificationLock"] =
    async (projectId, locked) => {
      if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
        const next = localDemoGlobalProjects.map((project) =>
          project.id === projectId
            ? {
                ...project,
                specification: {
                  content: project.specification?.content || {},
                  locked,
                },
              }
            : project,
        );
        setLocalDemoGlobalProjects(next);
        localStorage.setItem(
          `eureka-example-specification-${projectId}`,
          JSON.stringify(
            next.find((project) => project.id === projectId)?.specification,
          ),
        );
        setActionSuccess(true);
        setActionMessage(
          locked
            ? "Simulation locale : cahier des charges verrouillé."
            : "Simulation locale : cahier des charges déverrouillé.",
        );
        return true;
      }
      return Boolean(
        await runAction(
          `/api/v1/global-projects/${projectId}/specification`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ locked }),
          },
          locked
            ? "Cahier des charges verrouillé."
            : "Cahier des charges déverrouillé.",
        ),
      );
    };
  const updateGlobalTypography: MvpSharedProps["onUpdateGlobalTypography"] =
    async (settings) => {
      if (localDevelopment) {
        localStorage.setItem(
          "eureka-local-global-typography",
          JSON.stringify(settings),
        );
        setGlobalTypography(settings);
        setActionSuccess(true);
        setActionMessage("Tailles globales enregistrées sur cet appareil.");
        return true;
      }
      const result = await runAction(
        "/api/v1/site-settings/typography",
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ settings }),
        },
        "Tailles globales enregistrées.",
      );
      if (result?.settings)
        setGlobalTypography(result.settings as GlobalTypography);
      return Boolean(result);
    };
  const createGlobalNote: MvpSharedProps["onCreateGlobalNote"] = async (
    note,
  ) => {
    if (
      canUseLocalEditor &&
      (!note.projectId || note.projectId.startsWith("SIM-GLOBAL-"))
    ) {
      const authorUserId = localPreviewUserId || currentUser!.id;
      const authorName =
        authorUserId === currentUser!.id
          ? currentUser!.name
          : simulatedGlobalUsers.find((user) => user.id === authorUserId)
              ?.name || "Participant";
      const project = note.projectId
        ? localDemoGlobalProjects.find((item) => item.id === note.projectId)
        : undefined;
      if (note.projectId && !project) return false;
      const createdAt = new Date().toISOString();
      const createdNote: GlobalProjectNote = {
        id: `SIM-GNOTE-${Date.now()}`,
        projectId: note.projectId,
        projectTitle: project?.title,
        title: note.title,
        subject: note.subject,
        description: note.description,
        authorUserId,
        authorName,
        createdAt,
        status: "todo",
      };
      if (project)
        setLocalDemoGlobalProjects((projects) =>
          projects.map((item) =>
            item.id === project.id
              ? { ...item, notes: [...(item.notes || []), createdNote] }
              : item,
          ),
        );
      else setLocalDemoGlobalNotes((notes) => [createdNote, ...notes]);
      setActionSuccess(true);
      setActionMessage(
        "Simulation locale : note ajoutée sans écriture dans la base.",
      );
      return true;
    }
    const path = note.projectId
      ? `/api/v1/global-projects/${note.projectId}/notes`
      : "/api/v1/global-notes";
    const { projectId, ...payload } = note;
    return Boolean(
      await runAction(
        path,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        },
        projectId
          ? "Note ajoutée au projet et à Mon bloc note."
          : "Note personnelle ajoutée à Mon bloc note.",
      ),
    );
  };
  const acceptGlobalProject: MvpSharedProps["onAcceptGlobalProject"] = async (
    projectId,
  ) => {
    if (
      canUseLocalEditor &&
      projectId.startsWith("SIM-GLOBAL-") &&
      localPreviewUserId
    ) {
      const selectedProject = localDemoGlobalProjects.find(
        (project) => project.id === projectId,
      );
      const accepted = Boolean(
        selectedProject?.participants.some(
          (person) => person.userId === localPreviewUserId,
        ),
      );
      setLocalDemoGlobalProjects((projects) =>
        projects.map((project) => {
          if (project.id !== projectId) return project;
          const participants = project.participants.map((person) =>
            person.userId === localPreviewUserId && person.status === "pending"
              ? {
                  ...person,
                  status: "accepted" as const,
                  acceptedAt: new Date().toISOString(),
                }
              : person,
          );
          return {
            ...project,
            participants,
            status: participants.every((person) => person.status === "accepted")
              ? "active"
              : project.status,
          };
        }),
      );
      if (accepted) {
        setActionSuccess(true);
        setActionMessage(
          "Simulation locale : votre participation a été confirmée.",
        );
      }
      return accepted;
    }
    return Boolean(
      await runAction(
        `/api/v1/global-projects/${projectId}/accept`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        },
        "Votre participation a été confirmée.",
      ),
    );
  };
  const createGlobalMilestone: MvpSharedProps["onCreateGlobalMilestone"] =
    async (projectId, title, dueAt) => {
      if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
        setLocalDemoGlobalProjects((projects) =>
          projects.map((project) =>
            project.id === projectId
              ? {
                  ...project,
                  milestones: [
                    ...project.milestones,
                    { id: `SIM-GMILESTONE-${Date.now()}`, title, dueAt },
                  ],
                }
              : project,
          ),
        );
        setActionSuccess(true);
        setActionMessage(
          "Simulation locale : jalon ajouté sans écriture dans la base.",
        );
        return true;
      }
      return Boolean(
        await runAction(
          `/api/v1/global-projects/${projectId}/milestones`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ title, dueAt }),
          },
          "Jalon ajouté au projet.",
        ),
      );
    };
  const createGlobalTask: MvpSharedProps["onCreateGlobalTask"] = async (
    projectId,
    task,
  ) => {
    if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
      const simulatedProject = localDemoGlobalProjects.find(
        (project) => project.id === projectId,
      );
      const assignee = simulatedProject?.participants.find(
        (person) =>
          person.userId === task.assigneeUserId ||
          (person.userId === localDemoGlobalAdminId &&
            task.assigneeUserId === currentUser!.id),
      );
      setLocalDemoGlobalProjects((projects) =>
        projects.map((project) =>
          project.id === projectId
            ? {
                ...project,
                tasks: [
                  ...project.tasks,
                  {
                    id: `SIM-GTASK-${Date.now()}`,
                    ...task,
                    assigneeName: assignee?.name,
                    status: "todo",
                    documents: [],
                    activity: [
                      {
                        id: `SIM-GEVENT-${Date.now()}`,
                        eventType: "created",
                        summary: `Tâche créée : ${task.title}`,
                        actorName: currentUser!.name,
                        createdAt: new Date().toISOString(),
                      },
                    ],
                  },
                ],
              }
            : project,
        ),
      );
      setActionSuccess(true);
      setActionMessage(
        "Simulation locale : tâche ajoutée sans écriture dans la base.",
      );
      return true;
    }
    return Boolean(
      await runAction(
        `/api/v1/global-projects/${projectId}/tasks`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(task),
        },
        "Tâche ajoutée au projet.",
      ),
    );
  };
  const createGlobalTaskSubject: MvpSharedProps["onCreateGlobalTaskSubject"] =
    async (projectId, name) => {
      if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
        setLocalDemoGlobalProjects((projects) =>
          projects.map((project) =>
            project.id !== projectId
              ? project
              : project.taskSubjects.some(
                    (subject) =>
                      subject.name.toLocaleLowerCase("fr") ===
                      name.toLocaleLowerCase("fr"),
                  )
                ? project
                : {
                    ...project,
                    taskSubjects: [
                      ...project.taskSubjects,
                      { id: `SIM-GSUBJECT-${Date.now()}`, name },
                    ],
                  },
          ),
        );
        setActionSuccess(true);
        setActionMessage(
          "Simulation locale : sujet ajouté sans écriture dans la base.",
        );
        return true;
      }
      return Boolean(
        await runAction(
          `/api/v1/global-projects/${projectId}/task-subjects`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ name }),
          },
          "Sujet ajouté au projet.",
        ),
      );
    };
  const claimGlobalTask: MvpSharedProps["onClaimGlobalTask"] = async (
    projectId,
    taskId,
  ) => {
    if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
      const assigneeId = localPreviewUserId || currentUser!.id;
      const assigneeName =
        assigneeId === currentUser!.id
          ? currentUser!.name
          : simulatedGlobalUsers.find((user) => user.id === assigneeId)?.name ||
            "Participant";
      setLocalDemoGlobalProjects((projects) =>
        projects.map((project) =>
          project.id !== projectId
            ? project
            : {
                ...project,
                tasks: project.tasks.map((task) =>
                  task.id === taskId && !task.assigneeUserId
                    ? {
                        ...task,
                        assigneeUserId: assigneeId,
                        assigneeName,
                        activity: [
                          ...task.activity,
                          {
                            id: `SIM-GEVENT-${Date.now()}`,
                            eventType: "claimed",
                            summary: `${assigneeName} a pris cette tâche.`,
                            actorName: assigneeName,
                            createdAt: new Date().toISOString(),
                          },
                        ],
                      }
                    : task,
                ),
              },
        ),
      );
      return true;
    }
    return Boolean(
      await runAction(
        `/api/v1/global-projects/${projectId}/tasks/${taskId}/claim`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        },
        "Tâche attribuée à votre compte.",
      ),
    );
  };
  const updateGlobalTask: MvpSharedProps["onUpdateGlobalTask"] = async (
    projectId,
    taskId,
    update,
  ) => {
    if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
      setLocalDemoGlobalProjects((projects) =>
        projects.map((project) =>
          project.id !== projectId
            ? project
            : {
                ...project,
                tasks: project.tasks.map((task) => {
                  if (task.id !== taskId) return task;
                  const activity = Object.entries(update).map(
                    ([field, value]) => ({
                      id: `SIM-GEVENT-${Date.now()}-${field}`,
                      eventType: field,
                      summary:
                        field === "status"
                          ? `Statut modifié : ${globalTaskStatusLabels[task.status]} → ${globalTaskStatusLabels[value as GlobalProjectTask["status"]]}`
                          : `Priorité modifiée : ${globalTaskPriorityLabels[task.priority]} → ${globalTaskPriorityLabels[value as GlobalProjectTaskPriority]}`,
                      actorName: currentUser!.name,
                      actorUserId: localPreviewUserId || currentUser!.id,
                      createdAt: new Date().toISOString(),
                    }),
                  );
                  return {
                    ...task,
                    ...update,
                    activity: [...task.activity, ...activity],
                  };
                }),
              },
        ),
      );
      return true;
    }
    return Boolean(
      await runAction(
        `/api/v1/global-projects/${projectId}/tasks/${taskId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(update),
        },
        "Tâche mise à jour.",
      ),
    );
  };
  const deleteGlobalTask: MvpSharedProps["onDeleteGlobalTask"] = async (
    projectId,
    taskId,
  ) => {
    if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
      setLocalDemoGlobalProjects((projects) =>
        projects.map((project) =>
          project.id !== projectId
            ? project
            : {
                ...project,
                tasks: project.tasks.filter((task) => task.id !== taskId),
              },
        ),
      );
      setActionSuccess(true);
      setActionMessage("Simulation locale : tâche supprimée.");
      return true;
    }
    return Boolean(
      await runAction(
        `/api/v1/global-projects/${projectId}/tasks/${taskId}`,
        { method: "DELETE" },
        "Tâche supprimée.",
      ),
    );
  };
  const moveGlobalTask: MvpSharedProps["onMoveGlobalTask"] = async (
    projectId,
    taskId,
    targetProjectId,
    targetSubjectId,
  ) => {
    if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
      const source = localDemoGlobalProjects.find(
          (project) => project.id === projectId,
        ),
        target = localDemoGlobalProjects.find(
          (project) => project.id === targetProjectId,
        );
      const task = source?.tasks.find((item) => item.id === taskId),
        subject = target?.taskSubjects.find(
          (item) => item.id === targetSubjectId,
        );
      if (!source || !target || !task || !subject) return false;
      const moved = {
        ...task,
        subject: subject.name,
        activity: [
          ...task.activity,
          {
            id: `SIM-GEVENT-${Date.now()}`,
            eventType: "moved",
            summary: `Tâche déplacée vers « ${target.title} · ${subject.name} ».`,
            actorName: currentUser!.name,
            createdAt: new Date().toISOString(),
          },
        ],
      };
      setLocalDemoGlobalProjects((projects) =>
        projects.map((project) =>
          project.id === source.id && project.id === target.id
            ? {
                ...project,
                tasks: project.tasks.map((item) =>
                  item.id === taskId ? moved : item,
                ),
              }
            : project.id === source.id
              ? {
                  ...project,
                  tasks: project.tasks.filter((item) => item.id !== taskId),
                  documents: (project.documents || []).filter(
                    (document) =>
                      document.sourceKind !== "task" ||
                      document.sourceId !== taskId,
                  ),
                }
              : project.id === target.id
                ? { ...project, tasks: [...project.tasks, moved] }
                : project,
        ),
      );
      setActionSuccess(true);
      setActionMessage("Simulation locale : tâche déplacée.");
      return true;
    }
    return Boolean(
      await runAction(
        `/api/v1/global-projects/${projectId}/tasks/${taskId}/move`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ targetProjectId, targetSubjectId }),
        },
        "Tâche déplacée.",
      ),
    );
  };
  const moveGlobalTaskSubject: MvpSharedProps["onMoveGlobalTaskSubject"] =
    async (projectId, subjectId, targetProjectId) => {
      if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
        const source = localDemoGlobalProjects.find(
            (project) => project.id === projectId,
          ),
          target = localDemoGlobalProjects.find(
            (project) => project.id === targetProjectId,
          );
        const subject = source?.taskSubjects.find(
          (item) => item.id === subjectId,
        );
        if (!source || !target || !subject) return false;
        const existing = target.taskSubjects.find(
          (item) =>
            item.name.toLocaleLowerCase("fr") ===
            subject.name.toLocaleLowerCase("fr"),
        );
        const targetSubject = existing || { ...subject };
        const movedTasks = source.tasks
          .filter(
            (task) =>
              task.subject.toLocaleLowerCase("fr") ===
              subject.name.toLocaleLowerCase("fr"),
          )
          .map((task) => ({
            ...task,
            subject: targetSubject.name,
            activity: [
              ...task.activity,
              {
                id: `SIM-GEVENT-${Date.now()}-${task.id}`,
                eventType: "moved",
                summary: `Sujet « ${subject.name} » déplacé vers « ${target.title} ».`,
                actorName: currentUser!.name,
                createdAt: new Date().toISOString(),
              },
            ],
          }));
        setLocalDemoGlobalProjects((projects) =>
          projects.map((project) =>
            project.id === source.id
              ? {
                  ...project,
                  taskSubjects: project.taskSubjects.filter(
                    (item) => item.id !== subjectId,
                  ),
                  tasks: project.tasks.filter(
                    (task) =>
                      task.subject.toLocaleLowerCase("fr") !==
                      subject.name.toLocaleLowerCase("fr"),
                  ),
                  documents: (project.documents || []).filter(
                    (document) =>
                      document.sourceKind !== "task" ||
                      !source.tasks.some(
                        (task) =>
                          task.subject.toLocaleLowerCase("fr") ===
                            subject.name.toLocaleLowerCase("fr") &&
                          task.id === document.sourceId,
                      ),
                  ),
                }
              : project.id === target.id
                ? {
                    ...project,
                    taskSubjects: existing
                      ? project.taskSubjects
                      : [...project.taskSubjects, targetSubject],
                    tasks: [...project.tasks, ...movedTasks],
                  }
                : project,
          ),
        );
        setActionSuccess(true);
        setActionMessage("Simulation locale : sujet et tâches déplacés.");
        return true;
      }
      return Boolean(
        await runAction(
          `/api/v1/global-projects/${projectId}/task-subjects/${subjectId}/move`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ targetProjectId }),
          },
          "Sujet et tâches déplacés.",
        ),
      );
    };
  const deleteGlobalTaskSubject: MvpSharedProps["onDeleteGlobalTaskSubject"] =
    async (projectId, subjectId) => {
      if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
        const project = localDemoGlobalProjects.find(
            (item) => item.id === projectId,
          ),
          subject = project?.taskSubjects.find((item) => item.id === subjectId);
        if (!project || !subject) return false;
        const taskIds = new Set(
          project.tasks
            .filter(
              (task) =>
                task.subject.toLocaleLowerCase("fr") ===
                subject.name.toLocaleLowerCase("fr"),
            )
            .map((task) => task.id),
        );
        setLocalDemoGlobalProjects((projects) =>
          projects.map((item) =>
            item.id !== projectId
              ? item
              : {
                  ...item,
                  taskSubjects: item.taskSubjects.filter(
                    (value) => value.id !== subjectId,
                  ),
                  tasks: item.tasks.filter((task) => !taskIds.has(task.id)),
                  documents: (item.documents || []).filter(
                    (document) =>
                      document.sourceKind !== "task" ||
                      !document.sourceId ||
                      !taskIds.has(document.sourceId),
                  ),
                  timeEntries: (item.timeEntries || []).map((entry) =>
                    entry.taskId && taskIds.has(entry.taskId)
                      ? { ...entry, taskId: undefined }
                      : entry,
                  ),
                },
          ),
        );
        setActionSuccess(true);
        setActionMessage("Simulation locale : volet et tâches supprimés.");
        return true;
      }
      return Boolean(
        await runAction(
          `/api/v1/global-projects/${projectId}/task-subjects/${encodeURIComponent(subjectId)}`,
          { method: "DELETE" },
          "Volet et tâches supprimés.",
        ),
      );
    };
  const updateGlobalNote: MvpSharedProps["onUpdateGlobalNote"] = async (
    projectId,
    noteId,
    status,
  ) => {
    if (
      canUseLocalEditor &&
      (!projectId || projectId.startsWith("SIM-GLOBAL-"))
    ) {
      setLocalDemoGlobalNotes((notes) =>
        notes.map((note) => (note.id === noteId ? { ...note, status } : note)),
      );
      setLocalDemoGlobalProjects((projects) =>
        projects.map((project) => ({
          ...project,
          notes: (project.notes || []).map((note) =>
            note.id === noteId ? { ...note, status } : note,
          ),
        })),
      );
      setActionSuccess(true);
      setActionMessage("Simulation locale : état de la note mis à jour.");
      return true;
    }
    return Boolean(
      await runAction(
        `/api/v1/global-notes/${noteId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status }),
        },
        "État de la note mis à jour.",
      ),
    );
  };
  const moveGlobalNote: MvpSharedProps["onMoveGlobalNote"] = async (
    projectId,
    noteId,
    targetProjectId,
  ) => {
    if (
      canUseLocalEditor &&
      (!projectId || projectId.startsWith("SIM-GLOBAL-"))
    ) {
      const source = projectId
        ? localDemoGlobalProjects.find((project) => project.id === projectId)
        : undefined;
      const target = targetProjectId
        ? localDemoGlobalProjects.find(
            (project) => project.id === targetProjectId,
          )
        : undefined;
      const note =
        source?.notes?.find((item) => item.id === noteId) ||
        localDemoGlobalNotes.find((item) => item.id === noteId);
      if (!note || (targetProjectId && !target)) return false;
      const moved = {
        ...note,
        projectId: target?.id,
        projectTitle: target?.title,
      };
      if (source)
        setLocalDemoGlobalProjects((projects) =>
          projects.map((project) =>
            project.id === source.id
              ? {
                  ...project,
                  notes: (project.notes || []).filter(
                    (item) => item.id !== noteId,
                  ),
                }
              : project,
          ),
        );
      else
        setLocalDemoGlobalNotes((notes) =>
          notes.filter((item) => item.id !== noteId),
        );
      if (target)
        setLocalDemoGlobalProjects((projects) =>
          projects.map((project) =>
            project.id === target.id
              ? { ...project, notes: [...(project.notes || []), moved] }
              : project,
          ),
        );
      else setLocalDemoGlobalNotes((notes) => [moved, ...notes]);
      setActionSuccess(true);
      setActionMessage("Simulation locale : note déplacée.");
      return true;
    }
    return Boolean(
      await runAction(
        `/api/v1/global-notes/${noteId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ targetProjectId: targetProjectId ?? null }),
        },
        "Note déplacée.",
      ),
    );
  };
  const deleteGlobalNote: MvpSharedProps["onDeleteGlobalNote"] = async (
    projectId,
    noteId,
  ) => {
    if (
      canUseLocalEditor &&
      (!projectId || projectId.startsWith("SIM-GLOBAL-"))
    ) {
      if (projectId)
        setLocalDemoGlobalProjects((projects) =>
          projects.map((project) =>
            project.id !== projectId
              ? project
              : {
                  ...project,
                  notes: (project.notes || []).filter(
                    (note) => note.id !== noteId,
                  ),
                },
          ),
        );
      else
        setLocalDemoGlobalNotes((notes) =>
          notes.filter((note) => note.id !== noteId),
        );
      setActionSuccess(true);
      setActionMessage("Simulation locale : note supprimée.");
      return true;
    }
    return Boolean(
      await runAction(
        `/api/v1/global-notes/${noteId}`,
        { method: "DELETE" },
        "Note supprimée.",
      ),
    );
  };
  const createGlobalFolder: MvpSharedProps["onCreateGlobalFolder"] = async (
    projectId,
    parentId,
    name,
  ) => {
    if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
      setLocalDemoGlobalProjects((projects) =>
        projects.map((project) =>
          project.id !== projectId
            ? project
            : {
                ...project,
                folders: [
                  ...(project.folders || []),
                  {
                    id: createLocalSimulationId("SIM-GFOLDER"),
                    projectId,
                    parentId,
                    name,
                    createdAt: new Date().toISOString(),
                  },
                ],
              },
        ),
      );
      setActionSuccess(true);
      setActionMessage("Simulation locale : dossier créé.");
      return true;
    }
    return Boolean(
      await runAction(
        `/api/v1/global-projects/${projectId}/folders`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name, parentId }),
        },
        "Dossier créé.",
      ),
    );
  };
  const renameGlobalFolder: MvpSharedProps["onRenameGlobalFolder"] = async (
    projectId,
    folderId,
    name,
  ) => {
    if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
      setLocalDemoGlobalProjects((projects) =>
        projects.map((project) =>
          project.id !== projectId
            ? project
            : {
                ...project,
                folders: (project.folders || []).map((folder) =>
                  folder.id === folderId ? { ...folder, name } : folder,
                ),
              },
        ),
      );
      setActionSuccess(true);
      setActionMessage("Simulation locale : dossier renommé.");
      return true;
    }
    return Boolean(
      await runAction(
        `/api/v1/global-projects/${projectId}/folders/${folderId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name }),
        },
        "Dossier renommé.",
      ),
    );
  };
  const deleteGlobalFolder: MvpSharedProps["onDeleteGlobalFolder"] = async (
    projectId,
    folderId,
  ) => {
    if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
      const project = localDemoGlobalProjects.find(
          (item) => item.id === projectId,
        ),
        folder = project?.folders?.find((item) => item.id === folderId);
      if (
        !project ||
        !folder ||
        (project.folders || []).some((item) => item.parentId === folderId) ||
        (project.documents || []).some(
          (document) => document.folderId === folderId,
        )
      )
        return false;
      setLocalDemoGlobalProjects((projects) =>
        projects.map((item) =>
          item.id !== projectId
            ? item
            : {
                ...item,
                folders: (item.folders || []).filter(
                  (value) => value.id !== folderId,
                ),
              },
        ),
      );
      setActionSuccess(true);
      setActionMessage("Simulation locale : dossier supprimé.");
      return true;
    }
    return Boolean(
      await runAction(
        `/api/v1/global-projects/${projectId}/folders/${folderId}`,
        { method: "DELETE" },
        "Dossier supprimé.",
      ),
    );
  };
  const uploadGlobalDocument: MvpSharedProps["onUploadGlobalDocument"] = async (
    projectId,
    folderId,
    file,
  ) => {
    if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
      const project = localDemoGlobalProjects.find(
        (item) => item.id === projectId,
      );
      if (!project) return false;
      const document: GlobalProjectDocument = {
        id: createLocalSimulationId("SIM-GDOC"),
        projectId,
        folderId,
        sourceKind: "project",
        originalName: file.name,
        mimeType: file.type || "application/octet-stream",
        sizeBytes: file.size,
        uploadedBy: currentUser!.name,
        createdAt: new Date().toISOString(),
        downloadUrl: URL.createObjectURL(file),
      };
      setLocalDemoGlobalProjects((projects) =>
        projects.map((item) =>
          item.id !== projectId
            ? item
            : { ...item, documents: [...(item.documents || []), document] },
        ),
      );
      setActionSuccess(true);
      setActionMessage("Simulation locale : document ajouté.");
      return true;
    }
    const form = new FormData();
    form.set("file", file);
    if (folderId) form.set("folderId", folderId);
    return Boolean(
      await runAction(
        `/api/v1/global-projects/${projectId}/documents`,
        { method: "POST", body: form },
        "Document importé.",
      ),
    );
  };
  const moveGlobalDocument: MvpSharedProps["onMoveGlobalDocument"] = async (
    projectId,
    documentId,
    targetProjectId,
    targetFolderId,
  ) => {
    if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
      const source = localDemoGlobalProjects.find(
          (project) => project.id === projectId,
        ),
        target = localDemoGlobalProjects.find(
          (project) => project.id === targetProjectId,
        );
      const document = source?.documents?.find(
        (item) => item.id === documentId,
      );
      if (!source || !target || !document) return false;
      const moved = {
        ...document,
        projectId: targetProjectId,
        folderId: targetFolderId,
      };
      setLocalDemoGlobalProjects((projects) =>
        projects.map((project) =>
          project.id === source.id
            ? {
                ...project,
                documents: (project.documents || []).filter(
                  (item) => item.id !== documentId,
                ),
                tasks: project.tasks.map((task) => ({
                  ...task,
                  documents: task.documents.filter(
                    (item) => item.id !== documentId,
                  ),
                })),
                sessions: (project.sessions || []).map((session) => ({
                  ...session,
                  documents: (session.documents || []).filter(
                    (item) => item.id !== documentId,
                  ),
                })),
              }
            : project.id === target.id
              ? { ...project, documents: [...(project.documents || []), moved] }
              : project,
        ),
      );
      setActionSuccess(true);
      setActionMessage("Simulation locale : document déplacé.");
      return true;
    }
    return Boolean(
      await runAction(
        `/api/v1/global-projects/${projectId}/documents/${documentId}/move`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ targetProjectId, targetFolderId }),
        },
        "Document déplacé.",
      ),
    );
  };
  const deleteGlobalDocument: MvpSharedProps["onDeleteGlobalDocument"] = async (
    projectId,
    documentId,
  ) => {
    if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
      setLocalDemoGlobalProjects((projects) =>
        projects.map((project) =>
          project.id === projectId
            ? {
                ...project,
                documents: (project.documents || []).filter(
                  (document) => document.id !== documentId,
                ),
                tasks: project.tasks.map((task) => ({
                  ...task,
                  documents: task.documents.filter(
                    (document) => document.id !== documentId,
                  ),
                })),
                sessions: (project.sessions || []).map((session) => ({
                  ...session,
                  documents: (session.documents || []).filter(
                    (document) => document.id !== documentId,
                  ),
                })),
              }
            : project,
        ),
      );
      setActionSuccess(true);
      setActionMessage("Simulation locale : document supprimé.");
      return true;
    }
    return Boolean(
      await runAction(
        `/api/v1/global-projects/${projectId}/documents/${documentId}`,
        { method: "DELETE" },
        "Document supprimé.",
      ),
    );
  };
  const updateGlobalPermissions: MvpSharedProps["onUpdateGlobalPermissions"] =
    async (
      projectId,
      userId,
      canImport,
      canExport,
      canMove,
      canDelete,
      canModify,
    ) => {
      if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
        setLocalDemoGlobalProjects((projects) =>
          projects.map((project) =>
            project.id !== projectId
              ? project
              : {
                  ...project,
                  permissions: [
                    ...(project.permissions || []).filter(
                      (permission) => permission.userId !== userId,
                    ),
                    {
                      userId,
                      canImport,
                      canExport,
                      canMove,
                      canDelete,
                      canModify,
                    },
                  ],
                },
          ),
        );
        setActionSuccess(true);
        setActionMessage(
          "Simulation locale : droits du participant mis à jour.",
        );
        return true;
      }
      return Boolean(
        await runAction(
          `/api/v1/global-projects/${projectId}/permissions/${userId}`,
          {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              canImport,
              canExport,
              canMove,
              canDelete,
              canModify,
            }),
          },
          "Droits du participant mis à jour.",
        ),
      );
    };
  const createGlobalSession: MvpSharedProps["onCreateGlobalSession"] = async (
    projectId,
    values,
  ) => {
    if (canUseLocalEditor) {
      const session: GlobalProjectSession = {
        id: createLocalSimulationId("SIM-GSESSION"),
        title: values.title,
        objective: values.objective,
        scheduledAt: values.scheduledAt,
        status: "planned",
        sessionType: values.sessionType,
        participantIds: values.participantIds,
        report: { ...emptyGlobalProjectSessionReport },
        reportStatus: "draft",
        documents: [],
      };
      if (projectId.startsWith("SIM-GLOBAL-")) {
        setLocalDemoGlobalProjects((projects) =>
          projects.map((project) =>
            project.id !== projectId
              ? project
              : {
                  ...project,
                  sessions: [...(project.sessions || []), session],
                },
          ),
        );
      } else {
        setLocalEditorSessionOverrides((current) => ({
          ...current,
          [projectId]: [...(current[projectId] || []), session],
        }));
      }
      setActionSuccess(true);
      setActionMessage(
        "Simulation locale : séance ajoutée sans écriture dans la base.",
      );
      return { ok: true };
    }
    if (localDevelopment)
      return {
        ok: false,
        error:
          "L’application locale est en lecture seule. Activez le mode édition pour tester la création sans modifier les données réelles.",
      };
    try {
      const response = await fetch(
        `/api/v1/global-projects/${projectId}/sessions`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(values),
        },
      );
      const result = await response
        .json()
        .catch(() => ({ error: "Réponse invalide du serveur." }));
      if (!response.ok) {
        const message =
          result.error || "La séance n’a pas pu être enregistrée.";
        setActionSuccess(false);
        setActionMessage(message);
        return { ok: false, error: message };
      }
      await loadSession();
      setActionSuccess(true);
      setActionMessage("Séance créée.");
      return { ok: true };
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Le service est momentanément indisponible.";
      setActionSuccess(false);
      setActionMessage(message);
      return { ok: false, error: message };
    }
  };
  const updateGlobalSession: MvpSharedProps["onUpdateGlobalSession"] = async (
    projectId,
    sessionId,
    status,
  ) => {
    if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
      setLocalDemoGlobalProjects((projects) =>
        projects.map((project) =>
          project.id !== projectId
            ? project
            : {
                ...project,
                sessions: (project.sessions || []).map((session) =>
                  session.id === sessionId ? { ...session, status } : session,
                ),
              },
        ),
      );
      setActionSuccess(true);
      setActionMessage("Simulation locale : état de la séance mis à jour.");
      return true;
    }
    return Boolean(
      await runAction(
        `/api/v1/global-projects/${projectId}/sessions/${sessionId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ status }),
        },
        "État de la séance mis à jour.",
      ),
    );
  };
  const saveGlobalSessionReport: MvpSharedProps["onSaveGlobalSessionReport"] =
    async (projectId, sessionId, report, status) => {
      if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
        const updatedAt = new Date().toISOString();
        setLocalDemoGlobalProjects((projects) =>
          projects.map((project) =>
            project.id !== projectId
              ? project
              : {
                  ...project,
                  sessions: (project.sessions || []).map((session) =>
                    session.id !== sessionId
                      ? session
                      : {
                          ...session,
                          report:
                            status === "validated" ? session.report : report,
                          reportStatus: status,
                          reportAuthorId:
                            status === "validated"
                              ? session.reportAuthorId
                              : currentUser!.id,
                          reportSubmittedAt:
                            status === "submitted"
                              ? updatedAt
                              : session.reportSubmittedAt,
                          reportValidatedBy:
                            status === "validated"
                              ? currentUser!.id
                              : undefined,
                          reportValidatedAt:
                            status === "validated" ? updatedAt : undefined,
                        },
                  ),
                },
          ),
        );
        setActionSuccess(true);
        setActionMessage(
          status === "validated"
            ? "Simulation locale : procès-verbal validé."
            : "Simulation locale : compte rendu enregistré.",
        );
        return true;
      }
      return Boolean(
        await runAction(
          `/api/v1/global-projects/${projectId}/sessions/${sessionId}/report`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ report, status }),
          },
          status === "validated"
            ? "Procès-verbal validé."
            : status === "submitted"
              ? "Procès-verbal envoyé pour validation."
              : "Brouillon enregistré.",
        ),
      );
    };
  const uploadGlobalSessionDocument: MvpSharedProps["onUploadGlobalSessionDocument"] =
    async (projectId, sessionId, file) => {
      if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
        const document: GlobalProjectSessionDocument = {
          id: createLocalSimulationId("SIM-GSESSION-DOC"),
          originalName: file.name,
          mimeType: file.type || "application/octet-stream",
          sizeBytes: file.size,
          uploadedBy: currentUser!.name,
          createdAt: new Date().toISOString(),
          downloadUrl: URL.createObjectURL(file),
        };
        setLocalDemoGlobalProjects((projects) =>
          projects.map((project) =>
            project.id !== projectId
              ? project
              : {
                  ...project,
                  sessions: (project.sessions || []).map((session) =>
                    session.id === sessionId
                      ? {
                          ...session,
                          documents: [...(session.documents || []), document],
                        }
                      : session,
                  ),
                },
          ),
        );
        setActionSuccess(true);
        setActionMessage("Simulation locale : document ajouté à la séance.");
        return true;
      }
      const form = new FormData();
      form.set("file", file);
      return Boolean(
        await runAction(
          `/api/v1/global-projects/${projectId}/sessions/${sessionId}/documents`,
          { method: "POST", body: form },
          "Document ajouté à la séance.",
        ),
      );
    };
  const createGlobalTimeEntry: MvpSharedProps["onCreateGlobalTimeEntry"] =
    async (projectId, values) => {
      if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
        setLocalDemoGlobalProjects((projects) =>
          projects.map((project) =>
            project.id !== projectId
              ? project
              : {
                  ...project,
                  timeEntries: [
                    ...(project.timeEntries || []),
                    {
                      id: `SIM-GTIME-${Date.now()}`,
                      ...values,
                      personId: localPreviewUserId || currentUser!.id,
                      personName: currentUser!.name,
                      minutes: values.minutes,
                      startedAt: values.startedAt,
                      endedAt: values.endedAt,
                    },
                  ],
                },
          ),
        );
        return true;
      }
      return Boolean(
        await runAction(
          `/api/v1/global-projects/${projectId}/time-entries`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(values),
          },
          "Temps de travail enregistré.",
        ),
      );
    };
  const updateGlobalOverviewPreference: MvpSharedProps["onUpdateGlobalOverviewPreference"] =
    async (projectId, widgetOrder) => {
      if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
        setLocalDemoGlobalProjects((projects) =>
          projects.map((project) =>
            project.id !== projectId
              ? project
              : { ...project, overviewPreference: widgetOrder },
          ),
        );
        return true;
      }
      return Boolean(
        await runAction(
          `/api/v1/global-projects/${projectId}/overview-preferences`,
          {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ widgetOrder }),
          },
          "Vue d’ensemble personnalisée.",
        ),
      );
    };
  const addGlobalTaskComment: MvpSharedProps["onAddGlobalTaskComment"] = async (
    projectId,
    taskId,
    comment,
  ) => {
    if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
      setLocalDemoGlobalProjects((projects) =>
        projects.map((project) =>
          project.id !== projectId
            ? project
            : {
                ...project,
                tasks: project.tasks.map((task) =>
                  task.id === taskId
                    ? {
                        ...task,
                        activity: [
                          ...task.activity,
                          {
                            id: `SIM-GEVENT-${Date.now()}`,
                            eventType: "comment",
                            summary: comment,
                            actorName: currentUser!.name,
                            createdAt: new Date().toISOString(),
                          },
                        ],
                      }
                    : task,
                ),
              },
        ),
      );
      setActionSuccess(true);
      setActionMessage(
        "Simulation locale : commentaire ajouté sans écriture dans la base.",
      );
      return true;
    }
    return Boolean(
      await runAction(
        `/api/v1/global-projects/${projectId}/tasks/${taskId}/activity`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ comment }),
        },
        "Commentaire ajouté au projet.",
      ),
    );
  };
  const uploadGlobalTaskDocument: MvpSharedProps["onUploadGlobalTaskDocument"] =
    async (projectId, taskId, file) => {
      if (canUseLocalEditor && projectId.startsWith("SIM-GLOBAL-")) {
        setLocalDemoGlobalProjects((projects) =>
          projects.map((project) =>
            project.id !== projectId
              ? project
              : {
                  ...project,
                  tasks: project.tasks.map((task) =>
                    task.id === taskId
                      ? {
                          ...task,
                          documents: [
                            ...task.documents,
                            {
                              id: `SIM-GDOC-${Date.now()}`,
                              originalName: file.name,
                              mimeType: file.type,
                              sizeBytes: file.size,
                              uploadedBy: currentUser!.name,
                              createdAt: new Date().toISOString(),
                              downloadUrl: "",
                            },
                          ],
                          activity: [
                            ...task.activity,
                            {
                              id: `SIM-GEVENT-${Date.now()}`,
                              eventType: "document",
                              summary: `Document ajouté : ${file.name}`,
                              actorName: currentUser!.name,
                              createdAt: new Date().toISOString(),
                            },
                          ],
                        }
                      : task,
                  ),
                },
          ),
        );
        setActionSuccess(true);
        setActionMessage(
          "Simulation locale : document ajouté sans écriture dans la base.",
        );
        return true;
      }
      const form = new FormData();
      form.set("file", file);
      return Boolean(
        await runAction(
          `/api/v1/global-projects/${projectId}/tasks/${taskId}/documents`,
          { method: "POST", body: form },
          "Document ajouté à la tâche et au projet.",
        ),
      );
    };
  const consumeRequestedGlobalProject = useCallback(
    () => setRequestedGlobalProjectId(null),
    [],
  );
  const logout = async () => {
    await fetch("/api/v1/auth/logout", { method: "POST" });
    window.history.replaceState(
      { eurekaAuth: true },
      "",
      `${window.location.pathname}${window.location.search}`,
    );
    setCurrentUser(null);
    setActiveState("Accueil");
    setAccessStatus("anonymous");
    setAccountOpen(false);
    setAccountPanel(null);
  };
  const visible = useMemo(
    () =>
      projects.filter((p) =>
        `${p.id} ${p.title} ${p.client}`
          .toLowerCase()
          .includes(query.toLowerCase()),
      ),
    [query],
  );
  const saveSettings = () => {
    localStorage.setItem(
      "eureka-metier-settings",
      JSON.stringify({ name, accent }),
    );
    setMetier(name);
    setSaved(true);
    setTimeout(() => {
      setSaved(false);
      setSettingsOpen(false);
    }, 650);
  };
  const createQuote: MvpSharedProps["onCreateQuote"] = (quote) => {
    if (localProjectSimulation && previewRole === "Mandataire") {
      setActionMessage(
        "Simulation : la demande n’est pas enregistrée en base.",
      );
      return;
    }
    if (!currentUser || currentUser.role !== "Mandataire") return;
    const form = new FormData();
    form.set("tradeId", currentUser.tradeId);
    form.set("personalNumber", quote.mandataireNumber);
    form.set("projectName", quote.projectName);
    if (quote.requestFile.sourceFile)
      form.set("file", quote.requestFile.sourceFile);
    void runAction("/api/v1/quote-requests", { method: "POST", body: form });
  };
  const transmitQuote: MvpSharedProps["onTransmitQuote"] = (id, values) => {
    const selected = quotes.find((quote) => quote.id === id);
    if (!selected) return;
    const form = new FormData();
    form.set("requestId", selected.internalNumber);
    form.set("projectClass", String(values.projectClass || "D"));
    form.set("requiredCredits", String(values.credits || 0));
    form.set(
      "amountCents",
      String(Math.round(Number(values.price || 0) * 100)),
    );
    form.set("eurekaNumber", String(values.eurekaQuoteNumber || ""));
    form.set("projectName", String(values.eurekaProjectName || ""));
    if (values.eurekaFile?.sourceFile)
      form.set("file", values.eurekaFile.sourceFile);
    void runAction("/api/v1/quotes", { method: "POST", body: form });
  };
  const acceptQuote: MvpSharedProps["onAcceptQuote"] = async (id) => {
    const quote = quotes.find((item) => item.id === id);
    if (
      !quote?.eurekaProjectName ||
      !quote.projectClass ||
      quote.credits === undefined ||
      quote.price === undefined
    )
      return false;
    return Boolean(
      await runAction(`/api/v1/quotes/${id}/accept`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
    );
  };
  const confirmQuotePayment: MvpSharedProps["onConfirmQuotePayment"] = async (
    id,
    payerName,
    paymentMethod,
  ) =>
    Boolean(
      await runAction(
        `/api/v1/quotes/${id}/payment`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ payerName, paymentMethod }),
        },
        "Paiement simulé validé et mission publiée.",
      ),
    );
  const quoteDecision: MvpSharedProps["onQuoteDecision"] = (
    id,
    decision,
    message,
  ) => {
    void runAction(`/api/v1/quotes/${id}/${decision}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message }),
    });
  };
  const createFolder: MvpSharedProps["onCreateFolder"] = (
    audience,
    folderName,
  ) => {
    if (localProjectSimulation) {
      const folder: SharedFolder = {
        id: `SIM-DOSSIER-${localDemoFreelanceFolders.length + localDemoMandataireFolders.length + 1}`,
        name: folderName,
        documents: [],
      };
      if (audience === "freelance")
        setLocalDemoFreelanceFolders((items) => [...items, folder]);
      else setLocalDemoMandataireFolders((items) => [...items, folder]);
      return;
    }
    if (!currentUser) return;
    void runAction("/api/v1/share-folders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        tradeId: currentUser.tradeId,
        audience,
        name: folderName,
      }),
    });
  };
  const addSharedFile: MvpSharedProps["onAddSharedFile"] = (
    audience,
    folderId,
    file,
  ) => {
    if (localProjectSimulation) {
      const setFolders =
        audience === "freelance"
          ? setLocalDemoFreelanceFolders
          : setLocalDemoMandataireFolders;
      setFolders((items) =>
        items.map((folder) =>
          folder.id === folderId
            ? {
                ...folder,
                documents: [
                  ...folder.documents,
                  { ...file, id: `SIM-DOC-${Date.now()}` },
                ],
              }
            : folder,
        ),
      );
      return;
    }
    if (!currentUser || !file.sourceFile) return;
    const form = new FormData();
    form.set("tradeId", currentUser.tradeId);
    form.set("shareFolderId", folderId);
    form.set(
      "area",
      audience === "freelance" ? "partage_freelance" : "partage_mandataire",
    );
    form.set(
      "visibility",
      audience === "freelance" ? "trade_freelance" : "trade_mandataire",
    );
    form.set("file", file.sourceFile);
    void runAction("/api/v1/documents", { method: "POST", body: form });
  };
  const updateFreelancer = (next: FreelancerState) => {
    if (localProjectSimulation) {
      setLocalDemoFreelancer(next);
      return;
    }
    const target = users.find(
      (user) => user.name === next.name && user.role === "Freelance",
    );
    if (!target?.membershipId) return;
    void runAction(`/api/v1/members/${target.membershipId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        projectClass: next.projectClass,
        credits: next.credits,
        rating: next.note,
      }),
    });
  };
  const createTrade: MvpSharedProps["onCreateTrade"] = (tradeName) => {
    void runAction("/api/v1/trades", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: tradeName }),
    });
  };
  const createAdminAccount: MvpSharedProps["onCreateAdminAccount"] = async (
    values,
  ) => {
    if (localDevelopment)
      return {
        error:
          "La création est désactivée en local pour protéger les données en ligne.",
      };
    try {
      const response = await fetch("/api/v1/admin-accounts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(values),
      });
      const result = await response.json();
      if (!response.ok)
        return { error: result.error || "Création du compte impossible." };
      await loadSession();
      return { email: result.email };
    } catch (error) {
      return {
        error:
          error instanceof Error
            ? error.message
            : "Création du compte impossible.",
      };
    }
  };
  const inviteAdmin: MvpSharedProps["onInviteAdmin"] = (values) => {
    void (async () => {
      const result = await runAction("/api/v1/admin-invitations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(values),
      });
      if (result?.invitationCode)
        window.alert(
          `Code d’invitation : ${result.invitationCode}\nTransmettez-le au responsable avec son adresse e-mail.`,
        );
    })();
  };
  const decideAdminInvitation: MvpSharedProps["onDecideAdminInvitation"] = (
    id,
    decision,
    userId,
  ) => {
    void runAction(`/api/v1/admin-invitations/${id}/decision`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision, userId }),
    });
  };
  const deleteAdminInvitation: MvpSharedProps["onDeleteAdminInvitation"] = (
    id,
  ) => {
    void runAction(
      `/api/v1/admin-invitations/${id}`,
      { method: "DELETE" },
      "Invitation supprimée avec succès.",
    );
  };
  const assignAdmin: MvpSharedProps["onAssignAdmin"] = (userId, tradeId) => {
    void runAction(
      `/api/v1/users/${userId}/admin-trade`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tradeId }),
      },
      "Admin métier nommé avec succès.",
    );
  };
  const createMember: MvpSharedProps["onCreateMember"] = (values) => {
    void (async () => {
      const result = await runAction(
        "/api/v1/member-accounts",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(values),
        },
        "Compte créé avec succès.",
      );
      if (result?.eurekaEmail)
        window.alert(
          `Identifiant Eurêka créé : ${result.eurekaEmail}\nConservez-le avec le mot de passe initial.`,
        );
    })();
  };
  const updateUserStatus: MvpSharedProps["onUserStatus"] = (userId, status) => {
    void runAction(`/api/v1/users/${userId}/status`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    });
  };
  const deleteUser: MvpSharedProps["onDeleteUser"] = (userId) => {
    void runAction(
      `/api/v1/users/${userId}`,
      { method: "DELETE" },
      "Utilisateur supprimé avec succès.",
    );
  };
  const changeMemberAccess: MvpSharedProps["onMemberAccess"] = async (
    membershipId,
    status,
    durationDays,
  ) => {
    if (localProjectSimulation && membershipId.startsWith("SIM-MEM-")) {
      setLocalDemoMemberAccess((current) => ({
        ...current,
        [membershipId]: {
          status,
          suspendedUntil:
            status === "suspended" && durationDays
              ? new Date(Date.now() + durationDays * 86_400_000).toISOString()
              : undefined,
        },
      }));
      setActionSuccess(true);
      setActionMessage(
        "Modification effectuée dans la simulation locale uniquement.",
      );
      return { ok: true };
    }
    if (localDevelopment)
      return {
        ok: false,
        error:
          "L’application locale est en lecture seule : aucune modification n’a été enregistrée.",
      };
    try {
      const response = await fetch(
        `/api/v1/members/${encodeURIComponent(membershipId)}/access`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            status,
            ...(durationDays ? { durationDays } : {}),
          }),
        },
      );
      const result = await response.json();
      if (!response.ok)
        return {
          ok: false,
          error:
            typeof result.error === "string"
              ? result.error
              : "Modification impossible.",
        };
      await loadSession();
      setActionSuccess(true);
      setActionMessage(
        status === "archived"
          ? "Accès au métier retiré."
          : status === "active"
            ? "Accès au métier réactivé."
            : "Accès au métier suspendu.",
      );
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof Error ? error.message : "Modification impossible.",
      };
    }
  };
  const deleteTrade: MvpSharedProps["onDeleteTrade"] = (tradeId) => {
    void runAction(
      `/api/v1/trades/${tradeId}`,
      { method: "DELETE" },
      "Métier supprimé avec succès.",
    );
  };
  const applyToMission = (projectId: string, freelancerId: string) => {
    if (localProjectSimulation && projectId === localDemoProjectId) {
      setLocalDemoApplications((items) =>
        items.some(
          (item) =>
            item.projectId === projectId && item.freelancerId === freelancerId,
        )
          ? items
          : [
              ...items,
              {
                id: "SIM-CANDIDATURE-001",
                projectId,
                freelancerId,
                tradeId: localDemoTradeId,
              },
            ],
      );
      return;
    }
    const project = acceptedProjects.find((item) => item.id === projectId);
    const applicant = users.find(
      (user) => user.id === freelancerId && user.role === "Freelance",
    );
    if (
      !project ||
      !applicant ||
      project.tradeId !== applicant.tradeId ||
      !["À attribuer", "Publié"].includes(project.status) ||
      project.freelancerId
    )
      return;
    void runAction(`/api/v1/missions/${projectId}/applications`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
  };
  const selectFreelancer = (projectId: string, freelancerId: string) => {
    if (localProjectSimulation && projectId === localDemoProjectId) {
      setLocalDemoProject((project) => ({
        ...project,
        freelancerId,
        status: "En cours",
      }));
      return;
    }
    const project = acceptedProjects.find((item) => item.id === projectId);
    const applicant = applications.find(
      (item) =>
        item.projectId === projectId && item.freelancerId === freelancerId,
    );
    const freelancerUser = users.find(
      (user) => user.id === freelancerId && user.role === "Freelance",
    );
    if (
      !project ||
      !applicant ||
      !freelancerUser ||
      project.tradeId !== freelancerUser.tradeId ||
      project.mandataireId !== currentUser?.id
    )
      return;
    void runAction(`/api/v1/missions/${projectId}/assign`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ applicationId: applicant.id }),
    });
  };
  const projectAction: MvpSharedProps["onProjectAction"] = (
    projectId,
    action,
    values,
  ) => {
    if (localProjectSimulation && projectId === localDemoProjectId) {
      const status =
        action === "request-validation" || action === "resubmit"
          ? "En validation"
          : action === "correction"
            ? "Corrections demandées"
            : "Clôturé";
      setLocalDemoProject((project) => ({ ...project, status }));
      return;
    }
    void runAction(`/api/v1/projects/${projectId}/${action}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(values || {}),
    });
  };
  const createMembershipRequest: MvpSharedProps["onCreateMembershipRequest"] = (
    request,
  ) => {
    void runAction("/api/v1/membership-requests", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        tradeId: request.tradeId,
        role: request.requestedRole.toLowerCase(),
      }),
    });
  };
  const confirmMembership = (id: string) => {
    void runAction(`/api/v1/membership-requests/${id}/decision`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision: "accepted" }),
    });
  };
  const decideMembership = (
    id: string,
    decision: "accepted" | "rejected" | "needs_information",
  ) => {
    void runAction(`/api/v1/membership-requests/${id}/decision`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision }),
    });
  };
  const updateInvoice = (id: string, status: string) => {
    if (localProjectSimulation && id.startsWith("SIM-FACTURE-")) {
      setLocalDemoInvoices((items) =>
        items.map((invoice) =>
          invoice.id === id ? { ...invoice, status } : invoice,
        ),
      );
      return;
    }
    void runAction(`/api/v1/invoices/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    });
  };
  const saveTradeSetting = (key: string, value: string, submit: boolean) => {
    if (!currentUser) return;
    void runAction("/api/v1/trade-settings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        tradeId: currentUser.tradeId,
        key,
        value,
        submit,
      }),
    });
  };
  const validateTradeSetting = (id: string) => {
    void runAction(`/api/v1/trade-settings/${id}/validate`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
  };
  const addMilestone = (projectId: string, title: string, dueAt?: string) => {
    if (localProjectSimulation && projectId === localDemoProjectId) {
      setLocalDemoMilestones((items) => [
        ...items,
        {
          id: `SIM-JALON-${Date.now()}`,
          projectId,
          title,
          dueAt,
          status: "planned",
        },
      ]);
      return;
    }
    void runAction(`/api/v1/projects/${projectId}/milestones`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title, dueAt }),
    });
  };
  const milestoneStatus = (id: string, status: string) => {
    if (localProjectSimulation && id.startsWith("SIM-JALON-")) {
      setLocalDemoMilestones((items) =>
        items.map((item) => (item.id === id ? { ...item, status } : item)),
      );
      return;
    }
    void runAction(`/api/v1/milestones/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    });
  };
  if (!currentUser)
    return (
      <ProductionAccessScreen
        status={accessStatus === "ready" ? "error" : accessStatus}
        identity={identity}
        trades={trades}
        pendingInfo={pendingInfo}
        error={actionMessage}
        onRefresh={(summary) => loadSession(summary)}
      />
    );
  const viewedUser = localProjectSimulation
    ? role === "Admin métier"
      ? {
          id: localDemoAdminId,
          name: "Alex Martin",
          role: "Admin métier" as const,
          tradeId: localDemoTradeId,
          tradeName: "R&D Horlogerie — Simulation",
          status: "active",
        }
      : role === "Mandataire"
        ? {
            id: localDemoMandataireId,
            name: "Sophie Laurent",
            role: "Mandataire" as const,
            tradeId: localDemoTradeId,
            tradeName: "R&D Horlogerie — Simulation",
            status: "active",
          }
        : {
            id: localDemoFreelancerId,
            name: localDemoFreelancer.name,
            role: "Freelance" as const,
            tradeId: localDemoTradeId,
            tradeName: "R&D Horlogerie — Simulation",
            status: "active",
            projectClass: localDemoFreelancer.projectClass,
            credits: localDemoFreelancer.credits,
            note: localDemoFreelancer.note,
          }
    : canUseLocalEditor && previewRole
      ? { ...currentUser, role: previewRole }
      : currentUser;
  const personalGlobalNotes = [
    ...(localProjectSimulation ? [] : globalNotes),
    ...localDemoGlobalNotes,
    ...localDemoGlobalProjects.flatMap((project) => project.notes || []),
  ].filter((note) => note.authorUserId === viewedUser.id);
  const shared: MvpSharedProps = {
    quotes,
    onCreateQuote: createQuote,
    onTransmitQuote: transmitQuote,
    onAcceptQuote: acceptQuote,
    onConfirmQuotePayment: confirmQuotePayment,
    onQuoteDecision: quoteDecision,
    acceptedProjects,
    globalProjects,
    globalNotes: personalGlobalNotes,
    globalTypography,
    onCreateGlobalProject: createGlobalProject,
    onCreateGlobalExample: createGlobalExample,
    onInviteGlobalExampleParticipants: inviteGlobalExampleParticipants,
    onSaveGlobalSpecification: saveGlobalSpecification,
    onSetGlobalSpecificationLock: setGlobalSpecificationLock,
    onUpdateGlobalTypography: updateGlobalTypography,
    onCreateGlobalNote: createGlobalNote,
    onAcceptGlobalProject: acceptGlobalProject,
    onCreateGlobalMilestone: createGlobalMilestone,
    onCreateGlobalTask: createGlobalTask,
    onCreateGlobalTaskSubject: createGlobalTaskSubject,
    onClaimGlobalTask: claimGlobalTask,
    onUpdateGlobalTask: updateGlobalTask,
    onDeleteGlobalTask: deleteGlobalTask,
    onMoveGlobalTask: moveGlobalTask,
    onMoveGlobalTaskSubject: moveGlobalTaskSubject,
    onDeleteGlobalTaskSubject: deleteGlobalTaskSubject,
    onMoveGlobalNote: moveGlobalNote,
    onDeleteGlobalNote: deleteGlobalNote,
    onCreateGlobalFolder: createGlobalFolder,
    onRenameGlobalFolder: renameGlobalFolder,
    onDeleteGlobalFolder: deleteGlobalFolder,
    onUploadGlobalDocument: uploadGlobalDocument,
    onMoveGlobalDocument: moveGlobalDocument,
    onDeleteGlobalDocument: deleteGlobalDocument,
    onUpdateGlobalNote: updateGlobalNote,
    onUpdateGlobalPermissions: updateGlobalPermissions,
    onCreateGlobalSession: createGlobalSession,
    onUpdateGlobalSession: updateGlobalSession,
    onSaveGlobalSessionReport: saveGlobalSessionReport,
    onUploadGlobalSessionDocument: uploadGlobalSessionDocument,
    onCreateGlobalTimeEntry: createGlobalTimeEntry,
    onUpdateGlobalOverviewPreference: updateGlobalOverviewPreference,
    onAddGlobalTaskComment: addGlobalTaskComment,
    onUploadGlobalTaskDocument: uploadGlobalTaskDocument,
    freelancer,
    onUpdateFreelancer: updateFreelancer,
    freelanceFolders,
    mandataireFolders,
    onCreateFolder: createFolder,
    onAddSharedFile: addSharedFile,
    currentUser: viewedUser,
    trades,
    users,
    applications,
    membershipRequests,
    adminInvitations,
    invoices,
    onInvoiceStatus: updateInvoice,
    tradeSettings,
    onSaveTradeSetting: saveTradeSetting,
    onValidateTradeSetting: validateTradeSetting,
    milestones,
    onAddMilestone: addMilestone,
    onMilestoneStatus: milestoneStatus,
    onCreateTrade: createTrade,
    onCreateAdminAccount: createAdminAccount,
    onInviteAdmin: inviteAdmin,
    onDecideAdminInvitation: decideAdminInvitation,
    onDeleteAdminInvitation: deleteAdminInvitation,
    onAssignAdmin: assignAdmin,
    onCreateMember: createMember,
    onUserStatus: updateUserStatus,
    onDeleteUser: deleteUser,
    onMemberAccess: changeMemberAccess,
    onDeleteTrade: deleteTrade,
    onApplyToMission: applyToMission,
    onSelectFreelancer: selectFreelancer,
    onProjectAction: projectAction,
    onCreateMembershipRequest: createMembershipRequest,
    onConfirmMembership: confirmMembership,
    onDecideMembership: decideMembership,
  };
  if (localProjectSimulation) {
    const simulatedFile: SharedFile = {
      id: "SIM-DOC-TRADE",
      name: "Guide métier",
      description: "Document de démonstration",
      fileName: "guide-metier.pdf",
      url: "",
    };
    const simulatedTrade: PlatformTrade = {
      id: localDemoTradeId,
      name: "R&D Horlogerie — Simulation",
      adminName: "Alex Martin",
      adhesionDocument: simulatedFile,
    };
    const simulatedUsers: PlatformUser[] = [
      {
        id: localDemoAdminId,
        name: "Alex Martin",
        role: "Admin métier",
        tradeId: localDemoTradeId,
        tradeName: simulatedTrade.name,
        status: "active",
      },
      {
        id: localDemoMandataireId,
        membershipId: "SIM-MEM-MANDATAIRE",
        name: "Sophie Laurent",
        role: "Mandataire",
        tradeId: localDemoTradeId,
        tradeName: simulatedTrade.name,
        status: "active",
      },
      {
        id: localDemoFreelancerId,
        membershipId: "SIM-MEM-FREELANCE",
        name: localDemoFreelancer.name,
        role: "Freelance",
        tradeId: localDemoTradeId,
        tradeName: simulatedTrade.name,
        status: "active",
        projectClass: localDemoFreelancer.projectClass,
        credits: localDemoFreelancer.credits,
        note: localDemoFreelancer.note,
      },
    ];
    shared.trades = [simulatedTrade];
    shared.users = simulatedUsers
      .map((user) => {
        const access = user.membershipId
          ? localDemoMemberAccess[user.membershipId]
          : undefined;
        return {
          ...user,
          membershipStatus: access?.status,
          suspendedUntil: access?.suspendedUntil,
        };
      })
      .filter((user) => user.membershipStatus !== "archived");
    shared.quotes = [];
    shared.acceptedProjects = [localDemoProject];
    shared.applications = localDemoApplications;
    shared.membershipRequests = [];
    shared.adminInvitations = [];
    shared.milestones = localDemoMilestones;
    shared.invoices = localDemoInvoices;
    shared.tradeSettings = [];
    shared.freelancer = localDemoFreelancer;
    shared.freelanceFolders = localDemoFreelanceFolders;
    shared.mandataireFolders = localDemoMandataireFolders;
  }
  if (canUseLocalEditor && !localProjectSimulation)
    shared.users = [
      ...shared.users.filter(
        (user) =>
          !simulatedGlobalUsers.some((simulated) => simulated.id === user.id),
      ),
      ...simulatedGlobalUsers,
    ];
  if (canUseLocalEditor) {
    const simulatedProjects = localDemoGlobalProjects.map((project) => {
      const participants = project.participants.map((person) =>
        person.userId === localDemoGlobalAdminId
          ? { ...person, userId: currentUser!.id, name: currentUser!.name }
          : person,
      );
      return {
        ...project,
        createdBy:
          project.createdBy === localDemoGlobalAdminId
            ? currentUser!.id
            : project.createdBy,
        creatorName:
          project.createdBy === localDemoGlobalAdminId
            ? currentUser!.name
            : project.creatorName,
        participants,
        myStatus:
          participants.find((person) => person.userId === localPreviewUserId)
            ?.status || null,
      };
    });
    const projectsWithLocalSessions = globalProjects
      .filter((project) => !project.id.startsWith("SIM-GLOBAL-"))
      .map((project) => ({
        ...project,
        sessions: [
          ...(project.sessions || []),
          ...(localEditorSessionOverrides[project.id] || []),
        ],
      }));
    shared.globalProjects = [
      ...projectsWithLocalSessions,
      ...simulatedProjects,
    ];
  }
  const visibleNotifications = notifications;
  const openNotification = async (item: (typeof notifications)[number]) => {
    if (!item.read_at) {
      if (localDevelopment)
        setNotificationError(
          "La lecture ne peut pas être enregistrée en mode local : les données en ligne sont protégées.",
        );
      else
        try {
          const response = await fetch(`/api/v1/notifications/${item.id}`, {
            method: "PATCH",
          });
          const data = await response.json();
          if (!response.ok)
            throw new Error(
              data.error || "Impossible de marquer la notification comme lue.",
            );
          setNotifications((current) =>
            current.map((notification) =>
              notification.id === item.id
                ? { ...notification, read_at: new Date().toISOString() }
                : notification,
            ),
          );
          setNotificationError("");
        } catch (error) {
          setNotificationError(
            error instanceof Error
              ? error.message
              : "Impossible de marquer la notification comme lue.",
          );
        }
    }
    const projectId = item.target_path?.match(
      /^\/global-projects\/([^/]+)$/,
    )?.[1];
    if (projectId) {
      setRequestedGlobalProjectId(projectId);
      setActive("Projets");
    } else if (item.target_path?.startsWith("/projets/")) setActive("Projets");
    else if (item.target_path?.startsWith("/demandes-adhesion/"))
      setActive("Demandes d’adhésion");
    else if (item.target_path?.startsWith("/demandes-de-devis/"))
      setActive("Demandes de devis");
    else if (item.target_path?.startsWith("/devis/")) setActive("Devis");
    else if (item.target_path?.startsWith("/postulations/"))
      setActive("Postulations");
    else if (
      item.target_path?.startsWith("/missions/") ||
      item.target_path === "/tableau-de-missions"
    )
      setActive("Tableau de missions");
    setNoticeOpen(false);
  };
  return (
    <main
      className="app-shell"
      style={{ "--accent": accent } as React.CSSProperties}
    >
      {canUseLocalEditor && (
        <section className="local-editor-bar" aria-label="Mode édition local">
          <div className="local-editor-status">
            <strong data-gui-copy="copy1094">
              <GuiCopy id="copy1094.0" />
            </strong>
            <span data-gui-copy="copy1095">
              {localProjectSimulation ? (
                <GuiCopy id="copy1095.0" />
              ) : (
                <GuiCopy id="copy1095.1" />
              )}
            </span>
          </div>
          <label data-gui-copy="copy1368">
            <GuiCopy id="copy1368.0" />
            <select
              value={previewRole || currentUser.role}
              onChange={(event) => {
                const nextRole = event.target.value as
                  | "Admin Eurêka"
                  | "Admin métier"
                  | "Mandataire"
                  | "Freelance";
                setPreviewRole(nextRole);
                localStorage.setItem("eureka-local-preview-role", nextRole);
                setActive("Accueil");
              }}
            >
              <option>Admin Eurêka</option>
              <option>Admin métier</option>
              <option>Mandataire</option>
              <option>Freelance</option>
            </select>
          </label>
          <button
            data-gui-copy="copy1096"
            type="button"
            onClick={() => {
              setActive("Accueil");
              setLocalEditorMode(false);
            }}
          >
            <GuiCopy id="copy1096.0" />
          </button>
        </section>
      )}
      {localDevelopment &&
        !localEditorMode &&
        currentUser.role === "Admin Eurêka" && (
          <button
            data-gui-copy="copy1097"
            className="local-editor-entry"
            type="button"
            onClick={() => {
              setActive("Accueil");
              setLocalEditorMode(true);
            }}
          >
            <GuiCopy id="copy1097.0" />
          </button>
        )}
      <aside className="sidebar">
        <div className="brand">
          <div data-gui-copy="copy1098" className="brand-mark">
            <GuiCopy id="copy1098.0" />
          </div>
          <div>
            <strong data-gui-copy="copy1099">
              <GuiCopy id="copy1099.0" />
            </strong>
            <span data-gui-copy="copy1100">
              <GuiCopy id="copy1100.0" />
            </span>
          </div>
        </div>
        <nav>
          {currentNav.map(([label, icon]) => (
            <button
              key={label}
              data-gui-copy-key={navCopyIds[label]}
              className={active === label ? "active" : ""}
              onClick={() => setActive(label)}
            >
              <span>{icon}</span>
              {navCopyIds[label] ? <GuiCopy id={navCopyIds[label]} /> : label}
              {label === "Projets" && <em>{role === "Mandataire" ? 4 : 18}</em>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <LegalLinks />
        </div>
      </aside>
      <section className="content">
        <div className="content-account-slot">
          <button
            className="account-trigger"
            onClick={() => setAccountOpen((open) => !open)}
            aria-expanded={accountOpen}
          >
            <i>
              {viewedUser.name
                .split(" ")
                .map((part) => part[0])
                .join("")
                .slice(0, 2)}
            </i>
            <span>
              <b>{viewedUser.name}</b>
              <small data-gui-copy="copy1101">
                <GuiCopy id="copy1101.0" />
              </small>
            </span>
            <em data-gui-copy="copy1102">
              <GuiCopy id="copy1102.0" />
            </em>
          </button>
          {accountOpen && (
            <section className="account-menu visible-account-menu">
              <div className="account-menu-head">
                <i>
                  {viewedUser.name
                    .split(" ")
                    .map((part) => part[0])
                    .join("")
                    .slice(0, 2)}
                </i>
                <span>
                  <b>{viewedUser.name}</b>
                  <small>
                    {role} · {viewedUser.tradeName}
                  </small>
                </span>
                <button
                  data-gui-copy="copy1103"
                  onClick={() => setAccountOpen(false)}
                >
                  <GuiCopy id="copy1103.0" />
                </button>
              </div>
              <button
                onClick={() => {
                  setAccountPanel("profil");
                  setAccountOpen(false);
                }}
              >
                <span data-gui-copy="copy1104">
                  <GuiCopy id="copy1104.0" />
                </span>
                <b data-gui-copy="copy1105">
                  {role === "Mandataire" ? (
                    <GuiCopy id="copy1105.0" />
                  ) : (
                    <GuiCopy id="copy1105.1" />
                  )}
                </b>
                <i data-gui-copy="copy1106">
                  <GuiCopy id="copy1106.0" />
                </i>
              </button>
              <button
                onClick={() => {
                  setAccountPanel("parametres");
                  setAccountOpen(false);
                }}
              >
                <span data-gui-copy="copy1107">
                  <GuiCopy id="copy1107.0" />
                </span>
                <b data-gui-copy="copy1108">
                  <GuiCopy id="copy1108.0" />
                </b>
                <i data-gui-copy="copy1109">
                  <GuiCopy id="copy1109.0" />
                </i>
              </button>
              <button
                onClick={() => {
                  setAccountPanel("securite");
                  setAccountOpen(false);
                }}
              >
                <span data-gui-copy="copy1110">
                  <GuiCopy id="copy1110.0" />
                </span>
                <b data-gui-copy="copy1111">
                  <GuiCopy id="copy1111.0" />
                </b>
                <i data-gui-copy="copy1112">
                  <GuiCopy id="copy1112.0" />
                </i>
              </button>
              <button className="account-logout" onClick={() => void logout()}>
                <span data-gui-copy="copy1113">
                  <GuiCopy id="copy1113.0" />
                </span>
                <b data-gui-copy="copy1114">
                  <GuiCopy id="copy1114.0" />
                </b>
              </button>
            </section>
          )}
        </div>
        <header>
          <div className="header-account-area">
            <button
              className="account-trigger"
              onClick={() => setAccountOpen((open) => !open)}
              aria-expanded={accountOpen}
            >
              <i>
                {viewedUser.name
                  .split(" ")
                  .map((part) => part[0])
                  .join("")
                  .slice(0, 2)}
              </i>
              <span>
                <b>{viewedUser.name}</b>
                <small>{role}</small>
              </span>
              <em data-gui-copy="copy1115">
                <GuiCopy id="copy1115.0" />
              </em>
            </button>
            {accountOpen && (
              <section className="account-menu">
                <div className="account-menu-head">
                  <i>
                    {viewedUser.name
                      .split(" ")
                      .map((part) => part[0])
                      .join("")
                      .slice(0, 2)}
                  </i>
                  <span>
                    <b>{viewedUser.name}</b>
                    <small>
                      {role} · {viewedUser.tradeName}
                    </small>
                  </span>
                  <button
                    data-gui-copy="copy1116"
                    onClick={() => setAccountOpen(false)}
                  >
                    <GuiCopy id="copy1116.0" />
                  </button>
                </div>
                <button
                  onClick={() => {
                    setAccountPanel("profil");
                    setAccountOpen(false);
                  }}
                >
                  <span data-gui-copy="copy1117">
                    <GuiCopy id="copy1117.0" />
                  </span>
                  <b data-gui-copy="copy1118">
                    {role === "Mandataire" ? (
                      <GuiCopy id="copy1118.0" />
                    ) : (
                      <GuiCopy id="copy1118.1" />
                    )}
                  </b>
                  <i data-gui-copy="copy1119">
                    <GuiCopy id="copy1119.0" />
                  </i>
                </button>
                <button
                  onClick={() => {
                    setAccountPanel("parametres");
                    setAccountOpen(false);
                  }}
                >
                  <span data-gui-copy="copy1120">
                    <GuiCopy id="copy1120.0" />
                  </span>
                  <b data-gui-copy="copy1121">
                    <GuiCopy id="copy1121.0" />
                  </b>
                  <i data-gui-copy="copy1122">
                    <GuiCopy id="copy1122.0" />
                  </i>
                </button>
                <button
                  onClick={() => {
                    setAccountPanel("securite");
                    setAccountOpen(false);
                  }}
                >
                  <span data-gui-copy="copy1123">
                    <GuiCopy id="copy1123.0" />
                  </span>
                  <b data-gui-copy="copy1124">
                    <GuiCopy id="copy1124.0" />
                  </b>
                  <i data-gui-copy="copy1125">
                    <GuiCopy id="copy1125.0" />
                  </i>
                </button>
                <button
                  className="account-logout"
                  onClick={() => void logout()}
                >
                  <span data-gui-copy="copy1126">
                    <GuiCopy id="copy1126.0" />
                  </span>
                  <b data-gui-copy="copy1127">
                    <GuiCopy id="copy1127.0" />
                  </b>
                </button>
              </section>
            )}
            <div className="header-page-title">
              <div className="eyebrow">EURÊKA GROUP · {role.toUpperCase()}</div>
              <h1>{active}</h1>
            </div>
          </div>
          <div className="header-actions">
            {role !== "Freelance" && (
              <label className="search">
                <span data-gui-copy="copy1128">
                  <GuiCopy id="copy1128.0" />
                </span>
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Rechercher…"
                />
              </label>
            )}
            <button
              className="round"
              onClick={() => setNoticeOpen(!noticeOpen)}
              aria-label="Notifications"
            >
              ♢
              {visibleNotifications.some((item) => !item.read_at) && (
                <b>
                  {visibleNotifications.filter((item) => !item.read_at).length}
                </b>
              )}
            </button>
            <button
              className="primary"
              onClick={() =>
                setActive(
                  role === "Freelance"
                    ? "Tableau de missions"
                    : role === "Mandataire"
                      ? "Demandes de devis"
                      : role === "Admin Eurêka"
                        ? "Métiers"
                        : "Projets",
                )
              }
            >
              {role === "Freelance"
                ? "Voir les missions"
                : role === "Mandataire"
                  ? "＋ Nouvelle demande"
                  : role === "Admin Eurêka"
                    ? "Voir les métiers"
                    : "Voir les projets"}
            </button>
          </div>
          {noticeOpen && (
            <div className="notifications">
              <b data-gui-copy="copy1129">
                <GuiCopy id="copy1129.0" />
              </b>
              {notificationError && <p role="alert">{notificationError}</p>}
              {visibleNotifications.length ? (
                visibleNotifications.slice(0, 8).map((item) => (
                  <button
                    key={item.id}
                    onClick={() => void openNotification(item)}
                  >
                    <b>
                      {item.title}
                      {!item.read_at ? " · Non lue" : ""}
                    </b>
                    <span>{item.message}</span>
                  </button>
                ))
              ) : (
                <p data-gui-copy="copy1130">
                  <GuiCopy id="copy1130.0" />
                </p>
              )}
            </div>
          )}
        </header>
        {actionMessage && (
          <div className="role-note">
            <b data-gui-copy="copy1131">
              {actionSuccess ? (
                <GuiCopy id="copy1131.0" />
              ) : (
                <GuiCopy id="copy1131.1" />
              )}
            </b>
            <span>{actionMessage}</span>
            <button
              data-gui-copy="copy1132"
              onClick={() => setActionMessage("")}
            >
              <GuiCopy id="copy1132.0" />
            </button>
          </div>
        )}
        {notificationError && active !== "Accueil" && (
          <div className="role-note" role="alert">
            <b data-gui-copy="copy1133">
              <GuiCopy id="copy1133.0" />
            </b>
            <span>{notificationError}</span>
            <button
              data-gui-copy="copy1134"
              onClick={() => setNotificationError("")}
            >
              <GuiCopy id="copy1134.0" />
            </button>
          </div>
        )}
        {accountPanel && (
          <div
            className="account-modal-backdrop"
            onMouseDown={() => setAccountPanel(null)}
          >
            <section
              className="account-modal"
              onMouseDown={(event) => event.stopPropagation()}
            >
              <button
                data-gui-copy="copy1135"
                className="account-modal-close"
                onClick={() => setAccountPanel(null)}
              >
                <GuiCopy id="copy1135.0" />
              </button>
              <span data-gui-copy="copy1136">
                <GuiCopy id="copy1136.0" />
              </span>
              <h2 data-gui-copy="copy1137">
                {accountPanel === "profil" ? (
                  role === "Mandataire" ? (
                    <GuiCopy id="copy1137.0" />
                  ) : (
                    <GuiCopy id="copy1137.1" />
                  )
                ) : accountPanel === "parametres" ? (
                  <GuiCopy id="copy1137.2" />
                ) : (
                  <GuiCopy id="copy1137.3" />
                )}
              </h2>
              {accountPanel === "profil" && (
                <div className="account-fields">
                  <label data-gui-copy="copy1369">
                    <GuiCopy id="copy1369.0" />
                    <input value={currentUser.name} readOnly />
                  </label>
                  <label data-gui-copy="copy1370">
                    <GuiCopy id="copy1370.0" />
                    <input value={role} readOnly />
                  </label>
                  <label data-gui-copy="copy1371">
                    <GuiCopy id="copy1371.0" />
                    <input value={currentUser.email || ""} readOnly />
                  </label>
                  <label data-gui-copy="copy1372">
                    <GuiCopy id="copy1372.0" />
                    <input value={currentUser.tradeName} readOnly />
                  </label>
                  <button
                    data-gui-copy="copy1138"
                    onClick={() => {
                      const next = window
                        .prompt("Nouveau nom :", currentUser.name)
                        ?.trim();
                      if (next)
                        void runAction("/api/v1/account/profile", {
                          method: "PATCH",
                          headers: { "content-type": "application/json" },
                          body: JSON.stringify({ name: next }),
                        });
                    }}
                  >
                    <GuiCopy id="copy1138.0" />
                  </button>
                  <small data-gui-copy="copy1139">
                    <GuiCopy id="copy1139.0" />
                  </small>
                </div>
              )}
              {accountPanel === "parametres" && (
                <div className="account-options">
                  <button
                    onClick={() =>
                      void runAction("/api/v1/account-requests", {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify({ kind: "data_export" }),
                      })
                    }
                  >
                    <span>
                      <b data-gui-copy="copy1140">
                        <GuiCopy id="copy1140.0" />
                      </b>
                      <small data-gui-copy="copy1141">
                        <GuiCopy id="copy1141.0" />
                      </small>
                    </span>
                    <i data-gui-copy="copy1142">
                      <GuiCopy id="copy1142.0" />
                    </i>
                  </button>
                  <button
                    onClick={() => {
                      if (
                        window.confirm(
                          "Transmettre une demande de désactivation du compte ?",
                        )
                      )
                        void runAction("/api/v1/account-requests", {
                          method: "POST",
                          headers: { "content-type": "application/json" },
                          body: JSON.stringify({
                            kind: "account_deactivation",
                          }),
                        });
                    }}
                  >
                    <span>
                      <b data-gui-copy="copy1143">
                        <GuiCopy id="copy1143.0" />
                      </b>
                      <small data-gui-copy="copy1144">
                        <GuiCopy id="copy1144.0" />
                      </small>
                    </span>
                    <i data-gui-copy="copy1145">
                      <GuiCopy id="copy1145.0" />
                    </i>
                  </button>
                </div>
              )}
              {accountPanel === "securite" && (
                <div className="account-options">
                  <button
                    onClick={() => {
                      const current =
                        window.prompt("Mot de passe actuel :") || "";
                      const next =
                        window.prompt(
                          "Nouveau mot de passe (10 caractères minimum, dont un chiffre) :",
                        ) || "";
                      if (current && next)
                        void runAction("/api/v1/account/password", {
                          method: "POST",
                          headers: { "content-type": "application/json" },
                          body: JSON.stringify({
                            currentPassword: current,
                            newPassword: next,
                          }),
                        });
                    }}
                  >
                    <span>
                      <b data-gui-copy="copy1146">
                        <GuiCopy id="copy1146.0" />
                      </b>
                      <small data-gui-copy="copy1147">
                        <GuiCopy id="copy1147.0" />
                      </small>
                    </span>
                    <i data-gui-copy="copy1148">
                      <GuiCopy id="copy1148.0" />
                    </i>
                  </button>
                  <button onClick={() => void logout()}>
                    <span>
                      <b data-gui-copy="copy1149">
                        <GuiCopy id="copy1149.0" />
                      </b>
                      <small data-gui-copy="copy1150">
                        <GuiCopy id="copy1150.0" />
                      </small>
                    </span>
                    <i data-gui-copy="copy1151">
                      <GuiCopy id="copy1151.0" />
                    </i>
                  </button>
                </div>
              )}
              <footer>
                <button
                  data-gui-copy="copy1152"
                  className="primary"
                  onClick={() => setAccountPanel(null)}
                >
                  <GuiCopy id="copy1152.0" />
                </button>
              </footer>
            </section>
          </div>
        )}
        {active === "Mes tâches" ? (
          <MyGlobalTasksBoard shared={shared} />
        ) : active === "Ma boîte à outils" ? (
          <MyToolbox shared={shared} readOnly={localDevelopment} />
        ) : role === "Admin Eurêka" ? (
          <AdminEurekaPortal
            active={active}
            onNavigate={setActive}
            shared={shared}
            requestedProjectId={requestedGlobalProjectId}
            onConsumeRequestedProject={consumeRequestedGlobalProject}
          />
        ) : role === "Admin métier" ? (
          <>
            <SectionPage
              active={active}
              onNavigate={setActive}
              shared={shared}
              adminQuickAccesses={adminQuickAccesses}
              setAdminQuickAccesses={setAdminQuickAccesses}
            />
            {active === "Projets" && (
              <GlobalProjectsBoard
                shared={shared}
                requestedProjectId={requestedGlobalProjectId}
                onConsumeRequestedProject={consumeRequestedGlobalProject}
              />
            )}
          </>
        ) : (
          <>
            <UserPortal
              key={role}
              role={role}
              active={active}
              onNavigate={setActive}
              shared={shared}
              quickAccesses={
                role === "Mandataire"
                  ? mandataireQuickAccesses
                  : freelanceQuickAccesses
              }
              setQuickAccesses={
                role === "Mandataire"
                  ? setMandataireQuickAccesses
                  : setFreelanceQuickAccesses
              }
            />
            {active === "Projets" && (
              <GlobalProjectsBoard
                shared={shared}
                requestedProjectId={requestedGlobalProjectId}
                onConsumeRequestedProject={consumeRequestedGlobalProject}
              />
            )}
          </>
        )}
        {active === "Accueil" && (
          <section className="freelance-quick-home home-notifications">
            <div>
              <span data-gui-copy="copy1153">
                <GuiCopy id="copy1153.0" />
              </span>
              <h3 data-gui-copy="copy1154">
                <GuiCopy id="copy1154.0" />
              </h3>
              <p data-gui-copy="copy1155">
                <GuiCopy id="copy1155.0" />
              </p>
            </div>
            {notificationError && <p role="alert">{notificationError}</p>}
            <div className="freelance-quick-grid">
              {visibleNotifications.length ? (
                visibleNotifications.map((item) => (
                  <div className="quick-card-wrap" key={item.id}>
                    <button
                      type="button"
                      onClick={() => void openNotification(item)}
                    >
                      <i data-gui-copy="copy1156">
                        <GuiCopy id="copy1156.0" />
                      </i>
                      <b>{item.title}</b>
                      <small>{item.message}</small>
                      <small data-gui-copy="copy1157">
                        {item.read_at ? (
                          <GuiCopy id="copy1157.0" />
                        ) : (
                          <GuiCopy id="copy1157.1" />
                        )}
                      </small>
                    </button>
                  </div>
                ))
              ) : (
                <p data-gui-copy="copy1158">
                  <GuiCopy id="copy1158.0" />
                </p>
              )}
            </div>
          </section>
        )}
        {false &&
          (active === "Accueil" ? (
            <>
              <div className="role-note">
                <b data-gui-copy="copy1159">
                  <GuiCopy id="copy1159.0" />
                </b>
                <span>
                  Cet espace gère uniquement les projets et les règles de{" "}
                  {metier}. L’admin général Eureka Group reste séparé et ne gère
                  aucun projet.
                </span>
              </div>
              <div className="metier-banner">
                <div className="movement">
                  <span></span>
                  <span></span>
                  <span></span>
                  <b data-gui-copy="copy1160">
                    <GuiCopy id="copy1160.0" />
                  </b>
                </div>
                <div>
                  <span data-gui-copy="copy1161" className="pill">
                    <GuiCopy id="copy1161.0" />
                  </span>
                  <h2>{metier}</h2>
                  <p data-gui-copy="copy1162">
                    <GuiCopy id="copy1162.0" />
                  </p>
                </div>
                <div className="banner-kpi">
                  <span data-gui-copy="copy1163">
                    <GuiCopy id="copy1163.0" />
                  </span>
                  <b data-gui-copy="copy1164">
                    <GuiCopy id="copy1164.0" />
                  </b>
                </div>
                <div className="banner-kpi">
                  <span data-gui-copy="copy1165">
                    <GuiCopy id="copy1165.0" />
                  </span>
                  <b data-gui-copy="copy1166">
                    <GuiCopy id="copy1166.0" />
                  </b>
                </div>
                <button
                  data-gui-copy="copy1167"
                  onClick={() => setSettingsOpen(true)}
                >
                  <GuiCopy id="copy1167.0" />
                </button>
              </div>
              <div className="metrics">
                <article>
                  <span data-gui-copy="copy1168" className="metric-icon gold">
                    <GuiCopy id="copy1168.0" />
                  </span>
                  <div>
                    <small data-gui-copy="copy1169">
                      <GuiCopy id="copy1169.0" />
                    </small>
                    <b data-gui-copy="copy1170">
                      <GuiCopy id="copy1170.0" />
                    </b>
                    <em data-gui-copy="copy1171">
                      <GuiCopy id="copy1171.0" />
                    </em>
                  </div>
                  <i className="spark one"></i>
                </article>
                <article>
                  <span data-gui-copy="copy1172" className="metric-icon blue">
                    <GuiCopy id="copy1172.0" />
                  </span>
                  <div>
                    <small data-gui-copy="copy1173">
                      <GuiCopy id="copy1173.0" />
                    </small>
                    <b data-gui-copy="copy1174">
                      <GuiCopy id="copy1174.0" />
                    </b>
                    <em data-gui-copy="copy1175">
                      <GuiCopy id="copy1175.0" />
                    </em>
                  </div>
                  <i className="spark two"></i>
                </article>
                <article>
                  <span data-gui-copy="copy1176" className="metric-icon green">
                    <GuiCopy id="copy1176.0" />
                  </span>
                  <div>
                    <small data-gui-copy="copy1177">
                      <GuiCopy id="copy1177.0" />
                    </small>
                    <b data-gui-copy="copy1178">
                      <GuiCopy id="copy1178.0" />
                    </b>
                    <em data-gui-copy="copy1179">
                      <GuiCopy id="copy1179.0" />
                    </em>
                  </div>
                  <i className="spark three"></i>
                </article>
                <article>
                  <span data-gui-copy="copy1180" className="metric-icon violet">
                    <GuiCopy id="copy1180.0" />
                  </span>
                  <div>
                    <small data-gui-copy="copy1181">
                      <GuiCopy id="copy1181.0" />
                    </small>
                    <b data-gui-copy="copy1182">
                      <GuiCopy id="copy1182.0" />
                    </b>
                    <em data-gui-copy="copy1183">
                      <GuiCopy id="copy1183.0" />
                    </em>
                  </div>
                  <i className="spark four"></i>
                </article>
              </div>
              <div className="dashboard-grid">
                <section className="panel projects-panel">
                  <div className="panel-title">
                    <div>
                      <h3 data-gui-copy="copy1184">
                        <GuiCopy id="copy1184.0" />
                      </h3>
                      <p data-gui-copy="copy1185">
                        <GuiCopy id="copy1185.0" />
                      </p>
                    </div>
                    <button
                      data-gui-copy="copy1186"
                      onClick={() => setActive("Projets")}
                    >
                      <GuiCopy id="copy1186.0" />
                    </button>
                  </div>
                  <div className="table-head">
                    <span data-gui-copy="copy1187">
                      <GuiCopy id="copy1187.0" />
                    </span>
                    <span data-gui-copy="copy1188">
                      <GuiCopy id="copy1188.0" />
                    </span>
                    <span data-gui-copy="copy1189">
                      <GuiCopy id="copy1189.0" />
                    </span>
                    <span data-gui-copy="copy1190">
                      <GuiCopy id="copy1190.0" />
                    </span>
                    <span></span>
                  </div>
                  {visible.map((p) => (
                    <div className="project-row" key={p.id}>
                      <div className="project-name">
                        <i>{p.id.slice(-2)}</i>
                        <span>
                          <b>{p.title}</b>
                          <small>
                            {p.id} · {p.client} · {p.level}
                          </small>
                        </span>
                      </div>
                      <span
                        className={`status ${p.status.toLowerCase().replace(" ", "-").replace("à", "a")}`}
                      >
                        {p.status}
                      </span>
                      <div className="progress">
                        <span>
                          <i style={{ width: `${p.progress}%` }}></i>
                        </span>
                        <b>{p.progress}%</b>
                      </div>
                      <time>{p.due}</time>
                      <button data-gui-copy="copy1191" className="dots">
                        <GuiCopy id="copy1191.0" />
                      </button>
                    </div>
                  ))}
                </section>
                <section className="panel activity-panel">
                  <div className="panel-title">
                    <div>
                      <h3 data-gui-copy="copy1192">
                        <GuiCopy id="copy1192.0" />
                      </h3>
                      <p data-gui-copy="copy1193">
                        <GuiCopy id="copy1193.0" />
                      </p>
                    </div>
                    <button data-gui-copy="copy1194">
                      <GuiCopy id="copy1194.0" />
                    </button>
                  </div>
                  {[
                    [
                      "CD",
                      "Claire a validé une étape",
                      "EUR-019 · Tourbillon",
                      "Il y a 12 min",
                    ],
                    [
                      "ML",
                      "Marc a déposé 3 documents",
                      "EUR-024 · Calibre automatique",
                      "Il y a 48 min",
                    ],
                    [
                      "SA",
                      "Sophie a accepté la mission",
                      "EUR-027 · Phase de lune",
                      "Il y a 2 h",
                    ],
                    [
                      "RD",
                      "Standard de mise en plan mis à jour",
                      "R&D Horlogerie",
                      "Hier, 16:24",
                    ],
                  ].map((a, i) => (
                    <div className="activity" key={a[1]}>
                      <div className={`avatar a${i}`}>{a[0]}</div>
                      <span>
                        <b>{a[1]}</b>
                        <small>
                          {a[2]} · {a[3]}
                        </small>
                      </span>
                    </div>
                  ))}
                  <button data-gui-copy="copy1195" className="activity-link">
                    <GuiCopy id="copy1195.0" />
                  </button>
                </section>
              </div>
              <section className="bottom-grid">
                <div className="panel pipeline">
                  <div className="panel-title">
                    <div>
                      <h3 data-gui-copy="copy1196">
                        <GuiCopy id="copy1196.0" />
                      </h3>
                      <p data-gui-copy="copy1197">
                        <GuiCopy id="copy1197.0" />
                      </p>
                    </div>
                    <select>
                      <option>30 derniers jours</option>
                    </select>
                  </div>
                  <div className="bars">
                    <i style={{ width: "25%" }}></i>
                    <i style={{ width: "19%" }}></i>
                    <i style={{ width: "32%" }}></i>
                    <i style={{ width: "14%" }}></i>
                    <i style={{ width: "10%" }}></i>
                  </div>
                  <div className="legend">
                    <span data-gui-copy="copy1373">
                      <i></i>
                      <GuiCopy id="copy1373.0" />
                      <b data-gui-copy="copy1198">
                        <GuiCopy id="copy1198.0" />
                      </b>
                    </span>
                    <span data-gui-copy="copy1374">
                      <i></i>
                      <GuiCopy id="copy1374.0" />
                      <b data-gui-copy="copy1199">
                        <GuiCopy id="copy1199.0" />
                      </b>
                    </span>
                    <span data-gui-copy="copy1375">
                      <i></i>
                      <GuiCopy id="copy1375.0" />
                      <b data-gui-copy="copy1200">
                        <GuiCopy id="copy1200.0" />
                      </b>
                    </span>
                    <span data-gui-copy="copy1376">
                      <i></i>
                      <GuiCopy id="copy1376.0" />
                      <b data-gui-copy="copy1201">
                        <GuiCopy id="copy1201.0" />
                      </b>
                    </span>
                    <span data-gui-copy="copy1377">
                      <i></i>
                      <GuiCopy id="copy1377.0" />
                      <b data-gui-copy="copy1202">
                        <GuiCopy id="copy1202.0" />
                      </b>
                    </span>
                  </div>
                </div>
                <div className="panel quick">
                  <div className="panel-title">
                    <div>
                      <h3 data-gui-copy="copy1203">
                        <GuiCopy id="copy1203.0" />
                      </h3>
                      <p data-gui-copy="copy1204">
                        <GuiCopy id="copy1204.0" />
                      </p>
                    </div>
                  </div>
                  <div>
                    <button data-gui-copy="copy1378">
                      <GuiCopy id="copy1378.0" />
                      <span>
                        <b data-gui-copy="copy1205">
                          <GuiCopy id="copy1205.0" />
                        </b>
                        <small data-gui-copy="copy1206">
                          <GuiCopy id="copy1206.0" />
                        </small>
                      </span>
                    </button>
                    <button data-gui-copy="copy1379">
                      <GuiCopy id="copy1379.0" />
                      <span>
                        <b data-gui-copy="copy1207">
                          <GuiCopy id="copy1207.0" />
                        </b>
                        <small data-gui-copy="copy1208">
                          <GuiCopy id="copy1208.0" />
                        </small>
                      </span>
                    </button>
                    <button data-gui-copy="copy1380">
                      <GuiCopy id="copy1380.0" />
                      <span>
                        <b data-gui-copy="copy1209">
                          <GuiCopy id="copy1209.0" />
                        </b>
                        <small data-gui-copy="copy1210">
                          <GuiCopy id="copy1210.0" />
                        </small>
                      </span>
                    </button>
                  </div>
                </div>
              </section>
            </>
          ) : (
            <SectionPage
              active={active}
              shared={shared}
              onNavigate={setActive}
              adminQuickAccesses={adminQuickAccesses}
              setAdminQuickAccesses={setAdminQuickAccesses}
            />
          ))}
      </section>
      {settingsOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={() => setSettingsOpen(false)}
        >
          <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <span data-gui-copy="copy1211">
                  <GuiCopy id="copy1211.0" />
                </span>
                <h2>Paramétrer {metier}</h2>
                <p data-gui-copy="copy1212">
                  <GuiCopy id="copy1212.0" />
                </p>
              </div>
              <button
                data-gui-copy="copy1213"
                onClick={() => setSettingsOpen(false)}
              >
                <GuiCopy id="copy1213.0" />
              </button>
            </div>
            <label data-gui-copy="copy1381">
              <GuiCopy id="copy1381.0" />
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label data-gui-copy="copy1382">
              <GuiCopy id="copy1382.0" />
              <div className="colors">
                {["#d69b3a", "#4d8ef7", "#39a577", "#a46ad4", "#d96657"].map(
                  (c) => (
                    <button
                      key={c}
                      onClick={() => setAccent(c)}
                      className={accent === c ? "selected" : ""}
                      style={{ background: c }}
                    ></button>
                  ),
                )}
              </div>
            </label>
            <label data-gui-copy="copy1383">
              <GuiCopy id="copy1383.0" />
              <select
                value={metier}
                onChange={(e) => {
                  setMetier(e.target.value);
                  setName(e.target.value);
                }}
              >
                {métiers.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            <div className="modules">
              <span data-gui-copy="copy1214">
                <GuiCopy id="copy1214.0" />
              </span>
              {[
                "Projets et devis",
                "Partage freelance",
                "Messagerie",
                "Calendrier",
                "Statistiques métier",
              ].map((m) => (
                <label key={m}>
                  <input type="checkbox" defaultChecked />
                  <i></i>
                  {m}
                </label>
              ))}
            </div>
            <div className="modal-actions">
              <button
                data-gui-copy="copy1215"
                onClick={() => setSettingsOpen(false)}
              >
                <GuiCopy id="copy1215.0" />
              </button>
              <button className="primary" onClick={saveSettings}>
                {saved ? "✓ Enregistré" : "Enregistrer la configuration"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
