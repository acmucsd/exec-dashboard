import { isDeepStrictEqual } from 'node:util';
import { githubClient } from '../../clients/github';
import { GITHUB_TEAM } from '../../constants/github';
import { ACMPosition, ACMTeam } from '@t/ACM';
import type { Member } from '@t/Member';
import { env } from '../../../../env';
import type { Task, TaskPlan } from '../../types/Task';
import type { ExternalAssignment } from '../../types/ExternalAssignment';

type GitHubMember = Pick<Member, 'team' | 'position' | 'githubUsername'>;
type Membership = { role: string; state: string | null } | null;
type GitHubChange = { from: Membership } & (
  | { target: 'organization'; role: 'admin' | 'member' }
  | { target: 'team'; role: 'maintainer' | 'member' }
);
export type GitHubAssignment = {
  org: string;
  teamSlug: string;
  username: string;
  userId: number;
  changes: GitHubChange[];
};

type Destination = Omit<GitHubAssignment, 'userId' | 'changes'>;

function destination({ team, githubUsername }: GitHubMember) {
  const teamSlug = GITHUB_TEAM[team];
  if (!teamSlug) {
    return null;
  }
  if (!env.GITHUB_ORG || !env.GITHUB_TOKEN) {
    throw new Error('GitHub membership is not configured.');
  }
  return { org: env.GITHUB_ORG, teamSlug, username: githubUsername };
}

async function readMembership(
  { org, teamSlug, username }: Destination,
  target: GitHubChange['target'],
): Promise<Membership> {
  try {
    const { data } =
      target === 'organization'
        ? await githubClient.rest.orgs.getMembershipForUser({ org, username })
        : await githubClient.rest.teams.getMembershipForUserInOrg({
            org,
            team_slug: teamSlug,
            username,
          });
    return { role: data.role, state: data.state ?? null };
  } catch (error) {
    if ((error as { status?: number })?.status === 404) {
      return null;
    }
    throw error;
  }
}

async function readUserId(username: string) {
  const { data } = await githubClient.rest.users.getByUsername({ username });
  if (!data.id || data.login.toLowerCase() !== username.toLowerCase()) {
    throw new Error('GitHub username does not match the resolved account.');
  }
  return data.id;
}

async function assign(
  { org, teamSlug, username }: Destination,
  change: GitHubChange,
) {
  if (change.target === 'organization') {
    await githubClient.rest.orgs.setMembershipForUser({
      org,
      username,
      role: change.role,
    });
  } else {
    await githubClient.rest.teams.addOrUpdateMembershipForUserInOrg({
      org,
      team_slug: teamSlug,
      username,
      role: change.role,
    });
  }
}

type GitHubPlan = TaskPlan<ExternalAssignment<'github', GitHubAssignment>>;
type GitHubApplyContext = {
  assignment: GitHubAssignment;
  record: (change: string) => void;
};

export class AssignGitHubMembership implements Task<
  [member: GitHubMember],
  GitHubPlan,
  GitHubApplyContext
> {
  async preview(member: GitHubMember): Promise<GitHubPlan> {
    const target = destination(member);
    if (!target) {
      return {
        description:
          member.team === ACMTeam.Innovate
            ? 'No GitHub destination is configured for Innovate; assignment skipped.'
            : 'No GitHub organization or team changes are configured.',
      };
    }

    const vp = member.position === ACMPosition.VP;
    const [org, team] = await Promise.all([
      readMembership(target, 'organization'),
      readMembership(target, 'team'),
    ]);
    const changes: GitHubChange[] = [
      { target: 'organization', role: vp ? 'admin' : 'member', from: org },
      { target: 'team', role: vp ? 'maintainer' : 'member', from: team },
    ];
    const approved = changes.filter(({ role, from }) => role !== from?.role);
    const { username, teamSlug } = target;
    return {
      description: approved.length
        ? approved
            .map(({ target: kind, from, role }) => {
              const name = kind === 'organization' ? target.org : teamSlug;
              return from
                ? `Change GitHub ${kind} ${name} role from ${from.role} to ${role}.`
                : `Add to GitHub ${kind} ${name} as ${role}.`;
            })
            .join('\n')
        : 'No GitHub organization or team changes needed.',
      payload: approved.length
        ? {
            service: 'github',
            payload: {
              ...target,
              userId: await readUserId(username),
              changes: approved,
            },
          }
        : undefined,
    };
  }

  async run({ assignment, record }: GitHubApplyContext) {
    for (const change of assignment.changes) {
      if (
        (await readUserId(assignment.username)) !== assignment.userId ||
        !isDeepStrictEqual(
          await readMembership(assignment, change.target),
          change.from,
        )
      ) {
        throw new Error('GitHub membership target changed; preview again.');
      }
      await assign(assignment, change);
      if (
        (await readUserId(assignment.username)) !== assignment.userId ||
        (await readMembership(assignment, change.target))?.role !== change.role
      ) {
        throw new Error(
          'GitHub did not confirm the planned membership change.',
        );
      }
      record(
        `GitHub ${change.target} ${change.target === 'organization' ? assignment.org : assignment.teamSlug}`,
      );
    }
  }
}
