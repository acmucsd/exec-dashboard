import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { admin_directory_v1 } from 'googleapis';
import { setTimeout as delay } from 'node:timers/promises';
import { isValidEmail } from '@lib/helpers';
import { googleAdminClient } from '@modules/workflow/clients/google';
import { verifiedGroupId } from '@lib/google';
import {
  GW_GROUP_POLICY,
  GW_GROUP_ROSTER,
  type ManagedRoster,
} from '@modules/workflow/constants/googleWorkspace';
import type { ACMTeam } from '@t/ACM';
import { env } from '../../../env';
import { isAllowedPosition } from './helpers';
import {
  managedAddresses,
  managedMembershipChanges,
  membershipEntry,
  membershipFields,
  readManagedMemberships,
  readMembershipRole,
  rosterEntries,
  teamEntries,
  type DirectoryGroupIds,
  type ManagedMemberships,
  type MembershipRole,
} from './managed-memberships';
import {
  DirectoryDeletionUnconfirmedError,
  DirectoryMembershipChangeError,
  DirectoryOrgUnitReadbackMismatchError,
  DirectoryOrgUnitWriteUnconfirmedError,
  DirectoryProfileRejectedError,
  DirectoryProfileWriteUnconfirmedError,
  DirectoryStalePreconditionError,
} from './member.errors';
import { validateMemberSnapshot } from './snapshot/memberSnapshot';

const ORG_UNIT_READBACK_DELAYS_MS = [500, 1000, 2000];

export function assertWorkspaceUserId(id: string): void {
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(id)) {
    throw new Error('Invalid Workspace user ID');
  }
}

function isDirectoryNotFound(error: unknown): boolean {
  const failure = error as { code?: unknown; response?: { status?: unknown } };
  return failure?.code === 404 || failure?.response?.status === 404;
}

function isDirectoryProfileRejection(error: unknown, workspaceUserId: string) {
  const response = (
    error as {
      response?: {
        status?: unknown;
        url?: unknown;
        redirected?: unknown;
        config?: { method?: unknown };
      };
    }
  )?.response;

  return (
    response?.status === 400 &&
    response.config?.method === 'PATCH' &&
    response.redirected === false &&
    response.url ===
      `https://admin.googleapis.com/admin/directory/v1/users/${workspaceUserId}`
  );
}

export interface BoardDirectoryMember extends ManagedMemberships {
  workspaceUserId: string;
  acmEmail: string;
  aliases: string[];
  orgUnitPath: string | null;
  firstName: string;
  lastName: string;
  email: string | null;
  discordUsername: string | null;
  githubUsername: string | null;
  roster: ManagedRoster | 'conflict' | null;
  team: ACMTeam | null;
  position: string | null;
  graduationYear: number | null;
}

type ProfilePatch = Partial<
  Omit<
    BoardDirectoryMember,
    | keyof ManagedMemberships
    | 'workspaceUserId'
    | 'acmEmail'
    | 'aliases'
    | 'orgUnitPath'
    | 'roster'
    | 'team'
  >
>;

/** Reads and mutates Workspace users and managed groups through Directory. */
@Injectable()
export class BoardDirectoryService {
  private async readGroupId(group: string) {
    const { data } = await googleAdminClient.groups.get(
      { groupKey: group },
      { retry: false },
    );

    return verifiedGroupId(data, group);
  }

  private async readGroupIds(): Promise<DirectoryGroupIds> {
    const keys = managedAddresses;
    const ids = [] as [string, string][];
    for (let offset = 0; offset < keys.length; offset += 5) {
      ids.push(
        ...(await Promise.all(
          keys
            .slice(offset, offset + 5)
            .map(async (key): Promise<[string, string]> => [
              key,
              await this.readGroupId(key),
            ]),
        )),
      );
    }
    if (new Set(ids.map(([, id]) => id)).size !== keys.length) {
      throw new Error('Managed group identities overlap');
    }
    return Object.fromEntries(ids);
  }

