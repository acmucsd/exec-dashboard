import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import type {
  ManagedRoster,
  SpecificTeam,
} from '@modules/workflow/constants/googleWorkspace';
import { externalOutcomes } from '@modules/workflow/types/ExternalAssignment';
import type {
  MemberExternalOutcome,
  MemberExternalPreview,
  ReconciliationPlan,
} from '@modules/workflow/types/MemberWorkflow';
import {
  Workflow,
  type ConfirmedRowWorkflow,
} from '@modules/workflow/Workflow';
import {
  BoardDirectoryService,
  type BoardDirectoryMember,
} from './board-directory.service';
import {
  assertDeletionBaseline,
  assertDirectoryMemberBaseline,
  assertReconciliationBaseline,
  assertRosterBaseline,
  assignmentInputs,
  hasReconciliationChanges,
  isManagedRoster,
  projectReconciliation,
} from './helpers';
import {
  managedGroupAddresses,
  noMemberships,
  type DirectoryGroupIds,
} from './managed-memberships';
import {
  CreatePlanRejected,
  DirectoryAssignmentInputMismatchError,
  DirectoryDeletionUnconfirmedError,
  DirectoryExternalAssignmentError,
  DirectoryMembershipChangeError,
  DirectoryOrgUnitReadbackMismatchError,
  DirectoryOrgUnitWriteUnconfirmedError,
  DirectoryProfileRejectedError,
  DirectoryProfileWriteUnconfirmedError,
  DirectoryProvisioningError,
  DirectoryStalePreconditionError,
  staleDirectoryPlan,
} from './member.errors';
import {
  snapshotAccountEmail,
  snapshotLocation,
  type MemberSnapshot,
  type MemberSnapshotRecord,
} from './snapshot/memberSnapshot';

export type SingleMemberAction =
  'create' | `update:${string}` | `remove:${string}` | `resync:${string}`;
type RosterDataset = Awaited<ReturnType<BoardDirectoryService['readRoster']>>;
export type RosterMember = BoardDirectoryMember & { roster: ManagedRoster };
export type PreviewRow = ReconciliationPlan & {
  index: number;
  action: 'create' | 'link' | 'update' | 'unchanged' | 'unresolved' | 'resync';
  workspaceUserId: string | null;
  acmEmail: string | null;
  before: BoardDirectoryMember | null;
  currentGroups: string[];
  external: MemberExternalPreview[];
  after: MemberSnapshotRecord;
};
type PreviewRemoval = Pick<
  BoardDirectoryMember,
  'workspaceUserId' | 'acmEmail' | 'firstName' | 'lastName'
> & {
  external: MemberExternalPreview[];
  signedIn: boolean;
};
type ConfirmedRemoval = {
  before: RosterMember;
  workflow: ConfirmedRowWorkflow;
};
export type DirectoryPreviewState = {
  groupIds: DirectoryGroupIds;
  membership: RosterDataset['membership'];
  rosterTeams: (readonly [string, SpecificTeam[]])[];
  removalWorkflows: ConfirmedRemoval[];
  rowWorkflows: ConfirmedRowWorkflow[];
  plan: {
    fullSnapshot: boolean;
    rows: PreviewRow[];
    removals: PreviewRemoval[];
    removalsBlocked: boolean;
    emptyFullSnapshot: boolean;
    warnings: string[];
    removalWarning: string;
  };
};
export type MemberOperation =
  | { kind: 'row'; row: PreviewRow }
  | { kind: 'removal'; removal: PreviewRemoval };
export type AppliedMemberOperation = {
  operation: MemberOperation;
  workspaceUserId: string | null;
  completed: string[];
  external: MemberExternalOutcome[];
};
type FailedMemberOperation = AppliedMemberOperation & {
  stage: string;
  message: string;
};
export type DirectoryApplyResult = {
  applied: AppliedMemberOperation[];
  failed: FailedMemberOperation | null;
  notAttempted: MemberOperation[];
  recovery?: string;
};

function isResyncRosterMember(
  member: BoardDirectoryMember,
): member is RosterMember {
  return isManagedRoster(member.roster) && member.rosters.length === 1;
}

