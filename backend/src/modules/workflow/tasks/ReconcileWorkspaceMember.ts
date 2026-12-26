import { ConflictException } from '@nestjs/common';
import { ACMTeam } from '@t/ACM';
import type { BoardDirectoryMember } from '@modules/domain/member/board-directory.service';
import {
  hasReconciliationChanges,
  hasValidExecPosition,
  hasValidRetiredPosition,
  hasValidRosterTeam,
  isManagedRoster,
  isSpecificTeam,
  projectReconciliation,
} from '@modules/domain/member/helpers';
import {
  managedMembershipChanges,
  noMemberships,
  type ManagedMemberships,
} from '@modules/domain/member/managed-memberships';
import type { MemberSnapshotRecord } from '@modules/domain/member/snapshot/memberSnapshot';
import {
  GW_GROUP_ROSTER,
  GW_GROUP_TEAM,
  workspaceOrgUnit,
  workspacePolicyGroups,
} from '../constants/googleWorkspace';
import {
  profileFields,
  type MemberPreviewContext,
  type MemberApplyContext,
  type MemberWorkflowPreview,
} from '../types/MemberWorkflow';

function desiredMemberships(
  row: MemberSnapshotRecord,
  before: BoardDirectoryMember | null,
  location: string,
): ManagedMemberships {
  const { team } = row;
  const selectingExec = team === ACMTeam.Exec;
  const specificTeam = isSpecificTeam(team) ? team : null;
  if (team && !selectingExec && !specificTeam) {
    throw new ConflictException(`${location}: Must name a Board team.`);
  }
  if (!hasValidExecPosition(team, row.position)) {
    throw new ConflictException(`${location}: Exec requires President or VP.`);
  }
  if (row.roster === 'conflict') {
    if (before?.roster !== 'conflict' || team || !before.rosters.length) {
      throw new ConflictException(
        `${location}: Does not match an existing roster conflict.`,
      );
    }
    return before;
  }
  if (!row.roster && before?.roster === 'conflict') {
    if (team) {
      throw new ConflictException(
        `${location}: Must explicitly select a roster to resolve the conflict.`,
      );
    }
    return before;
  }
  const roster =
    row.roster ?? (isManagedRoster(before?.roster) ? before.roster : 'board');
  if (!hasValidRosterTeam(roster, team)) {
    throw new ConflictException(
      `${location}: Cannot combine ${roster} and a specific team.`,
    );
  }
  if (!hasValidRetiredPosition(roster, row.position)) {
    throw new ConflictException(
      `${location}: Requires a null position for Retired.`,
    );
  }
  if (row.intent?.action === 'create' && roster === 'board' && !team) {
    throw new ConflictException(
      `${location}: Requires a Board team, Member at Large, or Retired for account creation.`,
    );
  }
  const protectedGroups = before?.protectedGroups ?? [];
  const rosterGroup = GW_GROUP_ROSTER[roster];
  const teamGroup = specificTeam ? GW_GROUP_TEAM[specificTeam] : null;
  const admin = protectedGroups.find(
    ({ group }) => group === rosterGroup || group === teamGroup,
  );
  if (admin) {
    throw new ConflictException(
      `${location}: The account holds the ${admin.role} role in ${admin.group} and cannot also be assigned MEMBER there.`,
    );
  }
  const teams =
    roster !== 'board' || selectingExec
      ? []
      : specificTeam
        ? [specificTeam]
        : (before?.teams ?? []);
  if (teams.length > 1) {
    throw new ConflictException(
      `${location}: Must explicitly select a Board team to resolve the conflict.`,
    );
  }
  return {
    rosters: [roster],
    teams,
    protectedGroups,
    derivedGroups: workspacePolicyGroups(
      roster,
      teams[0] ?? null,
      row.position,
    ),
  };
}

export class ReconcileWorkspaceMember {
  preview(
    { before, desired, groupIds, location, verifyLink }: MemberPreviewContext,
    { projected }: MemberWorkflowPreview,
  ) {
    const row = desired!;
    const target = desiredMemberships(row, before, location!);
    verifyLink?.();
    const diff = managedMembershipChanges(
      groupIds,
      before ?? noMemberships,
      target,
    );
    const membershipChange =
      projected && (diff.add.length || diff.remove.length)
        ? { ...diff, target }
        : null;
    const desiredOU =
      target.rosters.length === 1 && target !== before
        ? workspaceOrgUnit(
            target.rosters[0],
            row.team === ACMTeam.Exec
              ? ACMTeam.Exec
              : (target.teams[0] ?? null),
          )
        : null;
    if (before && desiredOU && !before.orgUnitPath) {
      throw new ConflictException(
        `${location}: Current Workspace organizational unit could not be verified.`,
      );
    }
    const orgUnitChange =
      desiredOU && projected && projected.orgUnitPath !== desiredOU
        ? { from: projected.orgUnitPath, to: desiredOU }
        : null;
    const changes = before
      ? profileFields
          .filter((field) => before[field] !== row[field])
          .map((field) => ({ field, from: before[field], to: row[field] }))
      : [];
    const reconcile = { changes, membershipChange, orgUnitChange };
    return {
      reconcile,
      projected: projected && projectReconciliation(projected, reconcile),
    };
  }

  async run({
    preview,
    groupIds,
    member: verifiedMember,
    record,
    setStage,
    directory,
  }: MemberApplyContext) {
    let member = verifiedMember!;
    const plan = preview.reconcile!;
    const { membershipChange, orgUnitChange } = plan;
    const creating = !!preview.provision;
    if (!creating && !hasReconciliationChanges(plan)) {
      return;
    }
    const changeMemberships = (expected: BoardDirectoryMember) => {
      setStage('membership');
      return directory.updateMemberships(
        expected,
        groupIds,
        membershipChange!.target,
        record,
      );
    };
    if (!creating && membershipChange) {
      member = await changeMemberships(member);
    }
    const projected = preview.projected!;
    const patch = Object.fromEntries(
      creating
        ? profileFields
            .filter((field) => member[field] !== projected[field])
            .map((field) => [field, projected[field]])
        : plan.changes.map(({ field, to }) => [field, to]),
    );
    if (Object.keys(patch).length) {
      setStage('profile');
      await directory.patchProfile(member, patch);
      record('profile-updated');
    }
    if (creating) {
      await changeMemberships({ ...member, ...patch });
    }
    if (orgUnitChange) {
      setStage('org-unit');
      await directory.moveOrgUnit(member, orgUnitChange.from, orgUnitChange.to);
      record(`Organizational unit moved to ${orgUnitChange.to}`);
    }
  }
}
