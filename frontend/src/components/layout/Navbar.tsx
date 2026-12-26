import Avatar from '../ui/Avatar';
import styles from './Navbar.module.css';

function Navbar({
  profile,
  signingOut,
  onSignOut,
}: {
  profile: { name?: string; picture?: string; email: string };
  signingOut: boolean;
  onSignOut: () => Promise<void>;
}) {
  const { name, picture, email } = profile;

  return (
    <header
      className={styles.accountBar}
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          event.currentTarget
            .querySelector<HTMLElement>('#account-panel:popover-open')
            ?.hidePopover();
        }
      }}
    >
      <p className={`eyebrow ${styles.navbarTitle}`}>Exec Dashboard</p>
      <button
        type="button"
        className={styles.accountAvatar}
        aria-label="Account options"
        popoverTarget="account-panel"
      >
        <Avatar key={picture} name={name} picture={picture} email={email} />
      </button>
      <div id="account-panel" className={styles.accountPanel} popover="auto">
        <div className={styles.accountAvatar} aria-hidden="true">
          <Avatar key={picture} name={name} picture={picture} email={email} />
        </div>
        {name ? <strong>{name}</strong> : null}
        <p>{email}</p>
        <button
          type="button"
          className="secondary"
          onClick={() => void onSignOut()}
          disabled={signingOut}
        >
          Sign out
        </button>
      </div>
    </header>
  );
}

export default Navbar;