function assertSupportedLink(
  member: BoardDirectoryMember,
  listed: boolean,
  warnings: string[],
  location?: string,
) {
  if (
    (member.rosters.length && !listed) ||
    (!member.rosters.length &&
      warnings.some(
        (warning) =>
          !warning.startsWith('Conflicting managed memberships for '),
      ))
  ) {
    throw new ConflictException(
      `${location ? `${location}: ` : ''}Cannot link this roster entry. Check its current group memberships before linking.`,
    );
  }
}

const provisioningFailure = {
  create: 'Couldn’t confirm whether the Workspace account was created.',
  readiness: 'The account was created, but it wasn’t confirmed ready to use.',
  membership:
    'The account was created, but its group memberships weren’t confirmed.',
  delivery:
    'The account was created, but setup email delivery wasn’t confirmed.',
};

const rowStageFailure = {
  'creation-preflight':
    'Couldn’t verify the Workspace account creation prerequisites.',
  'target-verification':
    'Couldn’t verify the Workspace account against the preview.',
  membership: 'Couldn’t confirm the group membership changes.',
  profile: 'Couldn’t confirm the profile update; it may have gone through.',
  'org-unit':
    'Couldn’t confirm the organizational unit move; it may have gone through.',
  'external-verification':
    'Couldn’t verify the Workspace account before applying external assignments.',
  'external-assignment': 'Couldn’t confirm the external assignments.',
  'roster-verification':
    'Couldn’t confirm that the roster was safe for the planned deletions.',
};
export type RowStage = keyof typeof rowStageFailure;

function assertRowBaseline(
  member: BoardDirectoryMember | null,
  before: BoardDirectoryMember,
  row: PreviewRow,
  workflow: ConfirmedRowWorkflow,
): asserts member is BoardDirectoryMember {
  assertDirectoryMemberBaseline(member, before);
  if (workflow.reconcile) {
    assertReconciliationBaseline(member, before, row.after, workflow.reconcile);
  }
  const projected = workflow.reconcile
    ? projectReconciliation(member, workflow.reconcile)
    : member;
  if (
    !workflow.projected ||
    !isDeepStrictEqual(
      assignmentInputs(projected),
      assignmentInputs(workflow.projected),
    )
  ) {
    throw staleDirectoryPlan();
  }
}

type RemovalVerification = {
  before: RosterMember;
  membership: string[];
  rosterTeams: ReadonlyMap<string, SpecificTeam[]>;
};

/** Resolves, plans, verifies, and executes individual member operations. */
@Injectable()
export class MemberService {
  private readonly logger = new Logger(MemberService.name);
  readonly deletionWarning =
    'Deleting a Google Workspace account removes Workspace access and may permanently remove its data. Apply authorizes deletion despite the outstanding external cleanup listed for each account. Review that access separately; it will not be revoked by Workspace deletion.';

  constructor(private readonly directory: BoardDirectoryService) {}

  private logApplyFailure(
    stage: string,
    reason: string,
    row?: PreviewRow,
    completedStepCount = 0,
    earlierChanges?: boolean,
  ) {
    this.logger.debug({
      event: 'Directory Apply failure details',
      operation: row ? 'row' : 'removal',
      ...(row ? { action: row.action, rowIndex: row.index } : {}),
      stage,
      reason,
      completedStepCount,
      ...(earlierChanges === undefined ? {} : { earlierChanges }),
    });
  }

  private logApplyPreflightFailure(
    stage: RowStage,
    error: unknown,
    row?: PreviewRow,
  ) {
    this.logApplyFailure(
      stage,
      error instanceof DirectoryStalePreconditionError
        ? 'stale-precondition'
        : 'preflight-rejected',
      row,
      0,
      false,
    );
  }

