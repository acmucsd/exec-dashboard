import { isDeepStrictEqual } from 'node:util';
import { Logger } from '@nestjs/common';
import {
  assignmentInputs,
  hasReconciliationChanges,
  isAllowedPosition,
  isMemberAtLargeOrRetired,
  type AssignmentInputs,
} from '@modules/domain/member/helpers';
import {
  DirectoryAssignmentInputMismatchError,
  DirectoryExternalAssignmentError,
} from '@modules/domain/member/member.errors';
import { ACMPosition, ACMTeam } from '@t/ACM';
import type { Member } from '@t/Member';
import { externalAssignments } from '../constants/externalAssignments';
import type {
  ExternalAssignment,
  ExternalPreview,
} from '../types/ExternalAssignment';
import type {
  AssignmentStep,
  MemberApplyContext,
  MemberExternalPreview,
  MemberPreviewContext,
  MemberWorkflowPreview,
} from '../types/MemberWorkflow';
import type { Task, TaskPlan } from '../types/Task';
import { AssignGitHubMembership } from './external-memberships/AssignGitHubMembership';
import { AssignKartanaRoles } from './external-memberships/AssignKartanaRoles';

const logger = new Logger('AssignExternalMemberships');

export const externalMembershipTasks = [
  externalMembershipTask('github', new AssignGitHubMembership()),
  externalMembershipTask('kartana', new AssignKartanaRoles()),
] as const;

function assertAssignmentInputs(
  expected: AssignmentInputs,
  actual: AssignmentInputs,
) {
  const confirmed = assignmentInputs(expected);
  const readback = assignmentInputs(actual);
  const differences = (Object.keys(confirmed) as (keyof AssignmentInputs)[])
    .filter((field) => !isDeepStrictEqual(confirmed[field], readback[field]))
    .map((field) => ({
      field,
      expected: confirmed[field],
      observed: readback[field],
    }));
  if (differences.length) {
    logger.debug({
      message: 'Workspace assignment inputs differ from the confirmed preview',
      differences,
    });
    throw new DirectoryAssignmentInputMismatchError(
      'The Workspace profile or roster no longer matches the confirmed assignments.',
    );
  }
}

type AssignmentMember = Pick<
  Member,
  'team' | 'position' | 'githubUsername' | 'discordUsername'
>;

type AutomaticService = Exclude<
  keyof typeof externalAssignments,
  'vaultwarden'
>;

function logProviderFailure(
  provider: AutomaticService,
  phase: 'preview' | 'apply',
  error: unknown,
  partialChangeCount?: number,
) {
  const status = (error as { status?: unknown })?.status;
  logger.debug({
    event: 'External assignment failed',
    provider,
    phase,
    ...(typeof status === 'number' &&
    Number.isInteger(status) &&
    status >= 100 &&
    status <= 599
      ? { upstreamStatus: status }
      : {}),
    ...(partialChangeCount === undefined ? {} : { partialChangeCount }),
  });
}

type ExternalMembershipTask<
  Service extends AutomaticService,
  Payload,
  Details,
> = Required<
  Task<
    [member: AssignmentMember],
    TaskPlan<ExternalAssignment<Service, Payload>, Details>,
    { assignment: Payload; record: (change: string) => void }
  >
>;

function externalMembershipTask<
  Service extends AutomaticService,
  Payload,
  Details,
>(
  service: Service,
  task: ExternalMembershipTask<NoInfer<Service>, Payload, Details>,
) {
  return {
    preview: (
      context: MemberPreviewContext,
      previewPlan: MemberWorkflowPreview,
    ) => previewExternalAssignment(context, previewPlan, service, task),
    run: (context: MemberApplyContext) =>
      runExternalAssignment(context, service, task),
  };
}

async function previewExternalAssignment<
  Service extends AutomaticService,
  Payload,
  Details,
