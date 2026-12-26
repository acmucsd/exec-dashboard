import { ConflictException, Injectable } from '@nestjs/common';
import {
  GW_GROUP_ROSTER,
  type SpecificTeam,
} from '@modules/workflow/constants/googleWorkspace';
import {
  type BoardDirectoryMember,
  BoardDirectoryService,
} from '../board-directory.service';
import { assertRosterBaseline, isManagedRoster } from '../helpers';
import { membershipEntry } from '../managed-memberships';
import { staleDirectoryPlan } from '../member.errors';
import {
  MemberService,
  type AppliedMemberOperation,
  type DirectoryApplyResult,
  type DirectoryPreviewState,
  type MemberOperation,
  type PreviewRow,
  type RosterMember,
} from '../member.service';
import type { MemberSnapshot } from './memberSnapshot';

function omittedMembers(
  members: BoardDirectoryMember[],
  included: ReadonlySet<string | null>,
) {
  return members.filter(
    (member): member is RosterMember =>
      isManagedRoster(member.roster) && !included.has(member.workspaceUserId),
  );
}

function assertOmissions(
  { plan, removalWorkflows }: DirectoryPreviewState,
  current: BoardDirectoryMember[],
) {
  const included = new Set(plan.rows.map((row) => row.workspaceUserId));
  const actual = omittedMembers(current, included);
  const expected = new Map(
    removalWorkflows.map(({ before }) => [
      before.workspaceUserId,
      before.roster,
    ]),
  );
  if (
    actual.length !== expected.size ||
    actual.some(
      (member) => expected.get(member.workspaceUserId) !== member.roster,
    )
  ) {
    throw staleDirectoryPlan();
  }
}

function advanceRowRoster(
  row: PreviewRow,
  workspaceUserId: string,
  membership: string[],
  rosterTeams: Map<string, SpecificTeam[]>,
) {
  const change = row.membershipChange!;
  rosterTeams.set(workspaceUserId, change.target.teams);
  for (const { group } of change.remove) {
    if (!Object.values(GW_GROUP_ROSTER).includes(group)) {
      continue;
    }
    const entry = membership.findIndex((value) => {
      const [address, type, id] = JSON.parse(value) as string[];
      return address === group && type === 'USER' && id === workspaceUserId;
    });
    if (entry < 0) {
      throw new Error('Missing confirmed roster membership');
    }
    membership.splice(entry, 1);
  }
  for (const { group } of change.add) {
    if (!Object.values(GW_GROUP_ROSTER).includes(group)) {
      continue;
    }
    membership.push(
      membershipEntry(group, {
        type: 'USER',
        id: workspaceUserId,
        email: row.acmEmail,
        role: 'MEMBER',
      }),
    );
  }
}

function advanceRemovalRoster(
  workspaceUserId: string,
  membership: string[],
  rosterTeams: Map<string, SpecificTeam[]>,
) {
  rosterTeams.delete(workspaceUserId);
  for (let offset = membership.length - 1; offset >= 0; offset--) {
    const [, type, id] = JSON.parse(membership[offset]) as string[];
    if (type === 'USER' && id === workspaceUserId) {
      membership.splice(offset, 1);
    }
  }
}

/** Owns snapshot batch planning, preflight, and row-first execution, not confirmation or locking. */
@Injectable()
export class MemberSnapshotService {
  constructor(
    private readonly directory: BoardDirectoryService,
    private readonly members: MemberService,
  ) {}

  async preview(
    snapshot: MemberSnapshot,
    actor: string,
    actorEmail?: string,
  ): Promise<DirectoryPreviewState> {
    const { roster, groupIds, membership, complete } =
      await this.directory.readRoster();
    const byId = new Map(
      roster.members.map((member) => [member.workspaceUserId, member]),
    );
    const byAddress = new Map(
      roster.members.map((member) => [member.acmEmail.toLowerCase(), member]),
    );
    const resolvedIds = new Set<string>();
    const addresses = new Set<string>();
    const rows: PreviewRow[] = [];
    const rowWorkflows: DirectoryPreviewState['rowWorkflows'] = [];
    for (const [index, desired] of snapshot.members.entries()) {
      const target = this.members.validateMemberRowAddress(desired, index);
      if (target.address) {
        const key = target.address.toLowerCase();
        if (addresses.has(key)) {
          throw new ConflictException(
            `${target.location}: Duplicate account address.`,
          );
        }
        addresses.add(key);
      }
      const resolved = await this.members.resolveMemberRow(
        desired,
        target,
        groupIds,
        (id, address) =>
          id
            ? byId.get(id)
            : address
              ? byAddress.get(address.toLowerCase())
              : undefined,
      );
      const id = resolved.existing?.workspaceUserId;
      if (id !== undefined) {
        if (resolvedIds.has(id)) {
          throw new ConflictException(
            `${resolved.location}: Duplicate resolved Workspace user.`,
          );
        }
        resolvedIds.add(id);
      }
      const { row, workflow } = await this.members.planMemberChange(
        desired,
        index,
        resolved,
        groupIds,
        id !== undefined && byId.has(id),
        roster.warnings,
        true,
      );
      rows.push(row);
      rowWorkflows.push(workflow);
    }
    const fullSnapshot = snapshot.fullSnapshot === true;
    const emptyFullSnapshot = fullSnapshot && rows.length === 0;
    const hasUnresolvedRows = rows.some((row) => row.action === 'unresolved');
    const removalsBlocked =
      fullSnapshot && (emptyFullSnapshot || hasUnresolvedRows || !complete);
    const removals: DirectoryPreviewState['plan']['removals'] = [];
    const removalWorkflows: DirectoryPreviewState['removalWorkflows'] = [];
    if (fullSnapshot && !removalsBlocked) {
      for (const before of omittedMembers(roster.members, resolvedIds)) {
        const { removal, confirmed } = await this.members.previewMemberRemove(
          before,
          groupIds,
          actor,
          actorEmail,
        );
        removals.push(removal);
        removalWorkflows.push(confirmed);
      }
    }
    return {
      groupIds,
      membership,
      rosterTeams: roster.members.map(
        ({ workspaceUserId, teams }) => [workspaceUserId, teams] as const,
      ),
      removalWorkflows,
      rowWorkflows,
      plan: {
        fullSnapshot,
        rows,
        removals,
        removalsBlocked,
        emptyFullSnapshot,
        warnings:
          hasUnresolvedRows && !removalsBlocked
            ? [
                ...roster.warnings,
                'Resolve all unresolved rows before applying this snapshot.',
              ]
            : roster.warnings,
        removalWarning: this.members.deletionWarning,
      },
    };
  }