  memberRowFailure(
    result: AppliedMemberOperation,
    error: unknown,
    rowStage: RowStage,
    earlierChanges: boolean,
    manualResync = false,
  ) {
    const { completed, operation } = result;
    const row = operation.kind === 'row' ? operation.row : undefined;
    if (error instanceof DirectoryExternalAssignmentError) {
      const stage = 'external-assignment';
      const reason = 'workflow-failed';
      this.logger.warn({ event: 'Directory Apply failed', stage, reason });
      this.logApplyFailure(
        stage,
        reason,
        row,
        completed.length,
        earlierChanges,
      );
      return {
        failed: { ...result, message: error.message, stage },
        recovery: manualResync
          ? 'Keep completed changes. Verify external access before reviewing a new preview.'
          : 'Keep completed changes. Verify external access before reviewing a new preview. Do not recreate a Workspace account that was already created.',
      };
    }
    const provisioning = error instanceof DirectoryProvisioningError;
    const stale = error instanceof DirectoryStalePreconditionError;
    const assignmentInputMismatch =
      error instanceof DirectoryAssignmentInputMismatchError;
    const rejected = error instanceof DirectoryProfileRejectedError;
    const profileUnconfirmed =
      error instanceof DirectoryProfileWriteUnconfirmedError;
    const orgUnitMismatch =
      error instanceof DirectoryOrgUnitReadbackMismatchError;
    const orgUnitUnconfirmed =
      error instanceof DirectoryOrgUnitWriteUnconfirmedError;
    const membershipError = error instanceof DirectoryMembershipChangeError;
    const accountCreated = completed.includes('account-created');
    const stage = provisioning ? error.stage : rowStage;
    const message = provisioning
      ? provisioningFailure[error.stage]
      : stale ||
          rejected ||
          membershipError ||
          orgUnitMismatch ||
          assignmentInputMismatch
        ? error.message
        : rowStageFailure[rowStage];
    const reason = provisioning
      ? 'provisioning-unconfirmed'
      : stale
        ? 'stale-precondition'
        : rejected
          ? 'profile-rejected'
          : profileUnconfirmed
            ? 'profile-unconfirmed'
            : orgUnitMismatch
              ? 'org-unit-readback-mismatch'
              : orgUnitUnconfirmed
                ? 'org-unit-unconfirmed'
                : membershipError
                  ? 'membership-unconfirmed'
                  : assignmentInputMismatch
                    ? 'assignment-input-mismatch'
                    : 'unexpected';
    let recovery =
      'Do not retry until you verify the current profile, organizational unit, group memberships, and external access.';
    if (stage === 'create') {
      recovery =
        'Do not retry account creation. Ask a Workspace admin to verify whether the account exists.';
    } else if (accountCreated) {
      recovery =
        'Do not recreate the account. Ask a Workspace admin to verify its profile, organizational unit, memberships, and setup email.';
    } else if (completed.length || earlierChanges) {
      recovery =
        'Do not retry until you verify current profiles, organizational units, memberships, and external access against the recorded steps.';
    } else if (stale) {
      recovery = 'Review a new preview before applying any changes.';
    } else if (rejected) {
      recovery =
        'Review the changed profile fields and make a new preview before applying again.';
    }
    this.logger.warn({ event: 'Directory Apply failed', stage, reason });
    this.logApplyFailure(stage, reason, row, completed.length, earlierChanges);
    return { failed: { ...result, message, stage }, recovery };
  }

  validateMemberRowAddress(desired: MemberSnapshotRecord, index: number) {
    const { intent } = desired;
    const path = `$.members[${index}]`;
    const location = snapshotLocation(path, snapshotAccountEmail(desired));
    if (desired.workspaceUserId && intent) {
      throw new ConflictException(
        `${location}: Cannot combine a Workspace ID and intent.`,
      );
    }
    if (
      intent?.action === 'create' &&
      desired.acmEmail &&
      desired.acmEmail.toLowerCase() !== intent.acmEmail.toLowerCase()
    ) {
      throw new ConflictException(
        `${location}: Conflicting account addresses.`,
      );
    }
    const address =
      intent?.action === 'create' ? intent.acmEmail : desired.acmEmail;
    if (address) {
      try {
        this.directory.assertAllowedAddress(address);
      } catch (error) {
        if (!(error instanceof ConflictException)) {
          throw error;
        }
        throw new ConflictException(`${location}: ${error.message}`);
      }
    }
    return { address, path, location };
  }

