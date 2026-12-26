import { useEffect, useState, type ReactNode } from 'react';
import { get, HttpError, logout, setCsrfToken } from '../lib/clients/requests';
import { AuthContext, type AuthUser } from './AuthContext';

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<Error | null>(null);

  useEffect(() => {
    let active = true;
    void get('/api/whoami', 'Unable to verify your access')
      .then((value) => {
        if (!active) {
          return;
        }
        const authUser = value as AuthUser;
        setCsrfToken(authUser.csrfToken);
        setUser(authUser);
      })
      .catch((err: unknown) => {
        if (!active || (err instanceof HttpError && err.status === 401)) {
          return;
        }
        setAuthError(
          new Error(
            (err instanceof Error && err.message) ||
              'Unable to verify your access',
          ),
        );
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const signOut = async () => {
    setLoading(true);
    try {
      await logout();
      setCsrfToken(null);
      setUser(null);
    } catch (err) {
      if (err instanceof HttpError && err.status === 401) {
        setCsrfToken(null);
        setUser(null);
      } else {
        setAuthError(
          new Error(
            (err instanceof Error && err.message) || 'Unable to sign out',
          ),
        );
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthContext value={{ user, loading, authError, signOut }}>
      {children}
    </AuthContext>
  );
}
