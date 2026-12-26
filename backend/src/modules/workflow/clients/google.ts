import { google, gmail_v1, admin_directory_v1 } from 'googleapis';
import { withLogging } from '@lib/google';
import { env } from '../../../env';

const auth = new google.auth.GoogleAuth({
  credentials: env.GOOGLE_CREDENTIALS,
  scopes: [
    'https://www.googleapis.com/auth/admin.directory.user',
    'https://www.googleapis.com/auth/admin.directory.group',
    'https://www.googleapis.com/auth/gmail.send',
    'https://www.googleapis.com/auth/admin.directory.orgunit.readonly',
  ],
  clientOptions: {
    subject: env.GOOGLE_WORKSPACE_ADMIN,
  },
});

export const googleAdminClient = withLogging(
  new admin_directory_v1.Admin({ auth, timeout: 25_000 }),
);

export const gmailClient = new gmail_v1.Gmail({ auth });
