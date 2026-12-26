import {
  ConflictException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createExclusiveRunner } from '@lib/helpers';
import { PreviewConfirmationService } from '@modules/workflow/preview-confirmation.service';
import { env } from '../../../env';
import { assertWorkspaceUserId } from './board-directory.service';
import { hasRequiredMemberFormFields } from './helpers';
import { CreatePlanRejected } from './member.errors';
import {
  MemberService,
  type DirectoryApplyResult,
  type DirectoryPreviewState,
  type SingleMemberAction,
} from './member.service';
import type {
  MemberSnapshot,
  MemberSnapshotRecord,
} from './snapshot/memberSnapshot';
import { MemberSnapshotService } from './snapshot/memberSnapshot.service';

type MemberAction = 'snapshot' | SingleMemberAction;

function actionTargetId(action: MemberAction) {
  const separator = action.indexOf(':');
  if (separator === -1) {
    return;
  }
  const id = action.slice(separator + 1);
  assertWorkspaceUserId(id);
  return id;
}

function assertDirectoryWritesEnabled() {
  if (!env.GOOGLE_DIRECTORY_WRITES_ENABLED) {
    throw new ServiceUnavailableException(
      'Directory writes are disabled pending tenant readiness.',
    );
  }
}

class DirectoryApplyPreflightError extends HttpException {
  constructor(error: unknown) {
    const rejection = error instanceof HttpException ? error : null;
    super(
      {
        code: 'DIRECTORY_APPLY_NOT_ATTEMPTED',
        message:
          rejection?.message ??
          'The Directory preflight could not be completed. Review a new preview before applying changes.',
      },
      rejection?.getStatus() ?? 500,
    );
  }
}

/** Orchestrates member previews and serializes confirmed Directory changes. */
@Injectable()
export class MemberChangeService {
  private readonly logger = new Logger(MemberChangeService.name);
  private readonly exclusive = createExclusiveRunner(
    () =>
      new ConflictException(
        'Another Directory operation is in progress; preview again.',
      ),
  );

  constructor(
    private readonly members: MemberService,
    private readonly confirmations: PreviewConfirmationService,
    private readonly snapshots: MemberSnapshotService,
  ) {}

  private formAction(row: MemberSnapshotRecord, id?: string) {
    if (id !== undefined && (row.workspaceUserId !== id || row.intent)) {
      throw new ConflictException(
        'A matching single member record is required.',
      );
    }
    if (id === undefined && row.intent?.action !== 'create') {
      throw new ConflictException(
        'Explicit account creation intent is required.',
      );
    }
    if (
      !hasRequiredMemberFormFields(row) ||
      (id === undefined && (!row.email || row.graduationYear === null))
    ) {
      throw new ConflictException(
        id === undefined
          ? 'First name, last name, team or roster, personal email, ACM primary email, and graduation year are required. Current Board requires a valid position.'
          : 'First name, last name, team or roster, and ACM primary email are required. Current Board requires a valid position.',
      );
    }
    return id === undefined ? 'create' : (`update:${id}` as const);
  }

  async previewSingle(row: MemberSnapshotRecord, actor: string, id?: string) {
    const snapshot = { members: [row] };
    const action = this.formAction(row, id);
    return this.preview(snapshot, actor, action, (target) =>
      this.members.previewSingle(snapshot, action, target, actor),
    );
  }

  async applySingle(
    row: MemberSnapshotRecord,
    actor: string,
    token: string | undefined,
    id?: string,
  ) {
    const action = this.formAction(row, id);
    return this.apply(
      { members: [row] },
      actor,
      token,
      action,
      (state, markOperationStarted) =>
        this.members.applySingle(state, action, markOperationStarted),
    );
  }

  async previewResync(id: string, actor: string) {
    const snapshot = { members: [] };
    const action = `resync:${id}` as const;
    return this.preview(snapshot, actor, action, (target) =>
      this.members.previewSingle(snapshot, action, target, actor),
    );
  }