  /** Get all direct group members */
  private async listGroup(groupId: string) {
    const entries: admin_directory_v1.Schema$Member[] = [];
    let pageToken: string | undefined;
    do {
      const { data } = await googleAdminClient.members.list(
        {
          groupKey: groupId,
          includeDerivedMembership: false,
          maxResults: 200,
          pageToken,
        },
        { retry: false },
      );
      entries.push(...(data.members ?? []));
      pageToken = data.nextPageToken ?? undefined;
    } while (pageToken);
    return entries;
  }

  async list() {
    return (await this.readRoster()).roster;
  }

  /** Builds the visible roster */
  async readRoster() {
    const domain = env.GOOGLE_ALLOWED_DOMAIN;
    const groupIds = await this.readGroupIds();
    const warnings: string[] = [];
    let complete = true;

    const rosterUsers = new Map<
      string,
      { email?: string | null; roles: Map<string, MembershipRole> }
    >();
    const membership: string[] = [];

    await Promise.all(
      rosterEntries.map(async ([, address]) => {
        const seen = new Set<string>();
        for (const entry of await this.listGroup(groupIds[address])) {
          membership.push(membershipEntry(address, entry));
          if (entry.type !== 'USER' || !entry.id) {
            if (entry.type !== 'GROUP' && entry.type !== 'CUSTOMER') {
              complete = false;
            }
            warnings.push(
              `Unsupported ${address} entry: ${entry.email ?? entry.id ?? 'unknown'}`,
            );
            continue;
          }
          if (
            entry.email &&
            entry.email.split('@').pop()?.toLowerCase() !== domain
          ) {
            warnings.push(`External ${address} entry: ${entry.email}`);
            continue;
          }
          assertWorkspaceUserId(entry.id);
          if (seen.has(entry.id)) {
            throw new Error(`Duplicate user ID ${entry.id} in ${address}`);
          }
          seen.add(entry.id);
          const user = rosterUsers.get(entry.id) ?? {
            email: entry.email,
            roles: new Map<string, MembershipRole>(),
          };
          user.roles.set(address, readMembershipRole(entry.role));
          rosterUsers.set(entry.id, user);
        }
      }),
    );

    for (const [id, { roles }] of rosterUsers) {
      if (![...roles.values()].includes('MEMBER')) {
        rosterUsers.delete(id);
      }
    }

    const readUsers = async () => {
      const users = new Map<string, admin_directory_v1.Schema$User>();
      if (!rosterUsers.size) {
        return users;
      }
      let pageToken: string | undefined;
      do {
        const { data }: { data: admin_directory_v1.Schema$Users } =
          await googleAdminClient.users.list(
            {
              domain,
              projection: 'custom',
              customFieldMask: 'ACMBoard',
              fields:
                'nextPageToken,users(id,primaryEmail,aliases,nonEditableAliases,orgUnitPath,name(givenName,familyName),customSchemas)',
              maxResults: 500,
              pageToken,
            },
            { retry: false },
          );
        for (const user of data.users ?? []) {
          if (!user.id || !rosterUsers.has(user.id)) {
            continue;
          }
          if (users.has(user.id)) {
            throw new Error(`Duplicate Directory user ID ${user.id}`);
          }
          users.set(user.id, user);
        }
        pageToken = data.nextPageToken ?? undefined;
      } while (pageToken);
      return users;
    };

    const readOtherGroups = async () => {
      const addresses = [
        ...teamEntries.map(([, address]) => address),
        ...GW_GROUP_POLICY,
      ];
      for (let offset = 0; offset < addresses.length; offset += 4) {
        await Promise.all(
          addresses.slice(offset, offset + 4).map(async (address) => {
            for (const entry of await this.listGroup(groupIds[address])) {
              if (entry.type !== 'USER' || !entry.id) {
                continue;
              }
              const user = rosterUsers.get(entry.id);
              if (!user) {
                continue;
              }
              if (user.roles.has(address)) {
                throw new Error(
                  `Duplicate roster user membership in ${address}`,
                );
              }
              user.roles.set(address, readMembershipRole(entry.role));
            }
          }),
        );
      }
    };

    const [users] = await Promise.all([readUsers(), readOtherGroups()]);
    const members: BoardDirectoryMember[] = [];
    const entries = [...rosterUsers];
    for (let offset = 0; offset < entries.length; offset += 5) {
      await Promise.all(
        entries.slice(offset, offset + 5).map(async ([id, entry]) => {
          const user = users.get(id) ?? (await this.getUser(id));
          if (!user) {
            complete = false;
            warnings.push(`Unavailable roster user: ${entry.email ?? id}`);
            return;
          }
          if (
            user.id !== id ||
            !user.primaryEmail ||
            !isValidEmail(user.primaryEmail)
          ) {
            throw new Error(
              'Roster user has a missing or mismatched Directory identity',
            );
          }
          if (user.primaryEmail.split('@')[1].toLowerCase() !== domain) {
            warnings.push(`External roster user: ${user.primaryEmail}`);
            return;
          }
          const member = this.mapUser(
            user,
            readManagedMemberships(entry.roles),
          );
          members.push(member);
          if (member.roster === 'conflict') {
            complete = false;
            warnings.push(
              `Conflicting managed memberships for ${member.acmEmail}: ${[...member.rosters.map((roster) => GW_GROUP_ROSTER[roster]), ...member.teams].join(', ')}`,
            );
          }
        }),
      );
    }

    members.sort((a, b) =>
      a.workspaceUserId < b.workspaceUserId
        ? -1
        : a.workspaceUserId > b.workspaceUserId
          ? 1
          : 0,
    );

    return {
      groupIds,
      roster: { members, warnings: warnings.sort() },
      complete,
      membership: membership.sort(),
    };
  }

