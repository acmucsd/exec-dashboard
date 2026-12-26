import type { admin_directory_v1 } from 'googleapis';
import {
  GW_GROUP_POLICY,
  GW_GROUP_ROSTER,
  GW_GROUP_TEAM,
  GW_ORG_TEAM,
  type ManagedRoster,
  type SpecificTeam,
} from '@modules/workflow/constants/googleWorkspace';
import { ACMTeam, isExecutivePosition } from '@t/ACM';

export const rosterEntries = Object.entries(GW_GROUP_ROSTER) as [
  ManagedRoster,
  string,
][];
export const teamEntries = Object.entries(GW_GROUP_TEAM) as [
  SpecificTeam,
  string,
][];
export const managedAddresses = [
  ...[...rosterEntries, ...teamEntries].map(([, group]) => group),
  ...GW_GROUP_POLICY,
];

export type MembershipRole = 'MEMBER' | 'OWNER' | 'MANAGER';

export function readMembershipRole(
  role: string | null | undefined,
): MembershipRole {
  if (role === 'MEMBER' || role === 'OWNER' || role === 'MANAGER') {
    return role;
  }
  throw new Error('Invalid managed group membership role');
}

export function readManagedMemberships(
  roles: Map<string, MembershipRole>,
): ManagedMemberships {
  return {
    rosters: rosterEntries
      .filter(([, group]) => roles.get(group) === 'MEMBER')
      .map(([roster]) => roster),
    teams: teamEntries
      .filter(([, group]) => roles.get(group) === 'MEMBER')
      .map(([team]) => team),
    derivedGroups: GW_GROUP_POLICY.filter(
      (group) => roles.get(group) === 'MEMBER',
    ),
    protectedGroups: managedAddresses.flatMap((group) => {
      const role = roles.get(group);
      return role && role !== 'MEMBER' ? [{ group, role }] : [];
    }),
  };
}

export interface ManagedMemberships {
  rosters: ManagedRoster[];
  teams: SpecificTeam[];
  derivedGroups: string[];
  protectedGroups: { group: string; role: Exclude<MembershipRole, 'MEMBER'> }[];
}

export const noMemberships: ManagedMemberships = {
  rosters: [],
  teams: [],
  derivedGroups: [],
  protectedGroups: [],
};

export type DirectoryGroupIds = Record<string, string>;

type MembershipChange = { group: string; groupId: string };

export function managedGroupAddresses({
  rosters,
  teams,
  derivedGroups,
  protectedGroups,
}: ManagedMemberships) {
  return [
    ...new Set([
      ...rosters.map((roster) => GW_GROUP_ROSTER[roster]),
      ...teams.map((team) => GW_GROUP_TEAM[team]),
      ...derivedGroups,
      ...protectedGroups.map(({ group }) => group),
    ]),
  ];
}

export function managedMembershipChanges(
  groups: DirectoryGroupIds,
  before: ManagedMemberships,
  after: ManagedMemberships,
) {
  const from = managedGroupAddresses(before);
  const to = managedGroupAddresses(after);
  const changes = (addresses: string[]): MembershipChange[] =>
    addresses.map((group) => ({ group, groupId: groups[group] }));
  return {
    add: changes(to.filter((group) => !from.includes(group))),
    remove: changes(from.filter((group) => !to.includes(group))),
  };
}

export function membershipFields(
  memberships: ManagedMemberships,
  orgUnitPath: string | null,
  position: string | null,
) {
  const { rosters, teams } = memberships;
  const conflict =
    rosters.length > 1 ||
    (rosters.length && rosters[0] !== 'board'
      ? teams.length > 0
      : teams.length > 1);
  const roster = conflict ? ('conflict' as const) : (rosters[0] ?? null);
  const team = conflict
    ? null
    : (teams[0] ??
      (roster === 'board' &&
      orgUnitPath === GW_ORG_TEAM[ACMTeam.Exec] &&
      isExecutivePosition(position)
        ? ACMTeam.Exec
        : null));
  return { ...memberships, roster, team };
}

export function membershipEntry(
  group: string,
  entry: admin_directory_v1.Schema$Member,
) {
  return JSON.stringify([
    group,
    entry.type ?? '',
    entry.id ?? '',
    entry.email?.toLowerCase() ?? '',
    entry.role ?? '',
  ]);
}
