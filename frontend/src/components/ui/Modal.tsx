import {
  useEffect,
  useId,
  useRef,
  type ReactElement,
  type ReactNode,
} from 'react';
import styles from './Modal.module.css';

function Modal({
  className,
  eyebrow,
  title,
  onDismiss,
  actions,
  children,
}: {
  className: string;
  eyebrow: string;
  title: ReactNode;
  onDismiss: () => void;
  actions: ReactElement[];
  children: ReactNode;
}) {
  const titleId = useId();
  const modalRef = useRef<HTMLElement>(null);

  const focusables = () => {
    const modal = modalRef.current;
    if (!modal) {
      return [] as HTMLElement[];
    }
    return Array.from(
      modal.querySelectorAll<HTMLElement>(
        'input:not(:disabled), select:not(:disabled), button:not(:disabled), summary',
      ),
    );
  };

  // Repair focus when a focused control disappears or becomes disabled.
  useEffect(() => {
    const modal = modalRef.current;
    if (!modal) {
      return;
    }
    const active = document.activeElement;
    if (!modal.contains(active) || active?.matches(':disabled')) {
      (focusables()[0] ?? modal).focus();
    }
  });

  useEffect(() => {
    const modal = modalRef.current;
    if (!modal) {
      return;
    }
    const focusFirst = () => (focusables()[0] ?? modal).focus();
    const onFocusIn = (event: FocusEvent) => {
      if (!modal.contains(event.target as Node)) {
        focusFirst();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onDismiss();
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      const controls = focusables();
      const firstControl = controls[0];
      const last = controls[controls.length - 1];
      const active = document.activeElement;
      if (!firstControl) {
        event.preventDefault();
        modal.focus();
      } else if (!modal.contains(active) || active === modal) {
        event.preventDefault();
        (event.shiftKey ? last : firstControl).focus();
      } else if (event.shiftKey && active === firstControl) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        firstControl.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [onDismiss]);

  return (
    <div className={styles.backdrop}>
      <section
        className={`${styles.dialog} ${className}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        ref={modalRef}
        tabIndex={-1}
      >
        <div className={styles.heading}>
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h2 id={titleId}>{title}</h2>
          </div>
        </div>
        {children}
        <footer className={styles.actions}>{actions}</footer>
      </section>
    </div>
  );
}

export default Modal;
