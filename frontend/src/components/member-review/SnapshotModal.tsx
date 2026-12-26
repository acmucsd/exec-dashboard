import Modal from '../ui/Modal';
import { DeletionTargets } from './DeletionTargets';
import SnapshotPreview from './SnapshotPreview';
import SnapshotResult from './SnapshotResult';
import type { MemberSnapshot, SnapshotReview } from '../../types';
import modalStyles from '../ui/Modal.module.css';
import styles from './Review.module.css';

function SnapshotModal({
  review,
  confirmed,
  isApplying,
  isPreparing,
  onConfirmedChange,
  onApply,
  onRepreview,
  onCancel,
}: {
  review: SnapshotReview;
  confirmed: boolean;
  isApplying: boolean;
  isPreparing: boolean;
  onConfirmedChange: (value: boolean) => void;
  onApply: () => void;
  onRepreview: (snapshot: MemberSnapshot) => void;
  onCancel: () => void;
}) {
  const { preview, result } = review;
  const busy = isApplying || isPreparing;
  const finished = !!(result || review.applyError);
  const hasDeletions = preview.removals.length > 0;
  const noChangesToApply =
    (review.kind === 'resync' ||
      (review.kind === 'update' &&
        preview.rows.length === 1 &&
        preview.rows[0].action === 'unchanged' &&
        !hasDeletions)) &&
    !preview.rows.some(({ external }) =>
      external.some(({ status }) => status === 'planned'),
    );
  return (
    <Modal
      className={`${modalStyles.snapshot} ${styles.operationReviewModal}`}
      eyebrow="Directory changes"
      title={
        finished
          ? 'Apply result'
          : review.kind === 'resync'
            ? 'Resync assignments'
            : 'Review changes'
      }
      onDismiss={onCancel}
      actions={[
        <button
          key="dismiss"
          type="button"
          className="secondary"
          onClick={onCancel}
          disabled={busy}
        >
          {finished || noChangesToApply ? 'Close' : 'Cancel'}
        </button>,
        ...(!finished && !noChangesToApply
          ? [
              <button
                key="apply"
                type="button"
                onClick={onApply}
                disabled={
                  busy ||
                  !confirmed ||
                  !preview.applyEnabled ||
                  !preview.confirmation
                }
              >
                {isApplying
                  ? 'Applying...'
                  : hasDeletions
                    ? 'Apply and delete accounts'
                    : 'Apply changes'}
              </button>,
            ]
          : []),
      ]}
    >
      {result ? (
        <SnapshotResult result={result} />
      ) : review.applyError ? (
        <>
          <h3>
            {review.applyError.notAttempted
              ? 'Not attempted'
              : 'Outcome unconfirmed'}
          </h3>
          <DeletionTargets preview={preview} afterApplyError />
        </>
      ) : (
        <SnapshotPreview
          review={review}
          busy={busy}
          confirmed={confirmed}
          hasDeletions={hasDeletions}
          noChangesToApply={noChangesToApply}
          onConfirmedChange={onConfirmedChange}
          onRepreview={onRepreview}
        />
      )}
    </Modal>
  );
}

export default SnapshotModal;
