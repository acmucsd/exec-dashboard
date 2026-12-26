import Badge from '../ui/Badge';
import type { SnapshotFieldDiff, SnapshotRow } from '../../types';
import styles from './Review.module.css';

const fieldLabels: Record<SnapshotFieldDiff['field'], string> = {
  firstName: 'First name',
  lastName: 'Last name',
  email: 'Personal email',
  discordUsername: 'Discord username',
  githubUsername: 'GitHub username',
  position: 'Position',
  graduationYear: 'Graduation year',
};
const profileFields = Object.keys(fieldLabels) as SnapshotFieldDiff['field'][];

function hasProfileValue(value: SnapshotFieldDiff['to']) {
  return value !== null && value !== '';
}

function displayProfileValue(value: SnapshotFieldDiff['to']) {
  return typeof value === 'string' && value !== '' && !value.trim()
    ? `Whitespace only (${value.length} ${value.length === 1 ? 'character' : 'characters'})`
    : value;
}

export function ProfileChanges({ row }: { row: SnapshotRow }) {
  const creating = row.action === 'create';
  const changes = creating
    ? profileFields
        .filter((field) => hasProfileValue(row.after[field]))
        .map((field) => ({ field, from: null, to: row.after[field] }))
    : row.changes;
  if (!changes.length) {
    return null;
  }
  return (
    <>
      <h3>{creating ? 'New account' : 'Profile changes'}</h3>
      <ul className={styles.snapshotDiffList} role="list">
        {changes.map(({ field, from, to }) => {
          const hasOldValue = hasProfileValue(from);
          const hasNewValue = hasProfileValue(to);
          const isNew = !hasOldValue && hasNewValue;
          return (
            <li key={field}>
              <span className={styles.snapshotDiffLabel}>
                {creating && field === 'email'
                  ? 'Setup delivery address'
                  : fieldLabels[field]}
              </span>
              <div className={styles.snapshotDiffValue}>
                <Badge kind={isNew ? 'success' : 'info'}>
                  {isNew ? 'New' : 'Edit'}
                </Badge>
                <span>
                  {hasOldValue ? (
                    <>
                      <span className={styles.snapshotDiffBefore}>
                        {displayProfileValue(from)}
                      </span>{' '}
                      →{' '}
                    </>
                  ) : null}
                  <strong>
                    {hasNewValue ? displayProfileValue(to) : 'Cleared'}
                  </strong>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
