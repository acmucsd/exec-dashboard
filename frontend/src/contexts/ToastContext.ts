import { createContext } from 'react';
import type { Toast } from '../types';

export const ToastContext = createContext<{
  toasts: Toast[];
  showToast: (
    message: string,
    kind: Toast['kind'],
    persistent?: boolean,
  ) => void;
  dismissToast: (id: number) => void;
} | null>(null);
