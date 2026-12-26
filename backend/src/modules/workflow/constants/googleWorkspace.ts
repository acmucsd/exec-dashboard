import {
  ACMPosition,
  ACMTeam,
  isExecutivePosition,
  type ManagedRoster,
} from '@t/ACM';

export type { ManagedRoster } from '@t/ACM';

export const GW_GROUP_BOARD = 'acm-board@acmucsd.org';
export const GW_GROUP_MEMBER_AT_LARGE = 'acm-memberatlarge@acmucsd.org';
export const GW_GROUP_ROSTER = {
  board: GW_GROUP_BOARD,
  memberAtLarge: GW_GROUP_MEMBER_AT_LARGE,
  retired: 'acm-retired@acmucsd.org',
} satisfies Record<ManagedRoster, string>;
export const GW_GROUP_EXEC = 'acm-executive@acmucsd.org';
export const GW_GROUP_GENERAL = 'acm-general@acmucsd.org';
export const GW_GROUP_STAFF = 'acm-staff@acmucsd.org';
export type SpecificTeam = Exclude<ACMTeam, ACMTeam.Exec | ACMTeam.None>;
export const GW_GROUP_TEAM: Record<SpecificTeam, string> = {
  [ACMTeam.AI]: 'acm-ai@acmucsd.org',
  [ACMTeam.Cyber]: 'acm-cyber@acmucsd.org',
  [ACMTeam.Development]: 'acm-development@acmucsd.org',
  [ACMTeam.Events]: 'acm-events@acmucsd.org',
  [ACMTeam.External]: 'acm-external@acmucsd.org',
  [ACMTeam.Finance]: 'acm-finance@acmucsd.org',
  [ACMTeam.Hack]: 'acm-hack@acmucsd.org',
  [ACMTeam.Hackathon]: 'acm-hackathon@acmucsd.org',
  [ACMTeam.Innovate]: 'acm-innovate@acmucsd.org',
  [ACMTeam.Membership]: 'acm-membership@acmucsd.org',
  [ACMTeam.Outreach]: 'acm-outreach@acmucsd.org',
  [ACMTeam.Projects]: 'acm-projects@acmucsd.org',
};

export const GW_ORG_MAL = '/Member at Large';
export const GW_ORG_RETIRED = '/Retired';
export const GW_ORG_SUSPENDED = '/Suspended';
export const GW_ORG_TEAM: Record<ACMTeam, string | null> = {
  [ACMTeam.AI]: '/AI',
  [ACMTeam.Cyber]: '/Cyber',
  [ACMTeam.Development]: '/General Board/Development',
  [ACMTeam.Events]: '/General Board/Events',
  [ACMTeam.External]: '/General Board/External',
  [ACMTeam.Finance]: '/General Board/Finance',
  [ACMTeam.Hack]: '/Hack',
  [ACMTeam.Hackathon]: '/General Board/Hackathon',
  [ACMTeam.Innovate]: null,
  [ACMTeam.Membership]: '/General Board/Membership',
  [ACMTeam.Outreach]: '/General Board/Outreach',
  [ACMTeam.Projects]: '/General Board/Projects',
  [ACMTeam.Exec]: '/',
  [ACMTeam.None]: '/',
};

export const GW_GROUP_POLICY = [
  GW_GROUP_GENERAL,
  GW_GROUP_EXEC,
  GW_GROUP_STAFF,
];
const generalBoardExemptions = new Set([
  ACMTeam.AI,
  ACMTeam.Cyber,
  ACMTeam.Hack,
  ACMTeam.Innovate,
]);

export function workspacePolicyGroups(
  roster: ManagedRoster,
  team: ACMTeam | null,
  position: string | null,
) {
  if (roster !== 'board') {
    return [];
  }
  return [
    ...(!team || !generalBoardExemptions.has(team) ? [GW_GROUP_GENERAL] : []),
    ...(isExecutivePosition(position) ? [GW_GROUP_EXEC] : []),
    ...(position === ACMPosition.Staff ? [GW_GROUP_STAFF] : []),
  ];
}

export function workspaceOrgUnit(roster: ManagedRoster, team: ACMTeam | null) {
  if (roster === 'memberAtLarge') {
    return GW_ORG_MAL;
  }
  if (roster === 'retired') {
    return GW_ORG_RETIRED;
  }
  return team ? GW_ORG_TEAM[team] : null;
}
