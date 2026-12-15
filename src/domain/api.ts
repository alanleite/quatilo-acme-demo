export type Json =
  | null
  | boolean
  | number
  | string
  | readonly Json[]
  | { readonly [key: string]: Json };

export type ArtifactEvent = Readonly<{
  position: string;
  type: string;
  time: string;
  artifact: string;
  [key: string]: Json;
}>;

export type Session = Readonly<{
  token: string;
  username: string;
  expiresAt: string;
}>;

export type PropType = Readonly<{
  type?: string;
  schema?: Json;
  required?: boolean;
  values?: readonly Json[];
  items?: PropType;
}>;

export type Catalog = Readonly<{
  components: Readonly<
    Record<
      string,
      Readonly<{
        description: string;
        value: string;
        props: Readonly<Record<string, PropType>>;
      }>
    >
  >;
}>;

export type FlowField = Readonly<{
  name: string;
  component: string;
  props: Readonly<Record<string, Json>>;
  readOnly: boolean;
  required: boolean;
}>;

export type Flow = Readonly<{
  id: string;
  name: string;
  version: number;
  /** The flows that must have finished on an artifact before this one starts there; never on a new artifact when not empty. */
  requires: readonly string[];
  steps: readonly Readonly<{
    id: string;
    name: string;
    skills: Readonly<{ start?: string; revision?: string }>;
    fields: readonly FlowField[];
    rule: Readonly<{ minPeople: number; roles: readonly string[] }>;
  }>[];
}>;

export type Flows = Readonly<{
  flows: readonly Flow[];
  refused: readonly Readonly<{ file: string; problems: readonly string[] }>[];
}>;

export type StepState = "waiting" | "writing" | "open" | "failed" | "finished";

export type LibraryFile = Readonly<{
  id: string;
  name: string;
  mediaType: string;
  size: number;
  considered: boolean;
}>;

export type LibraryHistory = Readonly<{
  file: string;
  person: string | null;
  round?: string | null;
  action: string;
  at: string;
  flowRun?: string | null;
  stepIndex?: number | null;
  version?: number | null;
}>;

export type GenerationFile = Pick<
  LibraryFile,
  "id" | "name" | "size" | "mediaType"
>;

export type Library = Readonly<{
  selectionRevision: number;
  files: readonly LibraryFile[];
  history: readonly LibraryHistory[];
}>;

export type LibraryWrite = Readonly<{
  id: string;
  considered: boolean;
  selectionRevision: number;
}>;

export type LibrarySelection = Readonly<{
  selectionRevision: number;
  consideredFiles: readonly Pick<LibraryFile, "id" | "name" | "size">[];
}>;

export type FlowRun = Readonly<{
  id: string;
  ordinal: number;
  flow: Readonly<{ id: string; name: string; version: number }>;
  state: "running" | "finished";
  startedBy: string;
  startedAt: string;
  finishedAt: string | null;
  steps: readonly Readonly<{
    id: string;
    name: string;
    state: StepState;
    version: number | null;
  }>[];
}>;

export type StartOption = Readonly<{
  id: string;
  name: string;
  canStart: boolean;
  reason?: Readonly<{
    code: string;
    message: string;
    missing?: readonly string[];
  }>;
}>;

export const restartNoteLimit = 10_000;
export const resolutionNoteLimit = 10_000;
export const validResolutionNote = (note: string): boolean => {
  const text = note.trim();
  return text.length > 0 && text.length <= resolutionNoteLimit;
};

export type RestartMode = "from-scratch" | "continue";

export const launchNoteLimit = 10_000;

export type LaunchChoice =
  | "recheck"
  | "disable"
  | "service-reversal"
  | "promote";

type LaunchComparisonIdentity = Readonly<{
  experiment: string;
  metric: string;
  windowStart: string;
  windowEnd: string;
  criteria: string;
}>;

type LaunchComparisonGroup = Readonly<{
  variant: string;
  value: number;
  sampleCount: number;
}>;

