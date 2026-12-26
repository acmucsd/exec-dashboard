import { ConflictException, Logger } from '@nestjs/common';
import { SendEmailCommand } from '@aws-sdk/client-ses';
import { randomUUID } from 'node:crypto';
import { googleAdminClient } from '@modules/workflow/clients/google';
import { sesClient } from '@modules/workflow/clients/ses';
import { env } from '../../../env';
import { accountSetupTemplate } from '@modules/workflow/templates/accountSetupEmail';
import { isValidEmail } from '@lib/helpers';
import type { BoardDirectoryMember } from '@modules/domain/member/board-directory.service';
import {
  managedGroupAddresses,
  noMemberships,
} from '@modules/domain/member/managed-memberships';
import { DirectoryProvisioningError } from '@modules/domain/member/member.errors';
import type {
  MemberPreviewContext,
  MemberApplyContext,
} from '../types/MemberWorkflow';

const logger = new Logger('ProvisionWorkspaceAccount');

function workspaceResponseStatus(error: unknown) {
  return (error as { response?: { status?: unknown } })?.response?.status;
}

function logProvisioningFailure(
  stage: DirectoryProvisioningError['stage'],
  reason: string,
  status?: unknown,
  attempts?: number,
) {
  logger.debug({
    event: 'Workspace provisioning failed',
    stage,
    reason,
    ...(typeof status === 'number' &&
    Number.isInteger(status) &&
    status >= 100 &&
    status <= 599
      ? { upstreamStatus: status }
      : {}),
    ...(attempts === undefined ? {} : { attempts }),
  });
}

const ACCOUNT_READINESS_MAX_ATTEMPTS = 10;
const ACCOUNT_READINESS_RETRY_DELAY_MS = 2000;

export class ProvisionWorkspaceAccount {
  preview({ desired, address, location }: MemberPreviewContext) {
    const {
      firstName,
      lastName,
      email,
      graduationYear,
      position,
      githubUsername,
      discordUsername,
    } = desired!;
    if (!address || !email || !firstName.trim() || !lastName.trim()) {
      throw new ConflictException(
        `${location}: Requires a name and personal email for account creation.`,
      );
    }
    return {
      provision: { acmEmail: address, firstName, lastName, email },
      projected: {
        workspaceUserId: null,
        acmEmail: address,
        firstName,
        lastName,
        email,
        graduationYear,
        position,
        githubUsername,
        discordUsername,
        aliases: [],
        orgUnitPath: null,
        roster: null,
        team: null,
        ...noMemberships,
      },
    };
  }

  async run(context: MemberApplyContext) {
    const { preview, groupIds, record, setId, setStage, directory } = context;
    setStage('creation-preflight');
    const input = preview.provision!;
    const initial = {
      ...noMemberships,
      teams: preview.reconcile!.membershipChange!.target.teams,
    };
    directory.assertAllowedAddress(input.acmEmail);
    if (!input.email || !isValidEmail(input.email)) {
      throw new Error('A valid personal email is required for setup delivery');
    }
    if (
      !input.firstName.trim() ||
      !input.lastName.trim() ||
      [...input.firstName].length > 128 ||
      [...input.lastName].length > 128
    ) {
      throw new Error('A valid first and last name are required');
    }
    if (await directory.accountExists(input.acmEmail)) {
      throw new ConflictException(
        'Create target already exists; preview again.',
      );
    }

    const password = randomUUID();
    let id: string;
    await directory.assertGroupIds(groupIds);
    let insertReturned = false;
    let insertStatus: number | undefined;
    try {
      const response = await googleAdminClient.users.insert({
        requestBody: {
          primaryEmail: input.acmEmail,
          name: { givenName: input.firstName, familyName: input.lastName },
          password,
          changePasswordAtNextLogin: true,
        },
      });
      insertReturned = true;
      insertStatus = response.status;
      if (
        !response.data.id ||
        !/^[A-Za-z0-9_-]{1,256}$/.test(response.data.id) ||
        response.data.primaryEmail?.toLowerCase() !==
          input.acmEmail.toLowerCase()
      ) {
        throw new Error('Unverified create response');
      }
      id = response.data.id;
    } catch (error) {
      logProvisioningFailure(
        'create',
        insertReturned ? 'unverified-response' : 'api-failure',
        insertReturned ? insertStatus : workspaceResponseStatus(error),
      );
      throw new DirectoryProvisioningError(
        'Account creation outcome is ambiguous. Do not retry creation; contact a Workspace admin to verify whether the account exists.',
        'create',
        null,
      );
    }

    for (let attempt = 0; attempt < ACCOUNT_READINESS_MAX_ATTEMPTS; attempt++) {
      try {
        await googleAdminClient.users.update({
          userKey: id,
          requestBody: {},
        });
        break;
      } catch (error) {
        if (attempt === ACCOUNT_READINESS_MAX_ATTEMPTS - 1) {
          logProvisioningFailure(
            'readiness',
            'attempts-exhausted',
            workspaceResponseStatus(error),
            attempt + 1,
          );
          throw new DirectoryProvisioningError(
            'Account created but readiness was not confirmed; reconcile before continuing.',
            'readiness',
            id,
          );
        }
        await new Promise((resolve) =>
          setTimeout(resolve, ACCOUNT_READINESS_RETRY_DELAY_MS),
        );
      }
    }
    let member: BoardDirectoryMember;
    try {
      setId(id);
      record('account-created');
      const created = await directory.readMutationMember(
        id,
        input.acmEmail,
        groupIds,
      );
      if (managedGroupAddresses(created).length) {
        throw new Error('Created account initial memberships changed.');
      }
      member = await directory.updateMemberships(
        created,
        groupIds,
        initial,
        record,
      );
    } catch (error) {
      logProvisioningFailure(
        'membership',
        'membership-unconfirmed',
        workspaceResponseStatus(error),
      );
      throw new DirectoryProvisioningError(
        `Account created but membership verification failed; reconcile before continuing: ${error instanceof Error ? error.message : String(error)}`,
        'membership',
        id,
      );
    }
    await this.deliver(
      input.email,
      input.acmEmail,
      `${input.firstName} ${input.lastName}`,
      password,
      id,
    );
    context.member = member;
    record('setup-delivered');
  }

  private async deliver(
    recipient: string,
    acmEmail: string,
    fullName: string,
    password: string,
    id: string,
  ): Promise<void> {
    const { subject, body } = accountSetupTemplate({
      fullName,
      orgEmail: acmEmail,
      tempPassword: password,
    });
    let sendAttempted = false;
    try {
      if (!sesClient || !env.SES_SENDER) {
        throw new Error('SES delivery is not configured');
      }
      sendAttempted = true;
      await sesClient.send(
        new SendEmailCommand({
          Source: env.SES_SENDER,
          Destination: { ToAddresses: [recipient] },
          Message: {
            Subject: { Data: subject },
            Body: { Text: { Data: body } },
          },
        }),
      );
    } catch (error) {
      const status = (error as { $metadata?: { httpStatusCode?: unknown } })
        ?.$metadata?.httpStatusCode;
      logProvisioningFailure(
        'delivery',
        sendAttempted ? 'ses-send-failed' : 'ses-not-configured',
        sendAttempted ? status : undefined,
      );
      throw new DirectoryProvisioningError(
        'Account created but setup email delivery was not confirmed.',
        'delivery',
        id,
      );
    }
  }
}