  private async preflight(state: DirectoryPreviewState) {
    const { plan, groupIds, rowWorkflows, removalWorkflows, membership } =
      state;
    const rosterTeams = new Map(state.rosterTeams);
    if (plan.removalsBlocked) {
      throw new ConflictException(
        'The full snapshot is not safe to apply. Preview again.',
      );
    }
    this.members.assertRowsResolved(plan.rows);
    const dataset = await this.directory.readRoster();
    assertRosterBaseline(
      dataset,
      groupIds,
      membership,
      plan.fullSnapshot || removalWorkflows.length ? rosterTeams : undefined,
    );
    if (plan.fullSnapshot) {
      assertOmissions(state, dataset.roster.members);
    }
    const listed = new Map(
      dataset.roster.members.map((member) => [member.workspaceUserId, member]),
    );
    for (const row of plan.rows) {
      await this.members.checkRosterRow(
        row,
        rowWorkflows[row.index],
        groupIds,
        listed,
        dataset.roster.warnings,
      );
    }
    for (const confirmed of removalWorkflows) {
      this.members.checkRosterRemoval(
        listed.get(confirmed.before.workspaceUserId) ?? null,
        confirmed,
      );
    }
    return rosterTeams;
  }

  async run(
    state: DirectoryPreviewState,
    markOperationStarted: () => void,
  ): Promise<DirectoryApplyResult> {
    const rosterTeams = await this.preflight(state);
    const { plan, groupIds, membership } = state;
    const operations: MemberOperation[] = [
      ...plan.rows
        .filter((row) => this.members.shouldApplyRow(row))
        .map((row) => ({ kind: 'row' as const, row })),
      ...plan.removals.map((removal) => ({
        kind: 'removal' as const,
        removal,
      })),
    ];
    const removals = new Map(
      state.removalWorkflows.map((confirmed) => [
        confirmed.before.workspaceUserId,
        confirmed,
      ]),
    );
    const applied: AppliedMemberOperation[] = [];
    for (const [index, operation] of operations.entries()) {
      const earlierChanges = applied.length > 0;
      markOperationStarted();
      let result: Awaited<ReturnType<MemberService['applyMemberChange']>>;
      if (operation.kind === 'row') {
        result = await this.members.applyMemberChange(
          groupIds,
          operation,
          state.rowWorkflows[operation.row.index],
          { earlierChanges },
        );
      } else {
        const { before, workflow } = removals.get(
          operation.removal.workspaceUserId,
        )!;
        result = await this.members.applyMemberChange(
          groupIds,
          operation,
          workflow,
          {
            removal: { before, membership, rosterTeams },
          },
        );
      }
      if ('failed' in result) {
        return {
          applied,
          ...result,
          notAttempted: operations.slice(index + 1),
        };
      }
      const { workspaceUserId } = result.applied;
      try {
        if (operation.kind === 'removal') {
          advanceRemovalRoster(
            operation.removal.workspaceUserId,
            membership,
            rosterTeams,
          );
        } else if (
          plan.removals.length &&
          operation.row.membershipChange &&
          workspaceUserId
        ) {
          advanceRowRoster(
            operation.row,
            workspaceUserId,
            membership,
            rosterTeams,
          );
        }
      } catch (error) {
        const failure =
          operation.kind === 'removal'
            ? this.members.memberRemovalFailure(result.applied, error)
            : this.members.memberRowFailure(
                result.applied,
                error,
                'roster-verification',
                earlierChanges,
              );
        return {
          applied,
          ...failure,
          notAttempted: operations.slice(index + 1),
        };
      }
      applied.push(result.applied);
    }
    return { applied, failed: null, notAttempted: [] };
  }
}
