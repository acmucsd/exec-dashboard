import useToast from '../../hooks/useToast';
import Toast from './Toast';
import styles from './Toast.module.css';

function ToastStack() {
  const { toasts, dismissToast } = useToast();
  return (
    <div className={styles.toastStack} aria-label="Notifications">
      {(['polite', 'assertive'] as const).map((priority) => (
        <div
          key={priority}
          className="visuallyHidden"
          aria-live={priority}
          aria-relevant="additions"
        >
          {toasts
            .filter(
              ({ kind }) => (kind === 'error') === (priority === 'assertive'),
            )
            .map(({ id, message }) => (
              <div key={id}>{message}</div>
            ))}
        </div>
      ))}
      {toasts.map(({ id, kind, message }) => (
        <Toast key={id} kind={kind} onClose={() => dismissToast(id)}>
          {message}
        </Toast>
      ))}
    </div>
  );
}

export default ToastStack;
