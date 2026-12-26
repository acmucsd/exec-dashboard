import { useId } from 'react';
import Modal from '../ui/Modal';
import { ROSTER_LABELS, type Member, type MemberForm } from '../../types';
import modalStyles from '../ui/Modal.module.css';
import styles from './MemberFormModal.module.css';

const TEAM_OPTIONS = [
  'Exec',
  'AI',
  'Cyber',
  'Development',
  'Events',
  'External',
  'Finance',
  'Hack',
  'Hackathon',
  'Innovate',
  'Membership',
  'Outreach',
  'Projects',
];

const EXEC_POSITIONS = ['President', 'VP'];
const POSITION_OPTIONS = [
  ...EXEC_POSITIONS,
  'Board',
  'Staff',
  'Applicant',
  'Member',
];

function MemberFormModal({
  form,
  editingMember,
  isPreparing,
  onChange,
  onSubmit,
  onClose,
}: {
  form: MemberForm;
  editingMember: Member | null;
  isPreparing: boolean;
  onChange: (
    event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>,
  ) => void;
  onSubmit: (event: React.FormEvent) => void;
  onClose: () => void;
}) {
  const formId = useId();
  const emailRequired = editingMember?.email !== null;
  const graduationYearRequired = editingMember?.graduationYear !== null;
  const positionRequired =
    form.team !== ROSTER_LABELS.memberAtLarge &&
    form.team !== ROSTER_LABELS.retired;
  const positions = form.team === 'Exec' ? EXEC_POSITIONS : POSITION_OPTIONS;
  const requiredMarker = (
    <span className="requiredMarker" aria-hidden="true">
      {' '}
      *
    </span>
  );

  return (
    <Modal
      className={modalStyles.member}
      eyebrow={editingMember ? 'Edit existing member' : 'New member'}
      title={editingMember ? 'Update member' : 'Add a member'}
      onDismiss={onClose}
      actions={[
        <button
          key="cancel"
          type="button"
          className="secondary"
          onClick={onClose}
          disabled={isPreparing}
        >
          Cancel
        </button>,
        <button key="submit" type="submit" form={formId} disabled={isPreparing}>
          {isPreparing ? (
            <>
              <span className={styles.loadingSpinner} aria-hidden="true" />
              Preparing preview...
            </>
          ) : editingMember ? (
            'Review changes'
          ) : (
            'Review new member'
          )}
        </button>,
      ]}
    >
      <form id={formId} onSubmit={onSubmit}>
        <fieldset className={styles.memberForm} disabled={isPreparing}>
          <div className={styles.twoUp}>
            <label>
              <span>First name{requiredMarker}</span>
              <input
                name="firstName"
                value={form.firstName}
                onChange={onChange}
                required
              />
            </label>
            <label>
              <span>Last name{requiredMarker}</span>
              <input
                name="lastName"
                value={form.lastName}
                onChange={onChange}
                required
              />
            </label>
          </div>

          <div className={styles.twoUp}>
            <label>
              <span>Team or roster{requiredMarker}</span>
              <select
                name="team"
                value={form.team}
                onChange={onChange}
                required
              >
                <option value="" disabled hidden>
                  Select a team or roster
                </option>
                <option>{ROSTER_LABELS.memberAtLarge}</option>
                <option>{ROSTER_LABELS.retired}</option>
                {TEAM_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Position{positionRequired && requiredMarker}</span>
              <select
                name="position"
                value={
                  positionRequired && positions.includes(form.position)
                    ? form.position
                    : ''
                }
                onChange={onChange}
                disabled={!positionRequired}
                required={positionRequired}
              >
                <option value="">
                  {positionRequired ? 'Select a position' : 'Not applicable'}
                </option>
                {positionRequired &&
                  positions.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
              </select>
            </label>
          </div>

          <div className={styles.twoUp}>
            <label>
              <span>
                Graduation year{graduationYearRequired && requiredMarker}
              </span>
              <input
                name="graduationYear"
                type="number"
                value={form.graduationYear}
                onChange={onChange}
                required={graduationYearRequired}
              />
            </label>
            <label>
              <span>Personal email{emailRequired && requiredMarker}</span>
              <input
                name="email"
                type="email"
                value={form.email}
                onChange={onChange}
                required={emailRequired}
              />
            </label>
          </div>

          <div className={styles.twoUp}>
            <label>
              <span>
                ACM primary email{!editingMember ? ' (exact address)' : ''}
                {requiredMarker}
              </span>
              <input
                name="acmEmail"
                type="email"
                value={form.acmEmail}
                onChange={onChange}
                required
                readOnly={!!editingMember}
              />
            </label>
            <label>
              GitHub username
              <input
                name="githubUsername"
                value={form.githubUsername}
                onChange={onChange}
              />
            </label>
          </div>

          <label>
            Discord username
            <input
              name="discordUsername"
              value={form.discordUsername}
              onChange={onChange}
              aria-describedby="discord-username-help"
            />
          </label>
        </fieldset>
      </form>
    </Modal>
  );
}

export default MemberFormModal;
