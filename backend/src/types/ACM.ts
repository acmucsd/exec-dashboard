export enum ACMTeam {
  AI = 'AI',
  Cyber = 'Cyber',
  Development = 'Development',
  Events = 'Events',
  External = 'External',
  Finance = 'Finance',
  Hack = 'Hack',
  Hackathon = 'Hackathon',
  Innovate = 'Innovate',
  Membership = 'Membership',
  Outreach = 'Outreach',
  Projects = 'Projects',
  Exec = 'Exec',
  None = 'None', // teamless input for upstream integrations
}
export const TEAM_CHOICES = Object.values(ACMTeam);

export const MANAGED_ROSTERS = ['board', 'memberAtLarge', 'retired'] as const;
export type ManagedRoster = (typeof MANAGED_ROSTERS)[number];

export enum ACMCommunity {
  AI = 'AI',
  Cyber = 'Cyber',
  Hack = 'Hack',
  General = 'General',
}

export enum ACMPosition {
  President = 'President',
  VP = 'VP',
  Board = 'Board',
  Staff = 'Staff',
  Applicant = 'Applicant',
  MAL = 'Member at Large',
  Member = 'Member',
}
export const POSITION_CHOICES = Object.values(ACMPosition);

export function isExecutivePosition(position: string | null) {
  return position === ACMPosition.President || position === ACMPosition.VP;
}