  /** Loads a roster member and the group IDs needed to plan an edit */
  async readEditMember(workspaceUserId: string) {
    assertWorkspaceUserId(workspaceUserId);
    const groupIds = await this.readGroupIds();
    const member = await this.resolveUser(workspaceUserId, groupIds);
    if (!member?.rosters.length) {
      throw new NotFoundException('Roster member not found.');
    }
    return { member, groupIds };
  }

  async readTargetGroups() {
    return this.readGroupIds();
  }

  /** Fetches a workspace user with details */
  private async getUser(key: string, fields?: string) {
    try {
      const { data } = await googleAdminClient.users.get(
        {
          userKey: key,
          projection: 'custom',
          customFieldMask: 'ACMBoard',
          fields,
        },
        { retry: false },
      );
      return data;
    } catch (error) {
      if (isDirectoryNotFound(error)) {
        return null;
      }
      throw error;
    }
  }

  async accountExists(key: string) {
    return !!(await this.getUser(key, 'id'));
  }

  /** Resolves a user's managed group memberships */
  async resolveUser(
    key: string,
    groupIds: DirectoryGroupIds,
  ): Promise<BoardDirectoryMember | null> {
    const user = await this.getUser(key);
    if (!user) {
      return null;
    }
    if (
      !user.id ||
      !user.primaryEmail ||
      !isValidEmail(user.primaryEmail) ||
      user.primaryEmail.split('@')[1].toLowerCase() !==
        env.GOOGLE_ALLOWED_DOMAIN ||
      (key.includes('@')
        ? user.primaryEmail.toLowerCase() !== key.toLowerCase()
        : user.id !== key)
    ) {
      throw new ConflictException(
        'Resolved user does not match the exact requested Workspace identity',
      );
    }
    const id = user.id;
    assertWorkspaceUserId(id);
    const memberships = await this.readMemberships(id, groupIds);
    const current = await this.getUser(id);
    if (
      current?.id !== id ||
      current.primaryEmail?.toLowerCase() !== user.primaryEmail.toLowerCase()
    ) {
      throw new ConflictException(
        'Workspace identity changed during membership read',
      );
    }
    return this.mapUser(current, memberships);
  }

