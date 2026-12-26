import type { ReactNode } from 'react';
import type { StatusKind } from '../../types';
import styles from './Toast.module.css';

export default function Toast({
  kind,
  onClose,
  children,
}: {
  kind: StatusKind;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className={`${styles.toast} status-${kind}`}>
      <p>{children}</p>
      <button
        type="button"
        className={styles.toastDismiss}
        onClick={onClose}
        aria-label={`Dismiss ${kind} notification`}
      >
        Close
      </button>
    </div>
  );
}
