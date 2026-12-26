import { useState } from 'react';
import Badge from '../ui/Badge';
import { DeletionTargets } from './DeletionTargets';
import { ExternalSteps } from './ExternalSteps';
import { ManagedGroup } from './ManagedGroup';
import { MemberIdentity } from './MemberIdentity';
import { ProfileChanges } from './ProfileChanges';
import type { MemberSnapshot, SnapshotReview } from '../../types';
import styles from './Review.module.css';

function SnapshotPreview({
  review,
  busy,
  confirmed,
  hasDeletions,
  noChangesToApply,
  onConfirmedChange,
  onRepreview,
}: {
  review: SnapshotReview;
  busy: boolean;
  confirmed: boolean;
  hasDeletions: boolean;
  noChangesToApply: boolean;
  onConfirmedChange: (value: boolean) => void;
  onRepreview: (snapshot: MemberSnapshot) => void;
}) {
  const [decisions, setDecisions] = useState<
    Record<number, { action: 'link' | 'create'; value: string }>
  >({});
  const { preview } = review;
  const snapshot = review.kind === 'snapshot' ? review.snapshot : null;
  const unresolved = preview.rows.filter((row) => row.action === 'unresolved');
  const manualResync = review.kind === 'resync';
  const applyUnavailable = !preview.applyEnabled || !preview.confirmation;
  return (
    <>
      {review.kind === 'snapshot' ? (
        <>
          <p>
            Set <code>"fullSnapshot": true</code> in the JSON to preview
            deleting omitted Google Workspace accounts from the complete Board,
            Member at Large, and Retired roster. A normal import never deletes
            accounts.
          </p>
          <p>
            Omit <code>roster</code> to keep an existing roster. A named team
            requests replacement; switching to <code>"memberAtLarge"</code> or{' '}
            <code>"retired"</code> keeps the account and removes ordinary
            managed Board groups. Retired requires a null position.
          </p>
        </>
      ) : null}
      {manualResync ? (
        <p>
          Review external assignments for the current roster and profile. Google
          Workspace will not be changed.
        </p>
      ) : null}
      {preview.emptyFullSnapshot ? (
        <p role="alert">Empty full snapshot: no account deletion is allowed.</p>
      ) : preview.fullSnapshot && !preview.removalsBlocked ? (
        <p role="alert">
          Full snapshot: the verified accounts listed for deletion will be
          deleted if you confirm.
        </p>
      ) : null}
      {preview.removalsBlocked && !preview.emptyFullSnapshot ? (
        <p role="alert">
          Account deletion is blocked. Resolve unresolved rows and any roster
          verification or conflict warnings, then review a new preview.
        </p>
      ) : null}
      {preview.warnings.length ? (
        <div role="alert">
          <p>Directory warnings:</p>
          <ul>
            {preview.warnings.map((warning, i) => (
              <li key={i}>{warning}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {preview.rows.length ? (
        <div className={styles.snapshotReviewList}>
          {preview.rows.map((row) => {
            const additions = row.membershipChange?.add ?? [];
            const removals = row.membershipChange?.remove ?? [];
            const hasWork =
              row.action !== 'unchanged' || row.external.length > 0;
            const identity = (
              <MemberIdentity
                firstName={row.after.firstName}
                lastName={row.after.lastName}
                acmEmail={row.acmEmail}
              />
            );
            return (
              <details
                className={styles.snapshotMemberCard}
                key={row.index}
                open={
                  !snapshot &&
                  (preview.rows.length === 1 ||
                    row.action === 'unresolved' ||
                    !!row.membershipChange ||
                    !!row.orgUnitChange ||
                    row.external.length > 0 ||
                    row.before?.roster === 'conflict')
                }
              >
                <summary className={styles.snapshotMemberSummary}>
                  {snapshot ? (
                    <span className={styles.snapshotMemberIdentity}>
                      {identity}
                      {row.action === 'unresolved' ? (
                        <Badge kind="warning">Needs decision</Badge>
                      ) : !hasWork ? (
                        <Badge kind="neutral">Will not run</Badge>
                      ) : applyUnavailable ? (
                        <Badge kind="warning">Blocked</Badge>
                      ) : (
                        <Badge kind="info">Will run</Badge>
                      )}
                    </span>
                  ) : (
                    identity
                  )}
                </summary>
                <div className={styles.snapshotMemberBody}>
                  {manualResync ? (
                    <ExternalSteps steps={row.external} />
                  ) : row.action === 'unresolved' ? (
                    <p>
                      Resolve this row to preview profile and membership
                      changes.
                    </p>
                  ) : (
                    <>
                      <ProfileChanges row={row} />
                      {row.orgUnitChange ? (
                        <p>
                          <strong>Workspace organizational unit:</strong>{' '}
                          {row.orgUnitChange.from ?? 'New account'} →{' '}
                          {row.orgUnitChange.to}
                        </p>
                      ) : row.before?.orgUnitPath ? (
                        <p>
                          <strong>Workspace organizational unit:</strong>{' '}
                          {row.before.orgUnitPath} (unchanged)
                        </p>
                      ) : null}
                      <h3>Managed groups</h3>
                      {row.currentGroups.length || additions.length ? (
                        <ul className={styles.snapshotGroupList} role="list">
                          {row.currentGroups.map((group) => (
                            <ManagedGroup
                              key={group}
                              group={group}
                              change={
                                removals.some((item) => item.group === group)
                                  ? 'Remove'
                                  : undefined
                              }
                            />
                          ))}
                          {additions.map(({ group }) => (
                            <ManagedGroup
                              key={group}
                              group={group}
                              change="Add"
                            />
                          ))}
                        </ul>
                      ) : (
                        <p>No managed groups.</p>
                      )}
                      <ExternalSteps steps={row.external} />
                    </>
                  )}
                  {row.action === 'unresolved' && review.kind === 'snapshot' ? (
                    <>
                      <p>
                        The linked or new account must match the row's ACM
                        address, if present. To create an account, name a
                        specific team or set <code>roster</code> to{' '}
                        <code>"memberAtLarge"</code> or <code>"retired"</code>.
                      </p>
                      <label>
                        Decision{' '}
                        <select
                          value={decisions[row.index]?.action ?? 'link'}
                          onChange={(event) =>
                            setDecisions({
                              ...decisions,
                              [row.index]: {
                                action: event.target.value as 'link' | 'create',
                                value: '',
                              },
                            })
                          }
                        >
                          <option value="link">Link existing account</option>
                          <option value="create">Create exact account</option>
                        </select>
                      </label>
                      <label>
                        <span>
                          {decisions[row.index]?.action === 'create'
                            ? 'Exact ACM address'
                            : 'Workspace user ID'}
                          <span className="requiredMarker" aria-hidden="true">
                            {' '}
                            *
                          </span>
                        </span>
                        <input
                          required
                          value={decisions[row.index]?.value ?? ''}
                          onChange={(event) =>
                            setDecisions({
                              ...decisions,
                              [row.index]: {
                                action: decisions[row.index]?.action ?? 'link',
                                value: event.target.value,
                              },
                            })
                          }
                        />
                      </label>
                    </>
                  ) : null}
                </div>
              </details>
            );
          })}
        </div>
      ) : null}
      {!manualResync ? <DeletionTargets preview={preview} /> : null}
      {unresolved.length && snapshot ? (
        <button
          type="button"
          disabled={
            busy || unresolved.some((row) => !decisions[row.index]?.value)
          }
          onClick={() => {
            onRepreview({
              ...snapshot,
              members: snapshot.members.map((member, index) => {
                const decision = decisions[index];
                if (!decision) {
                  return member;
                }
                return {
                  ...member,
                  intent:
                    decision.action === 'link'
                      ? { action: 'link', workspaceUserId: decision.value }
                      : { action: 'create', acmEmail: decision.value },
                };
              }),
            });
          }}
        >
          Preview decisions
        </button>
      ) : null}
      {noChangesToApply ? (
        <p role="status">No changes to apply.</p>
      ) : (
        <>
          {applyUnavailable ? (
            <p role="status">
              {preview.removalsBlocked
                ? 'Apply unavailable: this full snapshot is not safe to apply.'
                : 'Apply unavailable: Directory writes are disabled.'}
            </p>
          ) : null}
          <label className={styles.snapshotConfirmCheck}>
            <input
              type="checkbox"
              required
              checked={confirmed}
              onChange={(event) => onConfirmedChange(event.target.checked)}
              disabled={busy || applyUnavailable}
            />
            <span>
              {hasDeletions
                ? 'I authorize deletion of the listed Google Workspace accounts despite their listed outstanding external cleanup, and authorize any other listed changes.'
                : 'I authorize these changes.'}
              <span className="requiredMarker" aria-hidden="true">
                {' '}
                *
              </span>
            </span>
          </label>
        </>
      )}
    </>
  );
}

export default SnapshotPreview;
