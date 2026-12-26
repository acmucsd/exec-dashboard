/** Owns safe Google Directory tracing and group identity validation. */
import { Logger } from '@nestjs/common';
import type { admin_directory_v1 } from 'googleapis';

const logger = new Logger('GoogleDirectory');
const googleErrorReasons = new Set([
  'authError',
  'backendError',
  'badRequest',
  'conditionNotMet',
  'duplicate',
  'forbidden',
  'insufficientPermissions',
  'invalid',
  'notFound',
  'quotaExceeded',
  'rateLimitExceeded',
  'userRateLimitExceeded',
]);

function failureDetails(error: unknown) {
  const response = (
    error as {
      response?: {
        status?: unknown;
        data?: { error?: { errors?: { reason?: unknown }[] } };
      };
    }
  )?.response;
  const status = response?.status;
  const reasons = response?.data?.error?.errors;
  const reason = Array.isArray(reasons)
    ? reasons
        .map((entry) => entry?.reason)
        .find(
          (value) => typeof value === 'string' && googleErrorReasons.has(value),
        )
    : undefined;
  return {
    ...(typeof status === 'number' &&
    Number.isInteger(status) &&
    status >= 100 &&
    status <= 599
      ? { status }
      : {}),
    ...(reason ? { reason } : {}),
  };
}

/** Wraps selected Directory methods in place and returns the same client. */
export function withLogging(directory: admin_directory_v1.Admin) {
  wrapMethodsWithLogging('groups', directory.groups, ['get']);
  wrapMethodsWithLogging('members', directory.members, [
    'get',
    'list',
    'insert',
    'delete',
  ]);
  wrapMethodsWithLogging('users', directory.users, [
    'get',
    'list',
    'insert',
    'update',
    'patch',
    'delete',
  ]);
  return directory;
}

function wrapMethodsWithLogging<T, K extends string & keyof T>(
  resource: string,
  sdk: T,
  methods: K[],
) {
  for (const method of methods) {
    const invoke = sdk[method] as (...args: unknown[]) => Promise<unknown>;
    sdk[method] = function (this: T, ...args: unknown[]) {
      const started = performance.now();
      const record = (
        outcome: 'success' | 'failure',
        details?: ReturnType<typeof failureDetails>,
      ) => {
        logger.verbose({
          method: `${resource}.${method}`,
          durationMs: performance.now() - started,
          outcome,
          ...details,
        });
      };
      const fail = (error: unknown) => {
        try {
          record('failure', failureDetails(error));
        } catch {
          // A telemetry failure must not replace the SDK error.
        }
        throw error;
      };
      try {
        const pending = invoke.apply(this, args) as Promise<unknown>;
        return pending.then((response) => {
          record('success');
          return response;
        }, fail);
      } catch (error) {
        return fail(error);
      }
    } as T[K];
  }
}

export function verifiedGroupId(
  group: admin_directory_v1.Schema$Group,
  primaryAddress: string,
): string {
  if (
    !group.id ||
    group.email?.toLowerCase() !== primaryAddress.toLowerCase()
  ) {
    throw new Error(
      `Group ${primaryAddress} has a missing or mismatched Directory identity`,
    );
  }
  return group.id;
}
