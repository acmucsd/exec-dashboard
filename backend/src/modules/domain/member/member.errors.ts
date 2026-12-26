import { ConflictException } from '@nestjs/common';
import type { RowStage } from './member.service';

export class DirectoryStalePreconditionError extends ConflictException {}

export function staleDirectoryPlan() {
  return new DirectoryStalePreconditionError(
    'The Directory no longer matches the preview. Review a new preview before applying changes.',
  );
}

export class DirectoryDeletionUnconfirmedError extends Error {}

export class DirectoryMembershipChangeError extends Error {
  constructor(readbackMismatch = false) {
    super(
      readbackMismatch
        ? 'Google accepted the group membership changes, but the resulting memberships did not match the plan.'
        : 'The group membership update may have only partly completed.',
    );
  }
}

export class DirectoryOrgUnitWriteUnconfirmedError extends Error {}

export class DirectoryOrgUnitReadbackMismatchError extends Error {
  constructor() {
    super(
      'Google accepted the organizational unit move, but the account’s organizational unit did not match on readback.',
    );
  }
}

export class DirectoryProfileRejectedError extends Error {
  constructor() {
    super('Google rejected the profile update.');
  }
}

export class DirectoryProfileWriteUnconfirmedError extends Error {
  constructor() {
    super('Google profile write could not be confirmed.');
  }
}

export class DirectoryProvisioningError extends Error {
  constructor(
    message: string,
    readonly stage: 'create' | 'readiness' | 'membership' | 'delivery',
    readonly workspaceUserId: string | null,
  ) {
    super(message);
  }
}

export class DirectoryAssignmentInputMismatchError extends Error {}

export class DirectoryExternalAssignmentError extends Error {}

export class CreatePlanRejected extends Error {
  constructor(
    readonly stage: RowStage,
    cause: unknown,
  ) {
    super('Directory create preflight rejected.', { cause });
  }
}
