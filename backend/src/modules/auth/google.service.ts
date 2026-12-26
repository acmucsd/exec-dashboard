import { Injectable } from '@nestjs/common';
import { Auth, google } from 'googleapis';
import { verifiedGroupId, withLogging } from '@lib/google';
import {
  GW_GROUP_BOARD,
  GW_GROUP_EXEC,
} from '@modules/workflow/constants/googleWorkspace';
import { env } from '../../env';
import { authConfig } from './auth.config';

export type GoogleIdentity = {
  subject: string;
  email: string;
  name?: string;
  picture?: string;
};

function googleProfilePicture(picture: unknown): string | undefined {
  if (typeof picture !== 'string') {
    return;
  }

  try {
    const url = new URL(picture);
    if (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      (url.hostname === 'googleusercontent.com' ||
        url.hostname.endsWith('.googleusercontent.com'))
    ) {
      return url.href;
    }
  } catch {
    return undefined;
  }
}

/** Handles Google OAuth identity and direct Exec membership checks. */
@Injectable()
export class GoogleService {
  private oauth() {
    const config = authConfig();
    return new google.auth.OAuth2(
      config.clientId,
      config.clientSecret,
      config.callback,
    );
  }

  authorizationUrl(state: string, nonce: string, challenge: string): string {
    const config = authConfig();

    return this.oauth().generateAuthUrl({
      scope: ['openid', 'email', 'profile'],
      state,
      nonce,
      code_challenge_method: Auth.CodeChallengeMethod.S256,
      code_challenge: challenge,
      hd: config.domain,
    });
  }

  async verifyCode(
    code: string,
    verifier: string,
    nonce: string,
  ): Promise<GoogleIdentity> {
    const config = authConfig();
    const oauth = this.oauth();
    const { tokens } = await oauth.getToken({
      code,
      codeVerifier: verifier,
      redirect_uri: config.callback,
    });

    if (!tokens.id_token) {
      throw new Error('Missing ID token');
    }

    const ticket = await oauth.verifyIdToken({
      idToken: tokens.id_token,
      audience: config.clientId,
    });
    const payload = ticket.getPayload();

    if (
      !payload ||
      !payload.sub ||
      !payload.email ||
      payload.email_verified !== true ||
      payload.hd?.toLowerCase() !== config.domain ||
      payload.nonce !== nonce ||
      !['accounts.google.com', 'https://accounts.google.com'].includes(
        payload.iss,
      ) ||
      payload.aud !== config.clientId ||
      !payload.exp ||
      payload.exp <= Math.floor(Date.now() / 1000)
    ) {
      throw new Error('Invalid ID token claims');
    }

    return {
      subject: payload.sub,
      email: payload.email,
      name:
        typeof payload.name === 'string'
          ? payload.name.trim() || undefined
          : undefined,
      picture: googleProfilePicture(payload.picture),
    };
  }

  async isDirectExec(subject: string): Promise<boolean> {
    const auth = new google.auth.GoogleAuth({
      credentials: env.GOOGLE_CREDENTIALS,
      scopes: ['https://www.googleapis.com/auth/admin.directory.group'],
      clientOptions: { subject: env.GOOGLE_WORKSPACE_ADMIN },
    });
    const directory = withLogging(
      google.admin({ version: 'directory_v1', auth }),
    );
    const [board, exec] = await Promise.all([
      directory.groups.get({ groupKey: GW_GROUP_BOARD }),
      directory.groups.get({ groupKey: GW_GROUP_EXEC }),
    ]);
    const boardId = verifiedGroupId(board.data, GW_GROUP_BOARD);
    const execId = verifiedGroupId(exec.data, GW_GROUP_EXEC);

    if (boardId === execId) {
      throw new Error('Unsafe group configuration');
    }

    let pageToken: string | undefined;
    let isDirectExec = false;
    do {
      const { data } = await directory.members.list({
        groupKey: execId,
        includeDerivedMembership: false,
        maxResults: 200,
        pageToken,
      });

      for (const member of data.members ?? []) {
        if (member.id === subject && member.status === 'ACTIVE') {
          isDirectExec = true;
        }
      }

      pageToken = data.nextPageToken ?? undefined;
    } while (pageToken);

    return isDirectExec;
  }
}