export type LaunchComparison = LaunchComparisonIdentity &
  (
    | Readonly<{
        status: "ready";
        groups: readonly [LaunchComparisonGroup, LaunchComparisonGroup];
        difference: number;
        observedAt: string;
      }>
    | Readonly<{
        status: "unavailable";
        reason: "unavailable" | "invalid" | "stale";
      }>
  );

export type LaunchView = Readonly<{
  launch: string;
  execution: string;
  stage: string;
  area: string | null;
  service: string | null;
  environment: string | null;
  reason: string | null;
  exposedAt: string | null;
  nextCheckAt: string | null;
  windowEnd: string | null;
  pending: Readonly<{
    id: string;
    kind:
      | "configuration"
      | "evidence"
      | "comparison"
      | "effect"
      | "service"
      | "service-handoff";
    reason: string;
    actions: readonly string[];
  }> | null;
  canDecide: boolean;
  decisionPending: boolean;
  decisionRejection: string | null;
  comparison?: LaunchComparison | null;
  readings: readonly Readonly<{
    metric: string;
    variant: string | null;
    minimumSample: number;
    anomalyRules: readonly string[];
    worseWhen: "higher" | "lower";
    limit: number;
    value: number | null;
    sampleCount: number | null;
    observedAt: string | null;
    problem: string | null;
  }>[];
  effects: readonly Readonly<{
    effect: string;
    outcome: "requested" | "confirmed" | "unknown" | "failed";
  }>[];
}>;

export type RolloutWait = Readonly<{
  kind: "resource-check" | "external-merge";
  reason: string;
}>;

export type ExecutionRunView = Readonly<{
  id: string;
  execution: Readonly<{ id: string; name: string; version: number }>;
  state: "going" | "finished" | "cancelled" | "stopped" | "resolved";
  kind: string | null;
  canResolve?: boolean;
  resolutionPending?: boolean;
  rolloutWait?: RolloutWait;
  startedAt: string;
  endedAt: string | null;
  restart:
    | Readonly<{ canRestart: true }>
    | Readonly<{
        canRestart: false;
        reason: Readonly<{ code: string; message: string }>;
      }>;
}>;

export type ArchiveFilter = "active" | "archived" | "all";

export type ListQuery = Readonly<{
  archive?: ArchiveFilter;
  flow?: string;
  step?: string;
  needsMe?: boolean;
  executionStopped?: boolean;
  updatedSince?: string;
  limit?: number;
  cursor?: string;
}>;

export type ArtifactSummary = Readonly<{
  id: string;
  title: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
  archivedAt: string | null;
  archivedBy: string | null;
  flowRun:
    | (Pick<FlowRun, "id" | "flow" | "state"> &
        Readonly<{ step: FlowRun["steps"][number] | null }>)
    | null;
  stoppedExecutions?: readonly Readonly<{
    executionRun: string;
    kind: string;
    reason: string;
  }>[];
  pendingLaunches?: readonly Readonly<{
    launch: string;
    execution: string;
    reason: string;
  }>[];
}>;

export type ArtifactPage = Readonly<{
  artifacts: readonly ArtifactSummary[];
  nextCursor: string | null;
}>;

export type Artifact = Readonly<{
  id: string;
  /**
   * The artifact's title (Quatilo PR #59): generated from the field its flow
   * declares, or edited by a person; null until there is one. A Studio before
   * #59 does not send it.
   */
  title?: string | null;
  archived?: boolean;
  archivedAt?: string | null;
  archivedBy?: string | null;
  createdBy: string;
  createdAt: string;
  /** Each flow that ran on the artifact, and whether one of its runs finished. */
  flows: readonly Readonly<{ id: string; name: string; finished: boolean }>[];
  flowRuns: readonly FlowRun[];
  /** Given when one artifact is read: every flow and whether it can start there now. */
  startable?: readonly StartOption[];
  executionRuns?: readonly ExecutionRunView[];
  launches?: readonly LaunchView[];
}>;

/** A field of a version; `input` is the caller's own value of an input on an open version. */
export type Field = FlowField &
  Readonly<{
    value?: Json;
    input?: Json;
  }>;

export type FileEntry = Readonly<{ path: string; size: number }>;

export type CommentAnchor = Readonly<{
  data: Readonly<Record<string, Json>>;
  file?: string;
}>;

