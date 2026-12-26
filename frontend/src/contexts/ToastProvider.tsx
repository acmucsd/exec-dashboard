import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Toast } from '../types';
import { ToastContext } from './ToastContext';

export default function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextToast = useRef(0);
  const timeouts = useRef(new Map<number, number>());

  const dismissToast = useCallback((id: number) => {
    const timeout = timeouts.current.get(id);
    if (timeout !== undefined) {
      window.clearTimeout(timeout);
    }
    timeouts.current.delete(id);
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, kind: Toast['kind'], persistent = false) => {
      const id = ++nextToast.current;
      setToasts((current) => [...current, { id, message, kind }]);
      if (!persistent) {
        timeouts.current.set(
          id,
          window.setTimeout(() => dismissToast(id), 6000),
        );
      }
    },
    [dismissToast],
  );

  useEffect(() => {
    const timers = timeouts.current;
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
    };
  }, []);

  return (
    <ToastContext value={{ toasts, showToast, dismissToast }}>
      {children}
    </ToastContext>
  );
}