  async resolveMemberRow(
    desired: MemberSnapshotRecord,
    {
      address,
      path,
      location,
    }: ReturnType<MemberService['validateMemberRowAddress']>,
    groupIds: DirectoryGroupIds,
    findListed: (
      id: string | undefined,
      address: string | null,
    ) => BoardDirectoryMember | undefined,
  ) {
    const { intent } = desired;
    const id =
      desired.workspaceUserId ??
      (intent?.action === 'link' ? intent.workspaceUserId : undefined);
    const key = id ?? address;
    const existing =
      findListed(id, address) ??
      (key
        ? await this.directory
            .resolveUser(key, groupIds)
            .catch((error: unknown) => {
              if (!(error instanceof ConflictException)) {
                throw error;
              }
              throw new ConflictException(`${location}: ${error.message}`);
            })
        : null);
    if (existing) {
      location = snapshotLocation(path, existing.acmEmail);
    }
    if (id && !existing) {
      throw new ConflictException(`${location}: Workspace user was not found.`);
    }
    if (intent?.action === 'create' && existing) {
      throw new ConflictException(`${location}: Create target already exists.`);
    }
    if (
      existing &&
      address &&
      existing.acmEmail.toLowerCase() !== address.toLowerCase()
    ) {
      throw new ConflictException(
        `${location}: Conflicting Workspace ID and account address.`,
      );
    }
    return { existing, address, location };
  }

  async planMemberChange(
    desired: MemberSnapshotRecord,
    index: number,
    {
      existing,
      address,
      location,
    }: Awaited<ReturnType<MemberService['resolveMemberRow']>>,
    groupIds: DirectoryGroupIds,
    listed: boolean,
    warnings: string[],
    skipUnchangedAssignments: boolean,
  ): Promise<{ row: PreviewRow; workflow: ConfirmedRowWorkflow }> {
    const creating = desired.intent?.action === 'create';
    const workflow = await Workflow.preview(creating ? 'create' : 'update', {
      before: existing,
      desired,
      groupIds,
      address,
      location,
      verifyLink: existing
        ? () => assertSupportedLink(existing, listed, warnings, location)
        : undefined,
      skipUnchangedAssignments,
    });
    const reconciliation = workflow.reconcile!;
    const action = existing
      ? existing.rosters.length
        ? hasReconciliationChanges(reconciliation) ||
          workflow.assignments.length
          ? 'update'
          : 'unchanged'
        : 'link'
      : creating
        ? 'create'
        : 'unresolved';
    return {
      workflow,
      row: {
        ...reconciliation,
        index,
        action,
        workspaceUserId: existing?.workspaceUserId ?? null,
        acmEmail: existing?.acmEmail ?? address,
        before: existing,
        currentGroups: managedGroupAddresses(existing ?? noMemberships),
        external: workflow.external,
        after: desired,
      },
    };
  }

  async previewMemberRemove(
    before: RosterMember,
    groupIds: DirectoryGroupIds,
    actor: string,
    actorEmail?: string,
  ): Promise<{ removal: PreviewRemoval; confirmed: ConfirmedRemoval }> {
    const workflow = await Workflow.preview('remove', {
      before,
      groupIds,
    });
    const { workspaceUserId, acmEmail, firstName, lastName, aliases } = before;
    return {
      confirmed: { before, workflow },
      removal: {
        workspaceUserId,
        acmEmail,
        firstName,
        lastName,
        external: workflow.external,
        signedIn:
          workspaceUserId === actor ||
          [acmEmail, ...aliases].some(
            (address) => address.toLowerCase() === actorEmail?.toLowerCase(),
          ),
      },
    };
  }

  private async readRowTarget(
    groupIds: DirectoryGroupIds,
    row: PreviewRow,
    workflow: ConfirmedRowWorkflow,
  ) {
    const before = row.before!;
    const member = await this.directory.readMutationMember(
      before.workspaceUserId,
      before.acmEmail,
      groupIds,
      workflow.definition === 'resync' ? { recheckProfile: true } : undefined,
    );
    assertRowBaseline(member, before, row, workflow);
    return member;
  }

