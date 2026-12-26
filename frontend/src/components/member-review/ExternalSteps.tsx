import Badge from '../ui/Badge';
import type { ExternalOutcome, ExternalStep, StatusKind } from '../../types';
import styles from './Review.module.css';

const statuses: Record<
  ExternalStep['status'] | ExternalOutcome['status'],
  [string, StatusKind]
> = {
  planned: ['Planned', 'info'],
  'no-work': ['No change needed', 'neutral'],
  unavailable: ['Unavailable', 'error'],
  'manual-review': ['Manual review', 'warning'],
  completed: ['Completed', 'success'],
  'failed-or-unknown': ['Failed or unconfirmed', 'error'],
  'not-attempted': ['Not attempted', 'neutral'],
  bypassed: ['Bypassed — still outstanding', 'warning'],
};

export function ExternalSteps({
  steps,
  heading = 'External assignments',
}: {
  steps: (ExternalStep | ExternalOutcome)[];
  heading?: string;
}) {
  if (!steps.length) {
    return null;
  }
  return (
    <>
      <h4>{heading}</h4>
      <ul className={styles.snapshotTaskList} role="list">
        {steps.map((step) => {
          const { service, label, account, status, description, details } =
            step;
          const [text, kind] = statuses[status];
          return (
            <li key={`${service}:${status}:${account ?? ''}`}>
              <Badge kind={kind}>{text}</Badge>
              <div>
                <strong>
                  {label}
                  {account ? ` — ${account}` : ''}
                </strong>
                {description ? <p>{description}</p> : null}
                {details?.add.length ? (
                  <p>Add: {details.add.join(', ')}</p>
                ) : null}
                {details?.remove.length ? (
                  <p>Remove: {details.remove.join(', ')}</p>
                ) : null}
                {'partialChanges' in step && step.partialChanges?.length ? (
                  <p>
                    Confirmed within this step: {step.partialChanges.join(', ')}
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
