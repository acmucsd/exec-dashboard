import { useEffect, useRef, useState } from 'react';
import {
  applyMemberSnapshot,
  applyResyncMember,
  createMember,
  exportMemberSnapshot,
  previewCreateMember,
  previewMemberSnapshot,
  previewRemoveMember,
  previewResyncMember,
  previewUpdateMember,
  removeMember,
  updateMember,
} from '../lib/api/MemberAPI';
import { HttpError } from '../lib/clients/requests';
import MemberFormModal from '../components/members/MemberFormModal';
import MembersTable from '../components/members/MembersTable';
import SnapshotModal from '../components/member-review/SnapshotModal';
import useMembers from '../hooks/useMembers';
import useToast from '../hooks/useToast';
import { ROSTER_LABELS } from '../types';
import type {
  ManagedRoster,
  Member,
  MemberForm,
  MemberSnapshot,
  SnapshotRecord,
  SnapshotReview,
} from '../types';
import styles from './BoardMembers.module.css';

const emptyForm: MemberForm = {
  firstName: '',
  lastName: '',
  team: '',
  position: 'Member',
  graduationYear: String(new Date().getFullYear() + 1),
  email: '',
  acmEmail: '',
  githubUsername: '',
  discordUsername: '',
};

export default function BoardMembers() {
  const { showToast } = useToast();
  const { members, warnings, loading, loadMembers } = useMembers();
  const [preparing, setPreparing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [form, setForm] = useState<MemberForm>(emptyForm);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const editingId = editingMember?.workspaceUserId ?? null;
  const [formOpen, setFormOpen] = useState(false);
  const [review, setReview] = useState<SnapshotReview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const lock = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const originRef = useRef<HTMLElement | null>(null);
  const busy = preparing || applying || loading;
  const dialog = review ? 'review' : formOpen ? 'form' : null;
  useEffect(() => {
    if (!dialog && originRef.current) {
      const origin = originRef.current;
      const target = loading
        ? headingRef.current
        : origin.isConnected
          ? origin
          : addRef.current;
      target?.focus();
      originRef.current = null;
    }
  }, [dialog, loading]);
  const closeDialog = () => {
    if (preparing || applying) {
      return;
    }
    setReview(null);
    setFormOpen(false);
    setConfirmed(false);
  };
  const previewForm = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) {
      return;
    }
    const roster: ManagedRoster =
      form.team === ROSTER_LABELS.retired
        ? 'retired'
        : form.team === ROSTER_LABELS.memberAtLarge
          ? 'memberAtLarge'
          : 'board';
    const record: SnapshotRecord = {
      firstName: form.firstName,
      lastName: form.lastName,
      position: roster === 'board' ? form.position || null : null,
      roster,
      team: roster === 'board' ? form.team || null : null,
      graduationYear:
        form.graduationYear === '' ? null : Number(form.graduationYear),
      email: form.email || null,
      acmEmail: form.acmEmail || null,
      githubUsername: form.githubUsername || null,
      discordUsername: form.discordUsername || null,
      ...(editingId
        ? { workspaceUserId: editingId }
        : { intent: { action: 'create', acmEmail: form.acmEmail } }),
    };
    setPreparing(true);
    try {
      const preview = editingId
        ? await previewUpdateMember(editingId, record)
        : await previewCreateMember(record);
      setConfirmed(false);
      setReview(
        editingId
          ? {
              kind: 'update',
              memberId: editingId,
              record,
              preview,
              result: null,
            }
          : { kind: 'create', record, preview, result: null },
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Unable to preview member',
        'error',
        true,
      );
    } finally {
      setPreparing(false);
    }
  };
  const editMember = (member: Member, origin: HTMLElement | null) => {
    originRef.current = origin;
    setEditingMember(member);
    setForm({
      firstName: member.firstName,
      lastName: member.lastName,
      team:
        member.roster === 'memberAtLarge' || member.roster === 'retired'
          ? ROSTER_LABELS[member.roster]
          : (member.team ?? ''),
      position:
        member.position === ROSTER_LABELS.memberAtLarge
          ? ''
          : (member.position ?? ''),
      graduationYear:
        member.graduationYear === null ? '' : String(member.graduationYear),
      email: member.email ?? '',
      acmEmail: member.acmEmail,
      githubUsername: member.githubUsername ?? '',
      discordUsername: member.discordUsername ?? '',
    });
    setFormOpen(true);
  };
  const previewRemoval = async (member: Member, origin: HTMLElement) => {
    if (busy) {
      return;
    }
    originRef.current = origin;
    setPreparing(true);
    try {
      const preview = await previewRemoveMember(member.workspaceUserId);
      setConfirmed(false);
      setReview({
        kind: 'remove',
        memberId: member.workspaceUserId,
        preview,
        result: null,
      });
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Unable to preview account deletion',
        'error',
        true,
      );
    } finally {
      setPreparing(false);
    }
  };
  const previewResync = async (memberId: string, origin: HTMLElement) => {
    if (busy) {
      return;
    }
    setPreparing(true);
    try {
      const preview = await previewResyncMember(memberId);
      originRef.current = origin;
      setConfirmed(false);
      setReview({ kind: 'resync', memberId, preview, result: null });
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Unable to preview assignment resync',
        'error',
        true,
      );
    } finally {
      setPreparing(false);
    }
  };
  const previewSnapshot = async (snapshot: MemberSnapshot) => {
    if (busy) {
      return;
    }
    setPreparing(true);
    try {
      const preview = await previewMemberSnapshot(snapshot);
      setConfirmed(false);
      setReview({ kind: 'snapshot', snapshot, preview, result: null });
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Unable to preview snapshot',
        'error',
        true,
      );
    } finally {
      setPreparing(false);
    }
  };
  const applyReview = async () => {
    if (
      !review ||
      !confirmed ||
      !review.preview.applyEnabled ||
      !review.preview.confirmation ||
      review.result ||
      review.applyError ||
      lock.current
    ) {
      return;
    }
    const resync = review.kind === 'resync';
    lock.current = true;
    setApplying(true);
    try {
      const token = review.preview.confirmation;
      let result;
      switch (review.kind) {
        case 'remove':
          result = await removeMember(review.memberId, token);
          break;
        case 'resync':
          result = await applyResyncMember(review.memberId, token);
          break;
        case 'create':
          result = await createMember(review.record, token);
          break;
        case 'update':
          result = await updateMember(review.memberId, review.record, token);
          break;
        case 'snapshot':
          result = await applyMemberSnapshot(review.snapshot, token);
          break;
      }
      setReview((current) => (current ? { ...current, result } : current));
      if (result.failed) {
        showToast(
          [result.failed.message, result.recovery].filter(Boolean).join(' '),
          'error',
          true,
        );
      } else {
        const outstanding = result.applied.some(({ external }) =>
          external.some(
            ({ status }) =>
              status === 'unavailable' ||
              status === 'manual-review' ||
              status === 'bypassed',
          ),
        );
        showToast(
          outstanding
            ? 'External access still needs manual review.'
            : result.applied.some(
                  ({ completed, external }) =>
                    completed.length ||
                    external.some(({ status }) => status === 'completed'),
                )
              ? 'All planned changes completed.'
              : 'No changes were needed.',
          outstanding ? 'error' : 'success',
        );
      }
      setFormOpen(false);
    } catch (err) {
      const notAttempted =
        err instanceof HttpError &&
        err.code === 'DIRECTORY_APPLY_NOT_ATTEMPTED';
      const applyError = {
        message:
          err instanceof HttpError
            ? err.message
            : 'The dashboard couldn’t confirm what changed.',
        notAttempted,
      };
      setReview((current) => (current ? { ...current, applyError } : current));
      showToast(
        notAttempted
          ? applyError.message
          : [
              applyError.message,
              'Do not retry until you verify the outcome.',
              review.preview.removals.length > 0 &&
                'Ask a Workspace admin to verify each exact deletion target.',
              review.preview.rows.some((row) => row.action === 'create') &&
                'Ask a Workspace admin to verify whether the new accounts exist.',
              resync
                ? 'Check current external access.'
                : review.preview.rows.length > 0 &&
                  'Check current profiles, organizational units, group memberships, and external access.',
            ]
              .filter(Boolean)
              .join(' '),
        'error',
        true,
      );
      setFormOpen(false);
    } finally {
      if (!resync) {
        void loadMembers();
      }
      lock.current = false;
      setApplying(false);
    }
  };
  const download = async () => {
    try {
      const { snapshot, warningCount } = await exportMemberSnapshot();
      if (warningCount) {
        showToast(
          `Export has ${warningCount} Directory warning(s); review roster warnings.`,
          'error',
          true,
        );
      }
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(snapshot, null, 2)], {
          type: 'application/json',
        }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = 'members-snapshot.json';
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      showToast(
        `Exported ${snapshot.members.length} members. Keep this file private.`,
        'success',
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Unable to export',
        'error',
        true,
      );
    }
  };
  return (
    <div className="appShell">
      {review ? (
        <SnapshotModal
          review={review}
          confirmed={confirmed}
          isApplying={applying}
          isPreparing={preparing}
          onConfirmedChange={setConfirmed}
          onApply={() => void applyReview()}
          onRepreview={(snapshot) => void previewSnapshot(snapshot)}
          onCancel={closeDialog}
        />
      ) : null}
      {dialog === 'form' ? (
        <MemberFormModal
          form={form}
          editingMember={editingMember}
          isPreparing={preparing}
          onChange={(event) =>
            setForm((current) => ({
              ...current,
              [event.target.name]: event.target.value,
            }))
          }
          onSubmit={(event) => void previewForm(event)}
          onClose={closeDialog}
        />
      ) : null}
      <header className={styles.pageHeader} inert={dialog !== null}>
        <h1 ref={headingRef} tabIndex={-1}>
          Board roster
        </h1>
        <div className={styles.headerActions}>
          <button
            ref={addRef}
            type="button"
            disabled={busy}
            onClick={(event) => {
              originRef.current = event.currentTarget;
              setForm(emptyForm);
              setEditingMember(null);
              setFormOpen(true);
            }}
          >
            Add
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={(event) => {
              originRef.current = event.currentTarget;
              inputRef.current?.click();
            }}
          >
            Import
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => void download()}
          >
            Export
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => void loadMembers()}
          >
            Refresh
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".json,application/json"
            hidden
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file) {
                return;
              }
              void file
                .text()
                .then((text) =>
                  previewSnapshot(JSON.parse(text) as MemberSnapshot),
                )
                .catch((err: unknown) =>
                  showToast(
                    err instanceof Error ? err.message : 'Unable to read JSON',
                    'error',
                    true,
                  ),
                );
            }}
          />
        </div>
      </header>
      {warnings.length ? (
        <div
          className={styles.directoryWarnings}
          role="alert"
          inert={dialog !== null}
        >
          {warnings.map((warning, index) => {
            const isError = warning.startsWith(
              'Conflicting managed memberships for ',
            );
            return (
              <div
                className={`${styles.directoryWarning} ${isError ? 'status-error' : 'status-warning'}`}
                key={index}
              >
                <strong>{isError ? 'Error' : 'Warning'}:</strong> {warning}
              </div>
            );
          })}
        </div>
      ) : null}
      <div inert={dialog !== null}>
        <MembersTable
          members={members}
          isLoading={loading}
          busy={busy}
          onEdit={editMember}
          onResync={(memberId, origin) => void previewResync(memberId, origin)}
          onDelete={(member, origin) => void previewRemoval(member, origin)}
        />
      </div>
    </div>
  );
}
