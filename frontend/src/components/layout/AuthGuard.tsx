import { useEffect, useRef, type ReactNode } from 'react';
import useAuth from '../../hooks/useAuth';
import useToast from '../../hooks/useToast';
import Navbar from './Navbar';

function AuthGuard({ children }: { children: ReactNode }) {
  const { user, loading, authError, signOut } = useAuth();
  const { showToast } = useToast();
  const reportedError = useRef<Error | null>(null);

  useEffect(() => {
    if (authError && authError !== reportedError.current) {
      reportedError.current = authError;
      showToast(authError.message, 'error', true);
    }
  }, [authError, showToast]);

  if (!user) {
    return (
      <main className="appShell">
        {loading ? (
          <p>Checking sign-in...</p>
        ) : (
          <>
            <h1>Exec Dashboard</h1>
            <a href="/api/auth/login">Sign in with Google</a>
          </>
        )}
      </main>
    );
  }

  return (
    <>
      <div className="appShell">
        <Navbar profile={user} signingOut={loading} onSignOut={signOut} />
        {!user.isExec ? (
          <p>Executive group membership is required to access the dashboard.</p>
        ) : null}
      </div>
      {user.isExec ? children : null}
    </>
  );
}

export default AuthGuard;
