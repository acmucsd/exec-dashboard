import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import type { SessionData } from 'express-session';
import {
  authConfig,
  LOGIN_TTL,
  SESSION_COOKIE,
  SESSION_TTL,
  sessionCookie,
  sessionMaxAge,
} from './auth.config';
import { GoogleService, type GoogleIdentity } from './google.service';

export type AuthenticatedRequest = Request & {
  auth: { subject: string; email: string };
};
type AuthSession = GoogleIdentity & {
  csrfToken: string;
  expiresAt: number;
};
type PendingLogin = {
  state: string;
  verifier: string;
  nonce: string;
  expiresAt: number;
};
declare module 'express-session' {
  interface SessionData {
    auth?: AuthSession;
    login?: PendingLogin;
  }
}

const LOGIN_RATE_WINDOW = 60 * 1000;
const MAX_LOGINS_PER_WINDOW = 60;
const random = () => randomBytes(32).toString('base64url');

function finishSessionWrite(
  write: (done: (error?: Error | null) => void) => unknown,
) {
  return new Promise<void>((resolve, reject) => {
    write((error) => (error ? reject(error) : resolve()));
  });
}

@Injectable()
export class AuthService {
  private readonly sessionWrites = new Set<string>();
  private loginWindowStart = 0;
  private loginsInWindow = 0;

  constructor(private readonly google: GoogleService) {}

  private async writeSession<T>(
    req: Request,
    write: () => Promise<T>,
    busyError: () => HttpException = () => new UnauthorizedException(),
  ) {
    // serialize writes to the same id
    // prevent in-flight requests from restoring the old session ID after a rotation
    const id = req.sessionID;
    if (this.sessionWrites.has(id)) {
      throw busyError();
    }

    this.sessionWrites.add(id);

    try {
      return await write();
    } finally {
      this.sessionWrites.delete(id);
    }
  }

  private storedSession(req: Request) {
    return new Promise<SessionData | null | undefined>((resolve, reject) => {
      req.sessionStore.get(req.sessionID, (error: Error | null, data) => {
        if (error) {
          reject(error);
        } else {
          resolve(data);
        }
      });
    });
  }

  private saveSession(req: Request) {
    req.session.cookie.maxAge = Math.max(1, sessionMaxAge(req.session));
    return finishSessionWrite((done) => req.session.save(done));
  }

  async login(req: Request) {
    const now = Date.now();

    if (now - this.loginWindowStart >= LOGIN_RATE_WINDOW) {
      this.loginWindowStart = now;
      this.loginsInWindow = 0;
    }

    if (++this.loginsInWindow > MAX_LOGINS_PER_WINDOW) {
      throw new HttpException(
        'Too many login attempts',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (!req.session) {
      throw new ServiceUnavailableException('Authentication requires HTTPS');
    }

    return this.writeSession(req, async () => {
      if (req.session.auth && !(await this.storedSession(req))?.auth) {
        await finishSessionWrite((done) => req.session.regenerate(done));
      }

      const state = random();
      const verifier = random();
      const nonce = random();
      const challenge = createHash('sha256')
        .update(verifier)
        .digest('base64url');

      const url = this.google.authorizationUrl(state, nonce, challenge);

      req.session.login = {
        state,
        verifier,
        nonce,
        expiresAt: now + LOGIN_TTL,
      };

      await this.saveSession(req);
      return url;
    });
  }

  async callback(req: Request, state: unknown, code: unknown) {
    if (
      typeof state !== 'string' ||
      typeof code !== 'string' ||
      !code ||
      req.session?.login?.state !== state
    ) {
      throw new UnauthorizedException();
    }

    await this.writeSession(req, async () => {
      const login = (await this.storedSession(req))?.login;
      if (login?.state !== state || login.expiresAt <= Date.now()) {
        throw new UnauthorizedException();
      }

      req.session.login = undefined;
      await this.saveSession(req);

      let identity: GoogleIdentity;
      try {
        identity = await this.google.verifyCode(
          code,
          login.verifier,
          login.nonce,
        );
      } catch {
        throw new UnauthorizedException('Google sign-in failed');
      }

      await finishSessionWrite((done) => req.session.regenerate(done));
      req.session.auth = {
        ...identity,
        csrfToken: random(),
        expiresAt: Date.now() + SESSION_TTL,
      };

      await this.saveSession(req);
    });
  }

  session(req: Request): AuthSession {
    const session = req.session?.auth;
    if (!session || session.expiresAt <= Date.now()) {
      throw new UnauthorizedException();
    }
    return session;
  }

  csrf(req: Request, session: AuthSession) {
    if (
      req.headers.origin !== authConfig().origin ||
      req.headers['x-csrf-token'] !== session.csrfToken
    ) {
      throw new ForbiddenException('Invalid CSRF token or origin');
    }
  }

  async isExec(session: AuthSession) {
    try {
      const isDirectExec = await this.google.isDirectExec(session.subject);
      return isDirectExec || session.email.toLowerCase() === 'dev@acmucsd.org';
    } catch {
      throw new ServiceUnavailableException(
        'Unable to verify executive access',
      );
    }
  }

  authenticate(req: Request): AuthSession {
    const session = this.session(req);

    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      this.csrf(req, session);
    }

    return session;
  }

  async logout(req: Request, res: Response) {
    const session = this.session(req);
    this.csrf(req, session);
    await this.writeSession(
      req,
      async () => {
        await finishSessionWrite((done) => req.session.destroy(done));
        res.clearCookie(SESSION_COOKIE, sessionCookie(authConfig().secure));
      },
      () =>
        new ConflictException('Sign-in is in progress. Try signing out again.'),
    );
  }
}