  /** Returns a user’s membership role in a group, or null if no membership exists */
  private async directMembershipRole(id: string, groupId: string) {
    try {
      const { data } = await googleAdminClient.members.get(
        { groupKey: groupId, memberKey: id },
        { retry: false },
      );
      if (
        data.id !== id ||
        data.type !== 'USER' ||
        (data.email &&
          data.email.split('@').pop()?.toLowerCase() !==
            env.GOOGLE_ALLOWED_DOMAIN)
      ) {
        throw new Error('Group membership identity mismatch');
      }
      return readMembershipRole(data.role);
    } catch (error) {
      if (isDirectoryNotFound(error)) {
        return null;
      }
      throw error;
    }
  }

  /** Reads direct roles across managed groups in batches and classifies them */
  private async readMemberships(id: string, groupIds: DirectoryGroupIds) {
    const roles = new Map<string, MembershipRole>();
    for (let offset = 0; offset < managedAddresses.length; offset += 5) {
      await Promise.all(
        managedAddresses.slice(offset, offset + 5).map(async (group) => {
          const role = await this.directMembershipRole(id, groupIds[group]);
          if (role !== null) {
            roles.set(group, role);
          }
        }),
      );
    }
    return readManagedMemberships(roles);
  }

  /** Fetches by stable ID and rejects the target if its ID or primary address no longer matches. */
  private async renameUser(
    id: string,
    address: string,
    fields = 'id,primaryEmail',
  ) {
    const user = await this.getUser(id, fields);
    if (
      user?.id !== id ||
      user.primaryEmail?.toLowerCase() !== address.toLowerCase()
    ) {
      throw new DirectoryStalePreconditionError(
        'Workspace identity changed; preview again.',
      );
    }
    return user;
  }

  /** Rechecks the planned user and group identities and loads current memberships before a write */
  async readMutationMember(
    id: string,
    address: string,
    groupIds: DirectoryGroupIds,
    { recheckProfile = false } = {},
  ) {
    assertWorkspaceUserId(id);
    this.assertAllowedAddress(address);
    const fields =
      'id,primaryEmail,aliases,nonEditableAliases,orgUnitPath,name,customSchemas';
    const user = await this.renameUser(id, address, fields);
    const memberships = await this.readMemberships(id, groupIds);
    await this.assertGroupIds(groupIds);
    const current = recheckProfile
      ? await this.renameUser(id, address, fields)
      : user;
    return this.mapUser(current, memberships);
  }

  async updateMemberships(
    expected: BoardDirectoryMember,
    groupIds: DirectoryGroupIds,
    desired: ManagedMemberships,
    record: (change: string) => void,
  ) {
    const { add, remove } = managedMembershipChanges(
      groupIds,
      expected,
      desired,
    );
    const { workspaceUserId: id, acmEmail } = expected;
    let attempted = false;
    try {
      for (const [present, changes] of [
        [false, remove],
        [true, add],
      ] as const) {
        for (const { group, groupId } of changes) {
          if (
            (await this.readGroupId(group)) !== groupId ||
            (await this.directMembershipRole(id, groupId)) !==
              (present ? null : 'MEMBER')
          ) {
            throw new DirectoryStalePreconditionError(
              'Membership target changed; preview again.',
            );
          }
          await this.renameUser(id, acmEmail);
          // shortcut: promotions can race this read and DELETE, use a conditional DELETE if Google documents one.
          if (
            !present &&
            (await this.directMembershipRole(id, groupId)) !== 'MEMBER'
          ) {
            throw new DirectoryStalePreconditionError(
              'Membership target changed; preview again.',
            );
          }
          attempted = true;
          if (present) {
            await googleAdminClient.members.insert({
              groupKey: groupId,
              requestBody: { email: acmEmail, role: 'MEMBER' },
            });
          } else {
            await googleAdminClient.members.delete({
              groupKey: groupId,
              memberKey: id,
            });
          }
          record(`${present ? 'added' : 'removed'} ${group}`);
        }
      }
      if (!attempted) {
        return expected;
      }
      const actual = await this.readMemberships(id, groupIds);
      await this.renameUser(id, acmEmail);
      const remaining = managedMembershipChanges(groupIds, actual, desired);
      if (
        remaining.add.length ||
        remaining.remove.length ||
        JSON.stringify(actual.protectedGroups) !==
          JSON.stringify(desired.protectedGroups)
      ) {
        throw new DirectoryMembershipChangeError(true);
      }
      return {
        ...expected,
        ...membershipFields(actual, expected.orgUnitPath, expected.position),
      };
    } catch (error) {
      if (attempted && !(error instanceof DirectoryMembershipChangeError)) {
        throw new DirectoryMembershipChangeError();
      }
      throw error;
    }
  }

