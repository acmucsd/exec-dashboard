import type { ReactNode } from 'react';
import type { StatusKind } from '../../types';

export default function Badge({
  kind,
  children,
}: {
  kind: StatusKind;
  children: ReactNode;
}) {
  return <span className={`badge status-${kind}`}>{children}</span>;
}