>(
  { before }: MemberPreviewContext,
  { projected }: MemberWorkflowPreview,
  service: Service,
  task: ExternalMembershipTask<Service, Payload, Details>,
) {
  const external: ExternalPreview<Service, Details>[] = [];
  const assignments: ExternalAssignment<Service, Payload>[] = [];
  if (!projected) {
    return { external, assignments };
  }
  const { label, username, cleanup } = externalAssignments[service];
  const account = projected[username];
  const disclosure = { service, label, account };
  const oldAccount = before?.[username];
  if (oldAccount && oldAccount !== account) {
    external.push({
      ...disclosure,
      account: oldAccount,
      status: 'manual-review',
      description:
        'Previous username. Review its access manually; the dashboard will not revoke it based on a username.',
    });
  }
  const { roster, team, position, githubUsername, discordUsername } = projected;
  if (isMemberAtLargeOrRetired(roster)) {
    external.push({
      ...disclosure,
      status: 'unavailable',
      description:
        roster === 'memberAtLarge' && service !== 'github'
          ? `${cleanup} Retain Member at Large access and verify manually.`
          : `${cleanup} Review managed access manually.`,
    });
  } else if (
    roster !== 'board' ||
    !team ||
    position === ACMPosition.MAL ||
    !isAllowedPosition(position) ||
    !account?.trim()
  ) {
    external.push({
      ...disclosure,
      status: 'unavailable',
      description: !account?.trim()
        ? 'No username was provided to verify this account.'
        : 'A specific Board team and position are required for reconciliation.',
    });
  } else {
    const input = {
      team: team === ACMTeam.Exec ? ACMTeam.None : team,
      position: position as ACMPosition,
      githubUsername: githubUsername ?? '',
      discordUsername: discordUsername ?? '',
    };
    try {
      const {
        description,
        details,
        payload: step,
        requiresConfirmation,
        unavailable,
      } = await task.preview(input);
      const planned = !unavailable && step && requiresConfirmation !== false;
      external.push({
        ...disclosure,
        description,
        details,
        status: unavailable ? 'unavailable' : planned ? 'planned' : 'no-work',
      });
      if (planned) {
        assignments.push(step);
      }
    } catch (error) {
      logProviderFailure(service, 'preview', error);
      external.push({
        ...disclosure,
        status: 'unavailable',
        description:
          'The integration could not verify the account or preview its changes.',
      });
    }
  }
  return { external, assignments };
}

async function runExternalAssignment<
  Service extends AutomaticService,
  Payload,
  Details,
>(
  context: MemberApplyContext,
  service: Service,
  task: ExternalMembershipTask<Service, Payload, Details>,
): Promise<void> {
  const step = context.preview.assignments.find(
    (step) => step.service === service,
  );
  if (!step) {
    return;
  }
  const { external, setStage } = context;
  setStage('external-assignment');
  const outcome = external.find(
    ({ service, status }) =>
      service === step.service && status === 'not-attempted',
  )!;
  const partialChanges: string[] = [];
  const record = (change: string) => partialChanges.push(change);
  try {
    // The registry pairs this service tag with the same payload in preview and apply.
    await task.run({ assignment: step.payload as Payload, record });
    outcome.status = 'completed';
  } catch (error) {
    logProviderFailure(service, 'apply', error, partialChanges.length);
    outcome.status = 'failed-or-unknown';
    outcome.partialChanges = partialChanges;
    throw new DirectoryExternalAssignmentError(
      `${outcome.label} failed or could not be confirmed.`,
    );
  }
}

export class AssignExternalMemberships {
  async preview(context: MemberPreviewContext, preview: MemberWorkflowPreview) {
    const { projected, reconcile } = preview;
    if (
      !projected ||
      (context.skipUnchangedAssignments &&
        context.before?.rosters.length &&
        reconcile &&
        !hasReconciliationChanges(reconcile))
    ) {
      return {};
    }

    const fragments = await Promise.all(
      externalMembershipTasks.map((task) => task.preview(context, preview)),
    );
    const assignments = fragments.flatMap<AssignmentStep>(
      (fragment) => fragment.assignments,
    );
    const external = fragments.flatMap<MemberExternalPreview>(
      (fragment) => fragment.external,
    );
    return { assignments, external };
  }

  async run(context: MemberApplyContext) {
    const { preview, member, groupIds, setStage, directory } = context;
    if (!preview.assignments.length) {
      return;
    }
    setStage('external-verification');
    const current = preview.reconcile
      ? await directory.readMutationMember(
          member!.workspaceUserId,
          member!.acmEmail,
          groupIds,
        )
      : member!;
    assertAssignmentInputs(preview.projected!, current);
    for (const task of externalMembershipTasks) {
      await task.run(context);
    }
  }
}