  async moveOrgUnit(
    expected: BoardDirectoryMember,
    from: string | null,
    to: string,
  ) {
    const { workspaceUserId: id, acmEmail } = expected;
    const fields = 'id,primaryEmail,orgUnitPath';
    const current = await this.renameUser(id, acmEmail, fields);
    if (
      !current.orgUnitPath ||
      (from !== null && current.orgUnitPath !== from)
    ) {
      throw new DirectoryStalePreconditionError(
        'Workspace organizational unit changed; preview again.',
      );
    }
    if (current.orgUnitPath === to) {
      return;
    }
    await googleAdminClient.users.update(
      { userKey: id, requestBody: { orgUnitPath: to } },
      { retry: false },
    );
    for (const wait of ORG_UNIT_READBACK_DELAYS_MS) {
      await delay(wait);
      const updated = await this.renameUser(id, acmEmail, fields).catch(
        (error: unknown) => {
          if (error instanceof DirectoryStalePreconditionError) {
            throw new DirectoryOrgUnitWriteUnconfirmedError();
          }
          throw error;
        },
      );
      if (updated.orgUnitPath === to) {
        return;
      }
      if (updated.orgUnitPath !== current.orgUnitPath) {
        break;
      }
    }
    throw new DirectoryOrgUnitReadbackMismatchError();
  }

  async deleteAccount({ workspaceUserId: id, acmEmail }: BoardDirectoryMember) {
    assertWorkspaceUserId(id);
    this.assertAllowedAddress(acmEmail);
    let attempted = false;
    try {
      await this.renameUser(id, acmEmail);
      attempted = true;
      const { status } = await googleAdminClient.users.delete(
        { userKey: id },
        // Handle non-2xx ourselves so Google Auth cannot replay the DELETE on 401/403.
        {
          retry: false,
          redirect: 'error',
          validateStatus: () => true,
        },
      );
      if (status !== 204 || (await this.getUser(id, 'id')) !== null) {
        throw new DirectoryDeletionUnconfirmedError();
      }
    } catch (error) {
      if (attempted) {
        throw new DirectoryDeletionUnconfirmedError();
      }
      throw error;
    }
  }

