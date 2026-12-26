import type {
  BoardDirectoryMember,
  BoardDirectoryService,
} from '@modules/domain/member/board-directory.service';
import type {
  DirectoryGroupIds,
  ManagedMemberships,
  managedMembershipChanges,
} from '@modules/domain/member/managed-memberships';
import type { MemberSnapshotRecord } from '@modules/domain/member/snapshot/memberSnapshot';
import type { externalMembershipTasks } from '../tasks/AssignExternalMemberships';
import type {
  ExternalAssignmentDetails,
  ExternalOutcome,
  ExternalPreview,
} from './ExternalAssignment';
import type { Task } from './Task';

export type AssignmentStep = Awaited<
  ReturnType<(typeof externalMembershipTasks)[number]['preview']>
>['assignments'][number];
type MemberExternalService = AssignmentStep['service'] | 'vaultwarden';
export type MemberExternalPreview = ExternalPreview<
  MemberExternalService,
  ExternalAssignmentDetails
>;
export type MemberExternalOutcome = ExternalOutcome<
  MemberExternalService,
  ExternalAssignmentDetails
>;

export const profileFields = [
  'firstName',
  'lastName',
  'email',
  'discordUsername',
  'githubUsername',
  'position',
  'graduationYear',
] as const;
export type FieldDiff = {
  field: (typeof profileFields)[number];
  from: string | number | null;
  to: string | number | null;
};
export type ProjectedMember = Omit<BoardDirectoryMember, 'workspaceUserId'> & {
  workspaceUserId: string | null;
};

export type ReconciliationPlan = {
  changes: FieldDiff[];
  membershipChange:
    | (ReturnType<typeof managedMembershipChanges> & {
        target: ManagedMemberships;
      })
    | null;
  orgUnitChange: { from: string | null; to: string } | null;
};

export type MemberPreviewContext = {
  before: BoardDirectoryMember | null;
  desired?: MemberSnapshotRecord;
  groupIds: DirectoryGroupIds;
  address?: string | null;
  location?: string;
  verifyLink?: () => void;
  skipUnchangedAssignments?: boolean;
};

export type MemberWorkflowPreview = {
  projected: ProjectedMember | null;
  provision?: {
    acmEmail: string;
    firstName: string;
    lastName: string;
    email: string;
  };
  reconcile?: ReconciliationPlan;
  assignments: AssignmentStep[];
  external: MemberExternalPreview[];
};

export type MemberApplyContext = {
  preview: MemberWorkflowPreview;
  desired?: MemberSnapshotRecord;
  before: BoardDirectoryMember | null;
  groupIds: DirectoryGroupIds;
  member: BoardDirectoryMember | undefined;
  external: MemberExternalOutcome[];
  record: (change: string) => void;
  setId: (id: string) => void;
  setStage: (
    stage:
      | 'creation-preflight'
      | 'membership'
      | 'profile'
      | 'org-unit'
      | 'external-verification'
      | 'external-assignment',
  ) => void;
  directory: BoardDirectoryService;
};

export type MemberWorkflowTask = Task<
  [
    context: Readonly<MemberPreviewContext>,
    preview: Readonly<MemberWorkflowPreview>,
  ],
  Partial<MemberWorkflowPreview>,
  MemberApplyContext
>;