  async checkRosterRow(
    row: PreviewRow,
    workflow: ConfirmedRowWorkflow,
    groupIds: DirectoryGroupIds,
    listed: ReadonlyMap<string, BoardDirectoryMember>,
    warnings: string[],
  ) {
    try {
      if (row.before) {
        const id = row.before.workspaceUserId;
        const member =
          listed.get(id) ?? (await this.directory.resolveUser(id, groupIds));
        assertRowBaseline(member, row.before, row, workflow);
        assertSupportedLink(member, listed.has(id), warnings);
      } else if (row.acmEmail) {
        this.directory.assertAllowedAddress(row.acmEmail);
        if (await this.directory.resolveUser(row.acmEmail, groupIds)) {
          throw staleDirectoryPlan();
        }
      }
    } catch (error) {
      this.logApplyPreflightFailure('roster-verification', error, row);
      throw error;
    }
  }

  checkRosterRemoval(
    current: BoardDirectoryMember | null,
    { before, workflow }: ConfirmedRemoval,
  ) {
    try {
      assertDeletionBaseline(current, before, workflow.external);
    } catch (error) {
      this.logApplyPreflightFailure('roster-verification', error);
      throw error;
    }
  }

  assertRowsResolved(rows: PreviewRow[]) {
    const unresolved = rows.find((row) => row.action === 'unresolved');
    if (unresolved) {
      this.logApplyFailure(
        'target-verification',
        'unresolved-row',
        unresolved,
        0,
        false,
      );
      throw new ConflictException(
        'Resolve all unresolved rows before applying this snapshot.',
      );
    }
  }

  shouldApplyRow(row: PreviewRow) {
    return row.action !== 'unchanged' || row.external.length > 0;
  }

  async applyMemberChange(
    groupIds: DirectoryGroupIds,
    operation: MemberOperation,
    workflow: ConfirmedRowWorkflow,
    options: {
      member?: BoardDirectoryMember;
      removal?: RemovalVerification;
      earlierChanges?: boolean;
      singleCreate?: boolean;
    } = {},
  ): Promise<
    | { applied: AppliedMemberOperation }
    | { failed: FailedMemberOperation; recovery: string }
  > {
    const { workspaceUserId, external } =
      operation.kind === 'row' ? operation.row : operation.removal;
    const result: AppliedMemberOperation = {
      operation,
      workspaceUserId,
      completed: [],
      external: externalOutcomes(external),
    };
    const record = (change: string) => result.completed.push(change);
    let rowStage: RowStage = 'target-verification';
    const context = {
      groupIds,
      external: result.external,
      record,
      setId: (id: string) => {
        result.workspaceUserId = id;
      },
      setStage: (stage: RowStage) => {
        rowStage = stage;
      },
      directory: this.directory,
    };
    try {
      if (operation.kind === 'removal') {
        const { before, membership, rosterTeams } = options.removal!;
        assertRosterBaseline(
          await this.directory.readRoster(),
          groupIds,
          membership,
          rosterTeams,
        );
        await Workflow.run(workflow, {
          ...context,
          before,
          member: undefined,
        });
      } else {
        const { row } = operation;
        let member = options.member;
        if (workflow.definition === 'update') {
          member ??= await this.readRowTarget(groupIds, row, workflow);
        }
        await Workflow.run(workflow, {
          ...context,
          before: row.before,
          member,
        });
      }
      return { applied: result };
    } catch (error) {
      const provisioning =
        error instanceof DirectoryProvisioningError ? error : undefined;
      if (options.singleCreate && !provisioning && !result.completed.length) {
        this.logApplyPreflightFailure(
          rowStage,
          error,
          operation.kind === 'row' ? operation.row : undefined,
        );
        throw new CreatePlanRejected(rowStage, error);
      }
      if (provisioning?.workspaceUserId) {
        result.workspaceUserId = provisioning.workspaceUserId;
        if (!result.completed.includes('account-created')) {
          record('account-created');
        }
      }
      if (operation.kind === 'removal') {
        return this.memberRemovalFailure(result, error);
      }
      return this.memberRowFailure(
        result,
        error,
        rowStage,
        !!options.earlierChanges,
        workflow.definition === 'resync',
      );
    }
  }

