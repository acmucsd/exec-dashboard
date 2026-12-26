export const ROSTER_LABELS = {
  board: 'Board',
  memberAtLarge: 'Member at Large',
  retired: 'Retired',
} as const;
export type ManagedRoster = keyof typeof ROSTER_LABELS;
export type Member = {
  workspaceUserId: string;
  firstName: string;
  lastName: string;
  team: string | null;
  teams: string[];
  roster: ManagedRoster | 'conflict' | null;
  rosters: ManagedRoster[];
  orgUnitPath: string | null;
  position: string | null;
  graduationYear: number | null;
  email: string | null;
  acmEmail: string;
  githubUsername: string | null;
  discordUsername: string | null;
};
export type MemberRoster = { members: Member[]; warnings: string[] };
export type MemberForm = {
  firstName: string;
  lastName: string;
  team: string;
  position: string;
  graduationYear: string;
  email: string;
  acmEmail: string;
  githubUsername: string;
  discordUsername: string;
};
export type SnapshotRecord = Omit<
  Member,
  | 'workspaceUserId'
  | 'acmEmail'
  | 'team'
  | 'teams'
  | 'roster'
  | 'rosters'
  | 'orgUnitPath'
> & {
  workspaceUserId?: string;
  acmEmail: string | null;
  team?: string | null;
  roster?: ManagedRoster | 'conflict';
  intent?:
    | { action: 'link'; workspaceUserId: string }
    | { action: 'create'; acmEmail: string };
};
export type MemberSnapshot = {
  members: SnapshotRecord[];
  fullSnapshot?: boolean;
};
export type StatusKind = 'success' | 'error' | 'info' | 'warning' | 'neutral';
export type Toast = { id: number; kind: StatusKind; message: string };
export type SnapshotFieldDiff = {
  field: keyof Pick<
    SnapshotRecord,
    | 'firstName'
    | 'lastName'
    | 'email'
    | 'discordUsername'
    | 'githubUsername'
    | 'position'
    | 'graduationYear'
  >;
  from: string | number | null;
  to: string | number | null;
};
export type ExternalStep = {
  service: 'github' | 'kartana' | 'vaultwarden';
  label: string;
  account: string | null;
  status: 'planned' | 'no-work' | 'unavailable' | 'manual-review';
  description?: string;
  details?: { add: string[]; remove: string[] };
};
export type ExternalOutcome = Omit<ExternalStep, 'status'> & {
  status:
    | Exclude<ExternalStep['status'], 'planned'>
    | 'completed'
    | 'failed-or-unknown'
    | 'not-attempted'
    | 'bypassed';
  partialChanges?: string[];
};
export type SnapshotRow = {
  index: number;
  action: 'create' | 'link' | 'update' | 'unchanged' | 'unresolved' | 'resync';
  workspaceUserId: string | null;
  acmEmail: string | null;
  changes: SnapshotFieldDiff[];
  before: Member | null;
  currentGroups: string[];
  membershipChange: {
    target: { rosters: ManagedRoster[]; teams: string[] };
    add: { group: string; groupId: string }[];
    remove: { group: string; groupId: string }[];
  } | null;
  orgUnitChange: { from: string | null; to: string } | null;
  external: ExternalStep[];
  after: SnapshotRecord;
};
export type SnapshotRemoval = {
  workspaceUserId: string;
  acmEmail: string;
  firstName: string;
  lastName: string;
  signedIn: boolean;
  external: ExternalStep[];
};
export type SnapshotPreview = {
  fullSnapshot: boolean;
  rows: SnapshotRow[];
  removals: SnapshotRemoval[];
  removalsBlocked: boolean;
  emptyFullSnapshot: boolean;
  warnings: string[];
  removalWarning: string;
  applyEnabled: boolean;
  confirmation: string | null;
};
type Operation =
  | { kind: 'row'; row: SnapshotRow }
  | { kind: 'removal'; removal: SnapshotRemoval };
type AppliedOperation = {
  operation: Operation;
  workspaceUserId: string | null;
  completed: string[];
  external: ExternalOutcome[];
};
export type SnapshotApplyResult = {
  applied: AppliedOperation[];
  failed: (AppliedOperation & { message: string; stage?: string }) | null;
  notAttempted: Operation[];
  recovery?: string;
};
export type SnapshotReview = {
  preview: SnapshotPreview;
  result: SnapshotApplyResult | null;
  applyError?: { message: string; notAttempted: boolean };
} & (
  | { kind: 'snapshot'; snapshot: MemberSnapshot }
  | { kind: 'create'; record: SnapshotRecord }
  | { kind: 'update'; memberId: string; record: SnapshotRecord }
  | { kind: 'remove' | 'resync'; memberId: string }
);
