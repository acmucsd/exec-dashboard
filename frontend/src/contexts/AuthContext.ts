import { createContext } from 'react';

export type AuthUser = {
  subject: string;
  email: string;
  name?: string;
  picture?: string;
  isExec: boolean;
  csrfToken: string;
};

export const AuthContext = createContext<{
  user: AuthUser | null;
  loading: boolean;
  authError: Error | null;
  signOut: () => Promise<void>;
} | null>(null);