  async patchProfile(expected: BoardDirectoryMember, patch: ProfilePatch) {
    const fields: Record<string, string> = {
      email: 'personalEmail',
      discordUsername: 'discordUsername',
      githubUsername: 'githubUsername',
      position: 'position',
      graduationYear: 'graduationYear',
    };
    const name: Record<string, string> = {};
    const custom: Record<string, string | number | null> = {};
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'firstName' || key === 'lastName') {
        if (typeof value !== 'string') {
          throw new Error(`Invalid profile field ${key}`);
        }
        name[key === 'firstName' ? 'givenName' : 'familyName'] = value;
      } else {
        if (!Object.hasOwn(fields, key) || value === undefined) {
          throw new Error(`Invalid profile field ${key}`);
        }
        custom[fields[key]] = value;
      }
    }
    const {
      firstName,
      lastName,
      email,
      discordUsername,
      githubUsername,
      position,
      graduationYear,
    } = expected;
    if (
      !validateMemberSnapshot({
        members: [
          {
            firstName,
            lastName,
            email,
            discordUsername,
            githubUsername,
            position,
            graduationYear,
            ...patch,
          },
        ],
      }).valid
    ) {
      throw new Error('Invalid Directory profile patch');
    }
    const user = await this.renameUser(
      expected.workspaceUserId,
      expected.acmEmail,
      [
        'id',
        'primaryEmail',
        ...(Object.keys(name).length ? ['name'] : []),
        ...(Object.keys(custom).length ? ['customSchemas'] : []),
      ].join(','),
    );
    const current = this.mapUser(user, expected);
    if (
      Object.keys(patch).some((field) => current[field] !== expected[field])
    ) {
      throw new DirectoryStalePreconditionError(
        'Workspace profile changed; preview again.',
      );
    }
    try {
      await googleAdminClient.users.patch({
        userKey: expected.workspaceUserId,
        requestBody: {
          ...(Object.keys(name).length ? { name } : {}),
          ...(Object.keys(custom).length
            ? { customSchemas: { ACMBoard: custom } }
            : {}),
        },
      });
    } catch (error) {
      if (isDirectoryProfileRejection(error, expected.workspaceUserId)) {
        throw new DirectoryProfileRejectedError();
      }
      throw new DirectoryProfileWriteUnconfirmedError();
    }
  }

  /** Validates ACMBoard fields and combines the profile and memberships into a Directory member */
  private mapUser(
    user: admin_directory_v1.Schema$User,
    memberships: ManagedMemberships,
  ): BoardDirectoryMember {
    if (!user.id || !user.primaryEmail) {
      throw new Error(
        'Directory user has an invalid ID or missing primary email',
      );
    }
    assertWorkspaceUserId(user.id);
    const schema: unknown = user.customSchemas?.ACMBoard;
    if (
      schema != null &&
      (typeof schema !== 'object' || Array.isArray(schema))
    ) {
      throw new Error('Invalid ACMBoard schema');
    }
    const fields = (schema ?? {}) as Record<string, unknown>;
    const text = (key: string): string | null => {
      const value = fields[key];
      if (value == null) {
        return null;
      }
      if (typeof value !== 'string') {
        throw new Error(`Invalid ACMBoard.${key}`);
      }
      return value;
    };
    const position = text('position');
    const year = fields.graduationYear;
    if (position !== null && !isAllowedPosition(position)) {
      throw new Error('Invalid ACMBoard.position');
    }
    if (
      year != null &&
      (typeof year !== 'number' || !Number.isSafeInteger(year))
    ) {
      throw new Error('Invalid ACMBoard.graduationYear');
    }
    const orgUnitPath = user.orgUnitPath ?? null;
    return {
      workspaceUserId: user.id,
      acmEmail: user.primaryEmail,
      aliases: [
        ...new Set([
          ...(user.aliases ?? []),
          ...(user.nonEditableAliases ?? []),
        ]),
      ].sort(),
      orgUnitPath,
      firstName: user.name?.givenName ?? '',
      lastName: user.name?.familyName ?? '',
      email: text('personalEmail'),
      discordUsername: text('discordUsername'),
      githubUsername: text('githubUsername'),
      ...membershipFields(memberships, orgUnitPath, position),
      position,
      graduationYear: year == null ? null : year,
    };
  }

  async assertGroupIds(expected: DirectoryGroupIds) {
    if (
      JSON.stringify(await this.readGroupIds()) !== JSON.stringify(expected)
    ) {
      throw new DirectoryStalePreconditionError(
        'Group identities changed; preview again.',
      );
    }
  }

  assertAllowedAddress(address: string): void {
    if (
      !isValidEmail(address) ||
      address.split('@')[1].toLowerCase() !== env.GOOGLE_ALLOWED_DOMAIN
    ) {
      throw new ConflictException(
        'Account address is outside the allowed Workspace domain',
      );
    }
  }
}
