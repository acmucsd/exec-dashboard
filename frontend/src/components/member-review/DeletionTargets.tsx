import { ExternalSteps } from './ExternalSteps';
import { MemberIdentity } from './MemberIdentity';
import type { SnapshotPreview } from '../../types';
import styles from './Review.module.css';

export function DeletionTargets({
  preview,
  afterApplyError = false,
}: {
  preview: SnapshotPreview;
  afterApplyError?: boolean;
}) {
  if (!preview.removals.length) {
    return null;
  }
  return (
    <>
      <h3>
        {afterApplyError
          ? 'Planned Google Workspace deletion targets'
          : 'Google Workspace accounts to delete'}
      </h3>
      {!afterApplyError ? (
        <div
          className={`${styles.snapshotResultWarning} ${styles.operationNotice}`}
          role="alert"
        >
          <p>{preview.removalWarning}</p>
          {preview.removals.some((account) => account.signedIn) ? (
            <p>
              <strong>
                Your signed-in account is one of the deletion targets.
              </strong>{' '}
              You may lose access to the dashboard and your Workspace data.
            </p>
          ) : null}
        </div>
      ) : null}
      <ul className={styles.snapshotOmissionList} role="list">
        {preview.removals.map((row) => (
          <li className={styles.snapshotMemberCard} key={row.workspaceUserId}>
            <h4>
              <MemberIdentity
                firstName={row.firstName}
                lastName={row.lastName}
                acmEmail={row.acmEmail}
              />
            </h4>
            {afterApplyError ? (
              <p>Workspace user ID: {row.workspaceUserId}</p>
            ) : null}
            {row.signedIn ? (
              <p>
                <strong>Your signed-in account</strong>
              </p>
            ) : null}
            <ExternalSteps
              steps={row.external}
              heading="Outstanding external cleanup"
            />
          </li>
        ))}
      </ul>
    </>
  );
}
