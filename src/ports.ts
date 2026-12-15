import type {
  ApiRefusal,
  Artifact,
  ArtifactEvent,
  ArtifactPage,
  Catalog,
  CommentAnchor,
  Flows,
  Json,
  LaunchChoice,
  Library,
  LibraryWrite,
  ListQuery,
  ReactionKind,
  RestartMode,
  Session,
  Step,
  StepState,
  UpdateEvent,
} from "./domain/api.ts";

type Answer<T> = Promise<T | ApiRefusal>;

/** Every call answers its body or the refusal; `unreachable` when Studio did not answer. */
export type StudioApi = Readonly<{
  signIn: (username: string, password: string) => Answer<Session>;
  signOut: (token: string) => Answer<null>;
  catalog: (token: string) => Answer<Catalog>;
  flows: (token: string) => Answer<Flows>;
  startFlowRun: (
    token: string,
    flow: string,
    artifact: string | null,
  ) => Answer<Readonly<{ artifact: string; flowRun: string }>>;
  artifacts: (token: string, archived?: boolean) => Answer<readonly Artifact[]>;
  artifactList: (token: string, query: ListQuery) => Answer<ArtifactPage>;
  listUpdates: (
    token: string,
    signal: AbortSignal,
  ) => AsyncIterable<UpdateEvent | ApiRefusal>;
  artifact: (token: string, id: string) => Answer<Artifact>;
  archiveArtifact: (token: string, id: string) => Answer<null>;
  unarchiveArtifact: (token: string, id: string) => Answer<null>;
  /** A person's title for the artifact; Studio refuses an empty one (400). */
  renameArtifact: (token: string, id: string, title: string) => Answer<null>;
  library: (token: string, artifact: string) => Answer<Library>;
  attachFile: (
    token: string,
    artifact: string,
    file: File,
    operationId: string,
  ) => Answer<LibraryWrite>;
  downloadFile: (token: string, artifact: string, file: string) => Answer<Blob>;
  considerFile: (
    token: string,
    artifact: string,
    file: string,
    considered: boolean,
    operationId: string,
  ) => Answer<LibraryWrite>;
  artifactEvents: (
    token: string,
    artifact: string,
  ) => Answer<Readonly<{ events: readonly ArtifactEvent[]; position: string }>>;
  artifactEventStream: (
    token: string,
    artifact: string,
    after: string,
    signal: AbortSignal,
  ) => AsyncIterable<ArtifactEvent | ApiRefusal>;
  restartExecutionRun: (
    token: string,
    artifact: string,
    executionRun: string,
    mode: RestartMode,
    note: string | null,
  ) => Answer<Readonly<{ executionRun: string; mode: RestartMode }>>;
  resolveExecutionRun: (
    token: string,
    artifact: string,
    executionRun: string,
    note: string,
  ) => Answer<Readonly<{ executionRun: string }>>;
  decideLaunch: (
    token: string,
    artifact: string,
    launch: string,
    request: string,
    action: LaunchChoice,
    note?: string,
  ) => Answer<Readonly<{ launch: string }>>;
  step: (token: string, flowRun: string, step: string) => Answer<Step>;
  versionFile: (
    token: string,
    flowRun: string,
    step: string,
    version: number,
    path: string,
  ) => Answer<string>;
  downloadVersionFile: (
    token: string,
    flowRun: string,
    step: string,
    version: number,
    path: string,
  ) => Answer<Blob>;
  saveInput: (
    token: string,
    flowRun: string,
    step: string,
    field: string,
    version: number,
    value: Json,
  ) => Answer<null>;
  comment: (
    token: string,
    flowRun: string,
    step: string,
    version: number,
    field: string,
    text: string,
    anchor?: CommentAnchor,
  ) => Answer<Readonly<{ id: string }>>;
  react: (
    token: string,
    flowRun: string,
    step: string,
    version: number,
    reaction: ReactionKind,
    selectionRevision?: number,
  ) => Answer<Readonly<{ state: StepState }>>;
  retry: (
    token: string,
    flowRun: string,
    step: string,
  ) => Answer<Readonly<{ state: StepState }>>;
  /**
   * The artifact's updates stream: `open` once it is connected, `alive` for
   * each keep-alive, `changed` after each change. It ends when the stream ends
   * or `signal` aborts; a refusal when it could not open.
   */
  updates: (
    token: string,
    artifact: string,
    signal: AbortSignal,
  ) => AsyncIterable<UpdateEvent | ApiRefusal>;
}>;