  memberRemovalFailure(result: AppliedMemberOperation, error: unknown) {
    const attempted = error instanceof DirectoryDeletionUnconfirmedError;
    const stage = attempted ? 'deletion-unconfirmed' : 'deletion-not-attempted';
    this.logger.warn({ event: 'Directory Apply failed', stage });
    this.logApplyFailure(
      stage,
      attempted ? 'outcome-unconfirmed' : 'verification-failed',
      undefined,
      result.completed.length,
    );
    return {
      failed: {
        ...result,
        stage,
        message: attempted
          ? 'Google account deletion failed or could not be confirmed.'
          : 'Account deletion was not attempted because the roster, target, or disclosed cleanup could not be verified.',
      },
      recovery: attempted
        ? 'Do not retry deletion. Ask a Workspace admin to verify whether the exact account still exists before taking further action.'
        : 'Review the current roster and make a new preview before continuing.',
    };
  }

  private async planMemberResync(
    member: RosterMember,
    groupIds: DirectoryGroupIds,
  ): Promise<{ row: PreviewRow; workflow: ConfirmedRowWorkflow }> {
    const {
      roster,
      workspaceUserId,
      acmEmail,
      firstName,
      lastName,
      email,
      graduationYear,
    } = member;
    const workflow = await Workflow.preview('resync', {
      before: member,
      groupIds,
    });
    return {
      workflow,
      row: {
        index: 0,
        action: 'resync',
        workspaceUserId,
        acmEmail,
        changes: [],
        before: member,
        currentGroups: managedGroupAddresses(member),
        membershipChange: null,
        orgUnitChange: null,
        external: workflow.external,
        after: {
          ...assignmentInputs(member),
          roster,
          workspaceUserId,
          acmEmail,
          firstName,
          lastName,
          email,
          graduationYear,
        },
      },
    };
  }

  async previewSingle(
    snapshot: MemberSnapshot,
    action: SingleMemberAction,
    id: string | undefined,
    actor: string,
    actorEmail?: string,
  ): Promise<DirectoryPreviewState> {
    let groupIds: DirectoryGroupIds;
    let membership: string[] = [];
    let rosterTeams: DirectoryPreviewState['rosterTeams'] = [];
    let warnings: string[] = [];
    const rows: PreviewRow[] = [];
    const rowWorkflows: ConfirmedRowWorkflow[] = [];
    const removals: PreviewRemoval[] = [];
    const removalWorkflows: ConfirmedRemoval[] = [];
    if (action.startsWith('resync:')) {
      const edit = await this.directory.readEditMember(id!);
      groupIds = edit.groupIds;
      const { member } = edit;
      if (!isResyncRosterMember(member)) {
        throw new ConflictException(
          'Resolve the roster membership conflict before resyncing assignments.',
        );
      }
      const { row, workflow } = await this.planMemberResync(member, groupIds);
      rows.push(row);
      rowWorkflows.push(workflow);
    } else if (action.startsWith('remove:')) {
      const dataset = await this.directory.readRoster();
      ({ groupIds, membership } = dataset);
      if (snapshot.fullSnapshot || snapshot.members.length) {
        throw new ConflictException(
          'Single removal cannot include snapshot rows.',
        );
      }
      const targets = dataset.roster.members.filter(
        (member): member is RosterMember =>
          member.workspaceUserId === id && isManagedRoster(member.roster),
      );
      if (targets.length !== 1) {
        throw new ConflictException(
          'The account could not be verified as an unambiguous roster member. No deletion was planned.',
        );
      }
      if (!dataset.complete) {
        throw new ConflictException(
          'The roster could not be verified as complete. No deletion was planned.',
        );
      }
      const { removal, confirmed } = await this.previewMemberRemove(
        targets[0],
        groupIds,
        actor,
        actorEmail,
      );
      removals.push(removal);
      removalWorkflows.push(confirmed);
      warnings = dataset.roster.warnings;
      rosterTeams = dataset.roster.members.map(
        ({ workspaceUserId, teams }) => [workspaceUserId, teams] as const,
      );
    } else {
      const [desired] = snapshot.members;
      let listed: BoardDirectoryMember | undefined;
      if (action === 'create') {
        groupIds = await this.directory.readTargetGroups();
      } else {
        ({ member: listed, groupIds } = await this.directory.readEditMember(
          id!,
        ));
        if (
          (!desired.email &&
            (desired.email !== null || listed.email !== null)) ||
          (desired.graduationYear === null && listed.graduationYear !== null)
        ) {
          throw new ConflictException(
            `${snapshotLocation('$.members[0]', listed.acmEmail)}: Edit can leave an existing null personal email or graduation year unchanged, but cannot clear either field.`,
          );
        }
      }
      const address = this.validateMemberRowAddress(desired, 0);
      const resolved = await this.resolveMemberRow(
        desired,
        address,
        groupIds,
        (id, address) =>
          listed &&
          (id
            ? listed.workspaceUserId === id
            : listed.acmEmail.toLowerCase() === address?.toLowerCase())
            ? listed
            : undefined,
      );
      const { row, workflow } = await this.planMemberChange(
        desired,
        0,
        resolved,
        groupIds,
        !!listed &&
          listed.workspaceUserId === resolved.existing?.workspaceUserId,
        [],
        false,
      );
      if (action === 'create') {
        if (row.action !== 'create') {
          throw new ConflictException(
            'Explicit account creation intent is required.',
          );
        }
        await this.directory.assertGroupIds(groupIds);
      }
      rows.push(row);
      rowWorkflows.push(workflow);
    }
    return {
      groupIds,
      membership,
      rosterTeams,
      removalWorkflows,
      rowWorkflows,
      plan: {
        fullSnapshot: false,
        rows,
        removals,
        removalsBlocked: false,
        emptyFullSnapshot: false,
        warnings:
          rows[0]?.action === 'unresolved'
            ? [
                ...warnings,
                'Resolve all unresolved rows before applying this snapshot.',
              ]
            : warnings,
        removalWarning: this.deletionWarning,
      },
    };
  }

