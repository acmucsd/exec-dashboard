import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BadGatewayException } from '@nestjs/common';
import { z } from 'zod';
import type { Member } from '@t/Member';
import { ACMTeam } from '@t/ACM';
import { env } from '../../../../env';
import type { Task, TaskPlan } from '../../types/Task';
import type {
  ExternalAssignment,
  ExternalAssignmentDetails,
} from '../../types/ExternalAssignment';

function kartanaAssignmentConfig() {
  const { KARTANA_API_SECRET: secret, KARTANA_INTERNAL_URL: baseUrl } = env;
  if (!secret) {
    throw new BadGatewayException(
      'KARTANA_API_SECRET is not configured. No Discord roles were changed.',
    );
  }
  if (!baseUrl) {
    throw new BadGatewayException(
      'KARTANA_INTERNAL_URL is not configured. No Discord roles were changed.',
    );
  }
  return { url: `${baseUrl}/assign`, Authorization: `Bearer ${secret}` };
}

const kartanaRequestTimeoutMs = 5000;

// Fetch forbids the JSON body Kartana expects on GET /assign.
function requestKartana(
  method: 'GET' | 'POST',
  url: string,
  body: string,
  authorization: string,
) {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const request = url.startsWith('https:') ? httpsRequest : httpRequest;
    const req = request(
      url,
      {
        method,
        signal: AbortSignal.timeout(kartanaRequestTimeoutMs),
        headers: {
          Authorization: authorization,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
      },
      (response) => {
        let responseBody = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => (responseBody += chunk));
        response.on('error', reject);
        response.on('end', () =>
          resolve({ status: response.statusCode ?? 0, body: responseBody }),
        );
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

const roleNames = z.array(z.string().min(1));
const previewResponse = z.object({
  message: z.string().min(1),
  assigned: roleNames,
  unAssigned: roleNames,
});
const previewError = z.object({ error: z.string() });
const applySuccess = z.object({ success: z.literal(true) });

type KartanaMember = Pick<Member, 'discordUsername' | 'team' | 'position'>;

export type KartanaAssignment = Pick<KartanaMember, 'team' | 'position'> & {
  username: string;
  changes: ExternalAssignmentDetails;
};

function skipReason({ team, discordUsername }: KartanaMember) {
  if (team === ACMTeam.Innovate) {
    return 'No Kartana roles are configured for Innovate; assignment skipped.';
  }
  if (!discordUsername) {
    return 'No Kartana role changes; a Discord username is unavailable.';
  }
}

const unknownOutcome =
  'Kartana could not confirm the Discord role outcome. Verify the member’s current roles before previewing again. No retry was attempted.';

type KartanaPlan = TaskPlan<
  ExternalAssignment<'kartana', KartanaAssignment>,
  ExternalAssignmentDetails
>;
type KartanaApplyContext = {
  assignment: KartanaAssignment;
  record: (change: string) => void;
};

export class AssignKartanaRoles implements Task<
  [member: KartanaMember],
  KartanaPlan,
  KartanaApplyContext
> {
  async preview(member: KartanaMember): Promise<KartanaPlan> {
    const skipped = skipReason(member);
    if (skipped) {
      return { description: skipped, unavailable: true };
    }

    const { discordUsername: username, team, position } = member;
    const payload = { username, team, position };
    const { url, Authorization } = kartanaAssignmentConfig();
    const response = await requestKartana(
      'GET',
      url,
      JSON.stringify(payload),
      Authorization,
    ).catch(() => {
      throw new BadGatewayException('Could not reach Kartana for preview.');
    });
    let body: unknown = null;
    try {
      body = JSON.parse(response.body);
    } catch {
      // Non-JSON responses are not valid previews.
    }
    if (response.status < 200 || response.status >= 300) {
      const error = previewError.safeParse(body);
      throw new BadGatewayException(
        `Kartana preview returned ${response.status}.${error.success ? ` ${error.data.error}` : ''}`,
      );
    }
    const message = z.object({ message: z.string() }).safeParse(body);
    if (
      message.success &&
      message.data.message.startsWith('No guild member found with username:')
    ) {
      throw new BadGatewayException(
        `Kartana could not find the Discord member for ${username}.`,
      );
    }
    const preview = previewResponse.safeParse(body);
    if (!preview.success) {
      throw new BadGatewayException(
        'Kartana preview did not confirm the requested Discord member and role changes.',
      );
    }

    const { assigned, unAssigned } = preview.data;
    const changes = { add: assigned.sort(), remove: unAssigned.sort() };
    const requiresConfirmation = assigned.length + unAssigned.length > 0;
    return {
      details: changes,
      payload: { service: 'kartana', payload: { ...payload, changes } },
      requiresConfirmation,
    };
  }

  async run({ assignment, record }: KartanaApplyContext) {
    const { username, team, position, changes } = assignment;
    const member = { discordUsername: username, team, position };
    if (
      JSON.stringify((await this.preview(member)).details) !==
      JSON.stringify(changes)
    ) {
      throw new Error(
        'Discord role changes no longer match the preview. No Discord changes were attempted.',
      );
    }
    const { url, Authorization } = kartanaAssignmentConfig();
    const applied = await requestKartana(
      'POST',
      url,
      JSON.stringify({ username, team, position }),
      Authorization,
    )
      .then(
        ({ status, body }) =>
          status === 200 && applySuccess.safeParse(JSON.parse(body)).success,
      )
      .catch(() => false);
    if (!applied) {
      throw new Error(unknownOutcome);
    }
    const pending = (await this.preview(member).catch(() => null))?.details;
    if (
      !pending ||
      changes.add.some((role) => pending.add.includes(role)) ||
      changes.remove.some((role) => pending.remove.includes(role))
    ) {
      throw new Error(unknownOutcome);
    }
    record('Kartana readback confirmed the planned Discord role changes');
  }
}
