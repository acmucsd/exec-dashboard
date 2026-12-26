import { useContext } from 'react';
import { ToastContext } from '../contexts/ToastContext';

export default function useToast() {
  const toastQueue = useContext(ToastContext);
  if (!toastQueue) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return toastQueue;
}