  async applySingle(
    state: DirectoryPreviewState,
    action: SingleMemberAction,
    markOperationStarted: () => void,
  ): Promise<DirectoryApplyResult> {
    const { plan, groupIds, membership } = state;
    const empty = { applied: [], failed: null, notAttempted: [] };
    let result: Awaited<ReturnType<MemberService['applyMemberChange']>>;
    if (action.startsWith('remove:')) {
      const [removal] = plan.removals;
      const confirmed = state.removalWorkflows[0];
      const { before, workflow } = confirmed;
      const rosterTeams = new Map(state.rosterTeams);
      let dataset: RosterDataset;
      try {
        dataset = await this.directory.readRoster();
        assertRosterBaseline(dataset, groupIds, membership, rosterTeams);
      } catch (error) {
        this.logApplyPreflightFailure('roster-verification', error);
        throw error;
      }
      this.checkRosterRemoval(
        dataset.roster.members.find(
          (member) => member.workspaceUserId === before.workspaceUserId,
        ) ?? null,
        confirmed,
      );
      markOperationStarted();
      result = await this.applyMemberChange(
        groupIds,
        { kind: 'removal', removal },
        workflow,
        {
          removal: { before, membership, rosterTeams },
        },
      );
    } else {
      this.assertRowsResolved(plan.rows);
      const [row] = plan.rows;
      const [workflow] = state.rowWorkflows;
      let member: BoardDirectoryMember | undefined;
      try {
        if (action !== 'create') {
          member = await this.readRowTarget(groupIds, row, workflow);
        }
        if (action.startsWith('resync:') && !workflow.assignments.length) {
          throw staleDirectoryPlan();
        }
      } catch (error) {
        this.logApplyPreflightFailure('target-verification', error, row);
        throw error;
      }
      if (!this.shouldApplyRow(row)) {
        return empty;
      }
      markOperationStarted();
      result = await this.applyMemberChange(
        groupIds,
        { kind: 'row', row },
        workflow,
        { member, singleCreate: action === 'create' },
      );
    }
    return 'failed' in result
      ? { ...empty, ...result }
      : { ...empty, applied: [result.applied] };
  }
}
