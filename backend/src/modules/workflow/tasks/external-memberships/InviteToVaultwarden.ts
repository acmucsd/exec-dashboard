import {
  taskFailure,
  taskSuccess,
  type Task,
  type TaskPlan,
  type TaskResult,
} from '../../types/Task';
import type { Member } from '@t/Member';
import { z } from 'zod';
import { env } from '../../../../env';

const loginResponseSchema = z.object({ access_token: z.string().min(1) });

function getTeamCredentials(team: Member['team']) {
  const credentials = env.VAULT_TEAM_CREDS;
  if (!credentials || !Object.hasOwn(credentials, team)) {
    throw new Error(
      'VAULT_TEAM_CREDS must contain an organization ID and first collection ID for the selected team.',
    );
  }
  const { organizationId, collections } = credentials[team];
  return { organizationId, collection: collections[0] };
}

export default class InviteToVaultwarden implements Task<
  [member: Member],
  TaskPlan<Member>,
  Member,
  TaskResult
> {
  label = 'Invite user to Vaultwarden';

  async preview(member: Member): Promise<TaskPlan<Member>> {
    await Promise.resolve();
    const { organizationId, collection } = getTeamCredentials(member.team);
    return {
      description: `Invite ${member.acmEmail} to Vaultwarden organization ${organizationId} with collection ${collection}.`,
      payload: member,
      requiresConfirmation: true,
    };
  }

  async run(member: Member): Promise<TaskResult> {
    const email = member.acmEmail;
    const { organizationId, collection } = getTeamCredentials(member.team);

    const {
      VAULT_ADMIN_PASSWORD: password,
      VAULT_ADMIN_USERNAME: username,
      VAULTWARDEN_INTERNAL_URL: baseUrl,
    } = env;
    if (!password) {
      throw new Error('Missing VAULT_ADMIN_PASSWORD value!');
    }
    if (!username) {
      throw new Error('Missing VAULT_ADMIN_USERNAME value!');
    }
    const VAULT_LOGIN_PAYLOAD = {
      grant_type: 'password',
      client_id: 'web',
      password,
      scope: 'api offline_access',
      username,
      device_identifier: '0',
      device_name: 'chrome',
      device_type: '0',
    };
    const VAULT_INVITE_PAYLOAD = {
      emails: [email],
      collections: [
        { id: collection, readOnly: true, hidePasswords: false, manage: false },
      ],
      permissions: { response: null },
      type: 2,
      groups: [],
      accessSecretsManager: false,
    };

    const fail = (message: string) =>
      taskFailure(this.label, {
        error: new Error(message),
        feedback: `Unable to invite ${email} to Vaultwarden!`,
      });

    if (!baseUrl) {
      return fail('Missing VAULTWARDEN_INTERNAL_URL value!');
    }
    try {
      const loginResponse = await fetch(`${baseUrl}/identity/connect/token`, {
        method: 'POST',
        body: new URLSearchParams(VAULT_LOGIN_PAYLOAD),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Bitwarden-Client-Name': 'web',
          'Bitwarden-Client-Version': '2026.6.0',
        },
      });

      if (loginResponse.status !== 200) {
        return fail(`Vaultwarden login failed (HTTP ${loginResponse.status}).`);
      }

      const token = loginResponseSchema.safeParse(
        await loginResponse.json().catch(() => null),
      );
      if (!token.success) {
        return fail('Vaultwarden login returned an invalid access token.');
      }

      const inviteResponse = await fetch(
        `${baseUrl}/api/organizations/${organizationId}/users/invite`,
        {
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token.data.access_token}`,
          },
          method: 'POST',
          body: JSON.stringify(VAULT_INVITE_PAYLOAD),
        },
      );

      if (inviteResponse.status !== 200) {
        return fail(
          `Vaultwarden invite failed (HTTP ${inviteResponse.status}).`,
        );
      }

      return taskSuccess(
        this.label,
        `Successfully invited ${email} to Vaultwarden!`,
      );
    } catch {
      return fail('Unable to complete the Vaultwarden request.');
    }
  }
}
