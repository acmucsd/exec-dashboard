import Badge from '../ui/Badge';
import { ExternalSteps } from './ExternalSteps';
import { ManagedGroup } from './ManagedGroup';
import { MemberIdentity } from './MemberIdentity';
import { ProfileChanges } from './ProfileChanges';
import type {
  ExternalOutcome,
  SnapshotApplyResult,
  SnapshotRow,
  StatusKind,
} from '../../types';
import styles from './Review.module.css';

const operationActions: Record<
  SnapshotRow['action'],
  { label: string; kind: StatusKind }
> = {
  create: { label: 'Create account', kind: 'success' },
  link: { label: 'Link existing account', kind: 'info' },
  update: { label: 'Edit member', kind: 'info' },
  resync: { label: 'Resync assignments', kind: 'info' },
  unchanged: { label: 'No changes', kind: 'neutral' },
  unresolved: { label: 'Unresolved', kind: 'neutral' },
};
const stepLabels = new Map([
  ['account-created', 'Created Workspace account'],
  ['setup-delivered', 'Sent account setup email'],
  ['account-deleted', 'Confirmed Workspace account deletion'],
]);
const stageLabels = new Map([
  ['creation-preflight', 'Account creation preflight'],
  ['target-verification', 'Target verification'],
  ['create', 'Account creation'],
  ['readiness', 'Account readiness'],
  ['membership', 'Group membership'],
  ['delivery', 'Setup email delivery'],
  ['profile', 'Profile update'],
  ['org-unit', 'Organizational unit move'],
  ['external-verification', 'External assignment verification'],
  ['external-assignment', 'External assignments'],
  ['roster-verification', 'Roster verification'],
  ['deletion-unconfirmed', 'Deletion failed or unconfirmed'],
  ['deletion-not-attempted', 'Deletion not attempted'],
]);

function OperationCard({
  operation,
  completed,
  external,
  failedStage,
  open,
}: {
  operation: SnapshotApplyResult['notAttempted'][number];
  completed?: string[];
  external?: ExternalOutcome[];
  failedStage?: string;
  open?: boolean;
}) {
  const { firstName, lastName } =
    operation.kind === 'row' ? operation.row.after : operation.removal;
  const acmEmail =
    operation.kind === 'row'
      ? operation.row.acmEmail
      : operation.removal.acmEmail;
  const action =
    operation.kind === 'row'
      ? operationActions[operation.row.action]
      : { label: 'Delete Workspace account', kind: 'error' as const };
  const heading = (
    <span className={styles.operationCardHeading}>
      <MemberIdentity
        firstName={firstName}
        lastName={lastName}
        acmEmail={acmEmail}
      />
      <Badge kind={action.kind}>{action.label}</Badge>
    </span>
  );
  const completedProfile =
    operation.kind === 'row' &&
    (completed?.includes('profile-updated') ||
      (!failedStage &&
        operation.row.action === 'create' &&
        completed?.includes('account-created')))
      ? operation.row
      : null;
  const completedGroups: { group: string; change: 'Add' | 'Remove' }[] = [];
  const otherSteps: string[] = [];
  for (const step of completed ?? []) {
    if (step === 'profile-updated') {
      continue;
    }
    const membership = /^(added|removed) (.+)$/.exec(step);
    if (membership) {
      completedGroups.push({
        group: membership[2],
        change: membership[1] === 'added' ? 'Add' : 'Remove',
      });
    } else {
      otherSteps.push(step);
    }
  }

  const deletionTarget =
    operation.kind === 'removal' ? (
      <p>Workspace user ID: {operation.removal.workspaceUserId}</p>
    ) : null;

  return (
    <li>
      {completed ? (
        <details className={styles.snapshotMemberCard} open={open}>
          <summary className={styles.snapshotMemberSummary}>{heading}</summary>
          <div className={styles.snapshotMemberBody}>
            {deletionTarget}
            {completedProfile ? (
              <ProfileChanges row={completedProfile} />
            ) : null}
            {completedGroups.length ? (
              <>
                <h3>Completed managed group changes</h3>
                <ul className={styles.snapshotGroupList} role="list">
                  {completedGroups.map(({ group, change }, index) => (
                    <ManagedGroup key={index} group={group} change={change} />
                  ))}
                </ul>
              </>
            ) : null}
            {otherSteps.length ? (
              <>
                <h3>Other completed actions</h3>
                <ul className={styles.snapshotGroupList} role="list">
                  {otherSteps.map((step, index) => (
                    <li className={styles.operationDetail} key={index}>
                      {stepLabels.get(step) ?? step}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {!completed.length &&
            !external?.some(
              ({ status, partialChanges }) =>
                status === 'completed' || partialChanges?.length,
            ) ? (
              <p>No completed steps were recorded.</p>
            ) : null}
            <ExternalSteps
              steps={external ?? []}
              heading={
                operation.kind === 'removal'
                  ? 'External cleanup'
                  : 'External assignments'
              }
            />
            {failedStage ? (
              <p>
                <strong>Stage:</strong>{' '}
                {stageLabels.get(failedStage) ?? failedStage}
              </p>
            ) : null}
          </div>
        </details>
      ) : (
        <div className={`${styles.snapshotMemberCard} ${styles.operationCard}`}>
          {heading}
          {deletionTarget}
          <ExternalSteps
            steps={(operation.kind === 'row'
              ? operation.row.external
              : operation.removal.external
            ).map((step) =>
              step.status === 'planned'
                ? { ...step, status: 'not-attempted' }
                : step,
            )}
            heading={
              operation.kind === 'removal'
                ? 'External cleanup'
                : 'External assignments'
            }
          />
        </div>
      )}
    </li>
  );
}

function SnapshotResult({ result }: { result: SnapshotApplyResult }) {
  const { applied, failed, notAttempted, recovery } = result;
  return (
    <>
      {failed ? (
        <>
          <h3>
            {failed.stage === 'deletion-not-attempted'
              ? 'Blocked'
              : failed.stage === 'deletion-unconfirmed'
                ? 'Deletion failed or unconfirmed'
                : 'Failed'}
          </h3>
          <ul className={styles.operationCardList} role="list">
            <OperationCard
              operation={failed.operation}
              completed={failed.completed}
              external={failed.external}
              failedStage={failed.stage ?? 'Unknown'}
              open
            />
          </ul>
        </>
      ) : null}
      {applied.length ? (
        <>
          <h3>Processed</h3>
          <ul className={styles.operationCardList} role="list">
            {applied.map(({ operation, completed, external }, index) => (
              <OperationCard
                key={index}
                operation={operation}
                completed={completed}
                external={external}
                open={
                  applied.length === 1 ||
                  external.some(
                    ({ status }) =>
                      status === 'bypassed' ||
                      status === 'unavailable' ||
                      status === 'manual-review',
                  )
                }
              />
            ))}
          </ul>
        </>
      ) : null}
      {notAttempted.length ? (
        <>
          <h3>Not attempted</h3>
          <ul className={styles.operationCardList} role="list">
            {notAttempted.map((operation, index) => (
              <OperationCard key={index} operation={operation} />
            ))}
          </ul>
        </>
      ) : null}
      {!failed && recovery ? <p>{recovery}</p> : null}
    </>
  );
}

export default SnapshotResult;
