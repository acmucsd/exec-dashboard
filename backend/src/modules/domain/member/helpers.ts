import { isDeepStrictEqual } from 'node:util';
import {
  ACMPosition,
  ACMTeam,
  isExecutivePosition,
  POSITION_CHOICES,
} from '@t/ACM';
import { externalAssignments } from '@modules/workflow/constants/externalAssignments';
import {
  GW_GROUP_ROSTER,
  GW_GROUP_TEAM,
  type ManagedRoster,
  type SpecificTeam,
} from '@modules/workflow/constants/googleWorkspace';
import type {
  MemberExternalPreview,
  ProjectedMember,
  ReconciliationPlan,
} from '@modules/workflow/types/MemberWorkflow';
import type {
  BoardDirectoryMember,
  BoardDirectoryService,
} from './board-directory.service';
import {
  membershipFields,
  type DirectoryGroupIds,
} from './managed-memberships';
import { staleDirectoryPlan } from './member.errors';
import type { MemberSnapshotRecord } from './snapshot/memberSnapshot';

export function isManagedRoster(roster: unknown): roster is ManagedRoster {
  return typeof roster === 'string' && Object.hasOwn(GW_GROUP_ROSTER, roster);
}

export function isMemberAtLargeOrRetired(roster: unknown) {
  return roster === 'memberAtLarge' || roster === 'retired';
}

export function isSpecificTeam(team: string | null): team is SpecificTeam {
  return team !== null && Object.hasOwn(GW_GROUP_TEAM, team);
}

export function isAllowedPosition(position: string | null): boolean {
  return POSITION_CHOICES.some((choice: string) => choice === position);
}

export function hasValidRosterTeam(roster: unknown, team: string | null) {
  return !isMemberAtLargeOrRetired(roster) || !team;
}

export function hasValidExecPosition(
  team: string | null,
  position: string | null,
) {
  return team !== ACMTeam.Exec || isExecutivePosition(position);
}

export function hasValidRetiredPosition(
  roster: unknown,
  position: string | null,
) {
  return roster !== 'retired' || position === null;
}

export function hasRequiredMemberFormFields(row: MemberSnapshotRecord) {
  const validTeamPosition =
    row.team === ACMTeam.Exec
      ? hasValidExecPosition(row.team, row.position)
      : isSpecificTeam(row.team) &&
        row.position &&
        row.position !== String(ACMPosition.MAL);
  return Boolean(
    row.firstName.trim() &&
    row.lastName.trim() &&
    row.acmEmail &&
    (isMemberAtLargeOrRetired(row.roster)
      ? hasValidRosterTeam(row.roster, row.team)
      : (!row.roster || row.roster === 'board') && validTeamPosition),
  );
}

export function assertDirectoryMemberBaseline(
  member: BoardDirectoryMember | null,
  before: BoardDirectoryMember,
): asserts member is BoardDirectoryMember {
  if (
    !member ||
    member.workspaceUserId !== before.workspaceUserId ||
    member.acmEmail !== before.acmEmail ||
    member.rosters.length !== before.rosters.length ||
    before.rosters.some((roster) => !member.rosters.includes(roster)) ||
    member.teams.length !== before.teams.length ||
    before.teams.some((team) => !member.teams.includes(team)) ||
    JSON.stringify(member.derivedGroups) !==
      JSON.stringify(before.derivedGroups) ||
    JSON.stringify(member.protectedGroups) !==
      JSON.stringify(before.protectedGroups) ||
    member.orgUnitPath !== before.orgUnitPath
  ) {
    throw staleDirectoryPlan();
  }
}

export function assertRosterBaseline(
  dataset: Awaited<ReturnType<BoardDirectoryService['readRoster']>>,
  groupIds: DirectoryGroupIds,
  membership: readonly string[],
  rosterTeams?: ReadonlyMap<string, SpecificTeam[]>,
) {
  if (
    Object.entries(groupIds).some(
      ([group, id]) => dataset.groupIds[group] !== id,
    )
  ) {
    throw staleDirectoryPlan();
  }
  if (
    rosterTeams &&
    (!dataset.complete ||
      JSON.stringify([...membership].sort()) !==
        JSON.stringify(dataset.membership) ||
      dataset.roster.members.length !== rosterTeams.size ||
      dataset.roster.members.some(({ workspaceUserId, teams }) => {
        const expected = rosterTeams.get(workspaceUserId);
        return (
          teams.length !== expected?.length ||
          teams.some((team) => !expected.includes(team))
        );
      }))
  ) {
    throw staleDirectoryPlan();
  }
}

export function hasReconciliationChanges({
  changes,
  membershipChange,
  orgUnitChange,
}: ReconciliationPlan) {
  return !!(changes.length || membershipChange || orgUnitChange);
}

// Overlay only confirmed writes: fields left untouched must come from the current Directory read.
export function projectReconciliation(
  member: ProjectedMember,
  plan: ReconciliationPlan,
): ProjectedMember {
  const patch = Object.fromEntries(
    plan.changes.map(({ field, to }) => [field, to]),
  );
  const orgUnitPath = plan.orgUnitChange?.to ?? member.orgUnitPath;
  const position = Object.hasOwn(patch, 'position')
    ? (patch.position as string | null)
    : member.position;
  return {
    ...member,
    ...membershipFields(
      plan.membershipChange?.target ?? member,
      orgUnitPath,
      position,
    ),
    ...patch,
    orgUnitPath,
  };
}

export function assertReconciliationBaseline(
  member: BoardDirectoryMember,
  before: BoardDirectoryMember,
  desired: MemberSnapshotRecord,
  plan: ReconciliationPlan,
) {
  if (
    (desired.team === ACMTeam.Exec && member.position !== before.position) ||
    plan.changes.some(({ field, from }) => member[field] !== from)
  ) {
    throw staleDirectoryPlan();
  }
}

export type AssignmentInputs = Pick<
  BoardDirectoryMember,
  'roster' | 'team' | 'position' | 'githubUsername' | 'discordUsername'
>;

export function assignmentInputs({
  roster,
  team,
  position,
  githubUsername,
  discordUsername,
}: AssignmentInputs): AssignmentInputs {
  return { roster, team, position, githubUsername, discordUsername };
}

export function cleanupDisclosures(
  member: BoardDirectoryMember,
): MemberExternalPreview[] {
  return (
    Object.keys(externalAssignments) as (keyof typeof externalAssignments)[]
  ).map((service) => {
    const handler = externalAssignments[service];
    return {
      service,
      label: handler.label,
      account: 'username' in handler ? member[handler.username] : null,
      status: 'unavailable',
      description: `${handler.cleanup} Review outstanding access manually.`,
    };
  });
}

export function assertDeletionBaseline(
  current: BoardDirectoryMember | null,
  before: BoardDirectoryMember,
  disclosed: MemberExternalPreview[],
): asserts current is BoardDirectoryMember {
  assertDirectoryMemberBaseline(current, before);
  if (
    !isDeepStrictEqual(current.aliases, before.aliases) ||
    !isDeepStrictEqual(cleanupDisclosures(current), disclosed)
  ) {
    throw staleDirectoryPlan();
  }
}