  async applyResync(id: string, actor: string, token?: string) {
    const action = `resync:${id}` as const;
    return this.apply(
      { members: [] },
      actor,
      token,
      action,
      (state, markOperationStarted) =>
        this.members.applySingle(state, action, markOperationStarted),
    );
  }

  async previewRemove(id: string, actor: string, actorEmail: string) {
    const snapshot = { members: [] };
    const action = `remove:${id}` as const;
    return this.preview(snapshot, actor, action, (target) =>
      this.members.previewSingle(snapshot, action, target, actor, actorEmail),
    );
  }

  async remove(id: string, actor: string, token?: string) {
    const action = `remove:${id}` as const;
    return this.apply(
      { members: [] },
      actor,
      token,
      action,
      (state, markOperationStarted) =>
        this.members.applySingle(state, action, markOperationStarted),
    );
  }

  previewSnapshot(
    snapshot: MemberSnapshot,
    actor: string,
    actorEmail?: string,
  ) {
    return this.preview(snapshot, actor, 'snapshot', () =>
      this.snapshots.preview(snapshot, actor, actorEmail),
    );
  }

  applySnapshot(snapshot: MemberSnapshot, actor: string, token?: string) {
    return this.apply(
      snapshot,
      actor,
      token,
      'snapshot',
      (state, markOperationStarted) =>
        this.snapshots.run(state, markOperationStarted),
    );
  }

  private async preview(
    snapshot: MemberSnapshot,
    actor: string,
    action: MemberAction,
    buildPlan: (id: string | undefined) => Promise<DirectoryPreviewState>,
  ) {
    if (!actor) {
      throw new ConflictException('An authenticated actor is required.');
    }
    const id = actionTargetId(action);
    const state = await buildPlan(id);
    const enabled =
      env.GOOGLE_DIRECTORY_WRITES_ENABLED &&
      !state.plan.rows.some((row) => row.action === 'unresolved') &&
      (!action.startsWith('resync:') ||
        !!state.rowWorkflows[0]?.assignments.length);
    return {
      ...state.plan,
      applyEnabled: enabled,
      confirmation:
        enabled && !state.plan.removalsBlocked
          ? this.confirmations.issue(actor, { action, snapshot }, state)
          : null,
    };
  }

  private async apply(
    snapshot: MemberSnapshot,
    actor: string,
    token: string | undefined,
    action: MemberAction,
    runPlan: (
      state: DirectoryPreviewState,
      markOperationStarted: () => void,
    ) => Promise<DirectoryApplyResult>,
  ) {
    let state: DirectoryPreviewState;
    try {
      actionTargetId(action);
      assertDirectoryWritesEnabled();
      // A confirmed request consumes its token even if the apply lock is busy.
      state = this.confirmations.consumePlan(
        actor,
        { action, snapshot },
        token,
      );
    } catch (error) {
      if (!(error instanceof HttpException)) {
        this.logger.warn({
          event: 'Directory Apply failed',
          stage: 'confirmation',
        });
      }
      throw new DirectoryApplyPreflightError(error);
    }
    let operationsStarted = false;
    const run = this.exclusive(async () => {
      const markOperationStarted = () => {
        operationsStarted = true;
      };
      return runPlan(state, markOperationStarted);
    });
    return run.catch((error: unknown) => {
      if (error instanceof CreatePlanRejected) {
        if (!(error.cause instanceof HttpException)) {
          this.logger.warn({
            event: 'Directory Apply failed',
            stage: error.stage,
          });
        }
        throw new DirectoryApplyPreflightError(error.cause);
      }
      if (!operationsStarted) {
        if (!(error instanceof HttpException)) {
          this.logger.warn({
            event: 'Directory Apply failed',
            stage: 'preflight',
          });
        }
        throw new DirectoryApplyPreflightError(error);
      }
      if (error instanceof HttpException) {
        throw error;
      }
      this.logger.warn({
        event: 'Directory Apply failed',
        stage: 'result-unconfirmed',
      });
      throw new InternalServerErrorException(
        'The Directory Apply result could not be confirmed.',
      );
    });
  }
}
