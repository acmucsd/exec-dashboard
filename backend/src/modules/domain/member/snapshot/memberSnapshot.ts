import { z } from 'zod';
import { isValidEmail } from '@lib/helpers';
import { MANAGED_ROSTERS, TEAM_CHOICES } from '@t/ACM';
import {
  hasValidExecPosition,
  hasValidRetiredPosition,
  hasValidRosterTeam,
  isAllowedPosition,
  isMemberAtLargeOrRetired,
} from '../helpers';

export function memberStringWithMaxLength(max: number, base = z.string()) {
  return base.refine((value) => [...value].length <= max, {
    message: `Must be at most ${max} characters.`,
    abort: true,
  });
}

function snapshotString(max: number) {
  return memberStringWithMaxLength(
    max,
    z.string().refine((value) => value.trim() !== '', {
      message: 'Must not be blank.',
      abort: true,
    }),
  );
}

export function snapshotAccountEmail(row: unknown): string | undefined {
  if (!row || typeof row !== 'object') {
    return;
  }
  const intent = 'intent' in row ? row.intent : null;
  if (
    intent &&
    typeof intent === 'object' &&
    'action' in intent &&
    intent.action === 'create' &&
    'acmEmail' in intent &&
    typeof intent.acmEmail === 'string' &&
    isValidEmail(intent.acmEmail)
  ) {
    return intent.acmEmail;
  }
  if (
    'acmEmail' in row &&
    typeof row.acmEmail === 'string' &&
    isValidEmail(row.acmEmail)
  ) {
    return row.acmEmail;
  }
}

export function snapshotLocation(path: string, accountEmail?: string) {
  return accountEmail ? `${accountEmail} (${path})` : path;
}

const snapshotEmail = snapshotString(256).refine(
  isValidEmail,
  'Must be an exact email address without surrounding whitespace.',
);

export const memberRequiredFieldSchemas = {
  firstName: snapshotString(128),
  lastName: snapshotString(128),
  team: snapshotString(64).refine(
    (value) => TEAM_CHOICES.some((choice: string) => choice === value),
    'Must be an allowed team.',
  ),
  position: snapshotString(64).refine(
    isAllowedPosition,
    'Must be an allowed position.',
  ),
  yearGraduating: z.number().refine(Number.isInteger, 'Must be an integer.'),
  email: snapshotEmail,
};

const workspaceUserId = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,256}$/, 'Invalid Workspace user ID.');
const intent = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('link'), workspaceUserId }),
  z.strictObject({ action: z.literal('create'), acmEmail: snapshotEmail }),
]);
const memberSchema = z
  .strictObject({
    workspaceUserId: workspaceUserId.optional(),
    acmEmail: snapshotEmail.nullable().default(null),
    firstName: memberStringWithMaxLength(128),
    lastName: memberStringWithMaxLength(128),
    email: z.union([snapshotEmail, z.literal('')]).nullable(),
    discordUsername: memberStringWithMaxLength(128).nullable().default(null),
    githubUsername: memberStringWithMaxLength(128).nullable().default(null),
    roster: z.enum([...MANAGED_ROSTERS, 'conflict']).optional(),
    team: memberRequiredFieldSchemas.team.nullable().default(null),
    position: memberRequiredFieldSchemas.position.nullable(),
    graduationYear: z
      .number()
      .refine(Number.isSafeInteger, 'Must be a safe integer.')
      .nullable(),
    intent: intent.optional(),
  })
  .refine((row) => hasValidRosterTeam(row.roster, row.team), {
    path: ['team'],
    message: 'Member at Large and Retired cannot have a specific team.',
  })
  .refine((row) => hasValidExecPosition(row.team, row.position), {
    path: ['position'],
    message: 'Exec requires President or VP.',
  })
  .refine((row) => hasValidRetiredPosition(row.roster, row.position), {
    path: ['position'],
    message: 'Retired members must have a null position.',
  });
export const memberSnapshotRecordSchema = z.preprocess((input, ctx) => {
  if (!input || typeof input !== 'object') {
    return input;
  }
  let row = input;
  if (
    'roster' in row &&
    isMemberAtLargeOrRetired(row.roster) &&
    !('position' in row)
  ) {
    row = { ...row, position: null };
  }
  if ('yearGraduating' in row && !('graduationYear' in row)) {
    const { yearGraduating, ...rest } = row;
    row = { ...rest, graduationYear: yearGraduating };
  }
  if ('discordUserId' in row) {
    if ('discordUsername' in row) {
      ctx.addIssue({
        code: 'custom',
        path: ['discordUsername'],
        message: 'Specify only one of "discordUsername" and "discordUserId".',
      });
      return z.NEVER;
    }
    const { discordUserId, ...rest } = row;
    return { ...rest, discordUsername: discordUserId };
  }
  return row;
}, memberSchema);

const snapshotSchema = z.strictObject({
  members: z.array(memberSnapshotRecordSchema),
  fullSnapshot: z.boolean().optional(),
});

export type MemberSnapshotRecord = z.infer<typeof memberSnapshotRecordSchema>;
export type MemberSnapshot = z.infer<typeof snapshotSchema>;

export interface MemberSnapshotIssue {
  code: string;
  path: string;
  accountEmail?: string;
  message: string;
}

export function validateMemberSnapshot(document: unknown): {
  valid: boolean;
  issues: MemberSnapshotIssue[];
  snapshot: MemberSnapshot | null;
} {
  const result = snapshotSchema.safeParse(document);
  if (result.success) {
    return { valid: true, issues: [], snapshot: result.data };
  }
  const members: unknown[] =
    document &&
    typeof document === 'object' &&
    'members' in document &&
    Array.isArray(document.members)
      ? document.members
      : [];
  const issues = result.error.issues.flatMap<MemberSnapshotIssue>((issue) => {
    const [key, index] = issue.path;
    const accountEmail =
      key === 'members' && typeof index === 'number'
        ? snapshotAccountEmail(members[index])
        : undefined;
    const metadata = {
      code: issue.code,
      ...(accountEmail ? { accountEmail } : {}),
    };
    const at = issue.path.reduce<string>(
      (path, part) =>
        typeof part === 'number'
          ? `${path}[${part}]`
          : `${path}.${String(part)}`,
      '$',
    );
    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map((key) => ({
        ...metadata,
        path: `${at}.${key}`,
        message: `Unknown key "${key}".`,
      }));
    }
    return [{ ...metadata, path: at, message: issue.message }];
  });
  return { valid: false, issues, snapshot: null };
}
