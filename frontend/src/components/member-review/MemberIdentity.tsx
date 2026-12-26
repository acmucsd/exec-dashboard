import styles from './Review.module.css';

export function MemberIdentity({
  firstName,
  lastName,
  acmEmail,
}: {
  firstName: string;
  lastName: string;
  acmEmail: string | null;
}) {
  return (
    <span className={styles.snapshotMemberIdentity}>
      <strong>{`${firstName} ${lastName}`.trim() || 'Unnamed member'}</strong>
      <span className={styles.snapshotMemberEmail}>
        {acmEmail ?? 'No ACM address'}
      </span>
    </span>
  );
}