export type Comment = Readonly<{
  id: string;
  field: string;
  person: string;
  text: string;
  at: string;
  anchor?: CommentAnchor;
}>;

export type ReactionKind = "approve" | "request-revision";

export type Reaction = Readonly<{
  person: string;
  reaction: ReactionKind;
  roles: readonly string[];
  counts: boolean;
  at: string;
  snapshot?: Json;
}>;

export type Action =
  | "save-input"
  | "comment"
  | "approve"
  | "request-revision"
  | "retry";

/**
 * The model and thinking a round's session ran on, and why it moved to the
 * workspace's fallback model when it did; null
 * on a version no round wrote.
 */
export type Ran = Readonly<{
  model: string;
  thinking: string | null;
  fallback: string | null;
}>;

export type HistoryVersion = Readonly<{
  number: number;
  ran: Ran | null;
  fields: readonly Field[];
  files: readonly FileEntry[];
  generationFiles?: readonly GenerationFile[] | null;
  inputs: readonly Readonly<{ person: string; field: string; value: Json }>[];
  comments: readonly Comment[];
  reactions: readonly Reaction[];
}>;

export type Step = Readonly<{
  artifact: string;
  flowRun: string;
  step: Readonly<{
    id: string;
    name: string;
    state: StepState;
    fields: readonly string[];
    skills: Readonly<{ start?: string; revision?: string }>;
  }>;
  current: Readonly<{
    number: number;
    ran: Ran | null;
    fields: readonly Field[];
    files: readonly FileEntry[];
    generationFiles?: readonly GenerationFile[] | null;
    comments: readonly Comment[];
    reactions: readonly Reaction[];
  }> | null;
  round: Readonly<{
    state: string;
    attempts: number;
    problems?: readonly string[];
    startedAt: string;
    /** The attempt running now, across the round's work items. */
    attempt: number;
    attemptLimit: number;
    /** The Runner that took the attempt, or null while none has. */
    runner: string | null;
  }> | null;
  rule: Readonly<{
    minPeople: number;
    roles: readonly string[];
    counted: readonly string[];
    missingRoles: readonly string[];
    met: boolean;
  }>;
  callerRoles?: readonly string[];
  history: readonly HistoryVersion[];
  content: Readonly<{
    number: number;
    fields?: readonly Field[];
    files?: readonly FileEntry[];
    generationFiles?: readonly GenerationFile[] | null;
    approvals: readonly Readonly<{
      person: string;
      roles: readonly string[];
      counts: boolean;
      snapshot: Json;
    }>[];
  }> | null;
  actions: readonly Action[];
}> &
  Partial<LibrarySelection>;

/** A refusal the API answered, or `unreachable` (status 0) when Studio did not answer. */
export type ApiRefusal = Readonly<{
  kind: "api-refusal";
  status: number;
  code: string;
  message: string;
  problems: readonly string[];
}>;

export const apiRefusal = (
  status: number,
  code: string,
  message: string,
  problems: readonly string[] = [],
): ApiRefusal => ({ kind: "api-refusal", status, code, message, problems });

export const unreachable = (message = "Studio is not responding"): ApiRefusal =>
  apiRefusal(0, "unreachable", message);

export const isApiRefusal = (value: unknown): value is ApiRefusal =>
  typeof value === "object" &&
  value !== null &&
  (value as { kind?: unknown }).kind === "api-refusal";

/** A refusal from an answer's status and body, whatever shape the body has. */
export function refusalOf(status: number, body: unknown): ApiRefusal {
  const error = (body as { error?: unknown } | null)?.error as
    | { code?: unknown; message?: unknown; problems?: unknown }
    | undefined;
  const code = typeof error?.code === "string" ? error.code : `http-${status}`;
  const message =
    typeof error?.message === "string" ? error.message : `HTTP ${status}`;
  const problems = Array.isArray(error?.problems)
    ? error.problems.filter((p): p is string => typeof p === "string")
    : [];
  return apiRefusal(status, code, message, problems);
}

/** What the updates stream says: it opened, it is still there, or the artifact changed. */
export type UpdateEvent = "open" | "alive" | "changed";
