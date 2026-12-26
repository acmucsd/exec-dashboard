import Badge from '../ui/Badge';
import styles from './Review.module.css';

export function ManagedGroup({
  group,
  change,
}: {
  group: string;
  change?: 'Add' | 'Remove';
}) {
  return (
    <li className={change === 'Add' ? styles.snapshotGroupAdd : undefined}>
      {change === 'Remove' ? <s>{group}</s> : <span>{group}</span>}
      {change ? (
        <Badge kind={change === 'Add' ? 'success' : 'error'}>{change}</Badge>
      ) : null}
    </li>
  );
}
