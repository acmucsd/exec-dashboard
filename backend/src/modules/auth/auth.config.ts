import type { NestExpressApplication } from '@nestjs/platform-express';
import session, { type SessionData } from 'express-session';
import createMemoryStore from 'memorystore';
import { randomBytes } from 'node:crypto';
import { env } from '../../env';

export const SESSION_COOKIE = 'ed_sess';
export const SESSION_TTL = 8 * 60 * 60 * 1000;
export const LOGIN_TTL = 10 * 60 * 1000;

const MemoryStore = createMemoryStore(session);
const processSessionSecret = randomBytes(32).toString('base64url');

export function sessionCookie(secure: boolean) {
  return { secure, httpOnly: true, sameSite: 'lax' as const, path: '/' };
}

export function sessionMaxAge(data: Partial<SessionData>) {
  return (
    Math.max(data.auth?.expiresAt ?? 0, data.login?.expiresAt ?? 0) - Date.now()
  );
}

export function configureAuthSession(app: NestExpressApplication) {
  const config = authConfig();

  // allows the server to be fronted by a reverse proxy that handles TLS
  if (config.secure) {
    app.set('trust proxy', 1);
  }

  const store: session.Store = new MemoryStore({
    max: 1000,
    checkPeriod: LOGIN_TTL,
    ttl: (_options, data: SessionData) => Math.max(1, sessionMaxAge(data)),
  });

  store.touch = undefined;
  const middleware = session({
    name: SESSION_COOKIE,
    secret: config.sessionSecret,
    store,
    resave: false,
    saveUninitialized: false,
    cookie: sessionCookie(config.secure),
  });

  app.use((...args: Parameters<typeof middleware>) => {
    const [req, , next] = args;

    if (config.secure && !req.secure) {
      return next();
    }

    return middleware(...args);
  });
}

export function authConfig() {
  const {
    GOOGLE_OAUTH_CLIENT_ID: clientId,
    GOOGLE_OAUTH_CLIENT_SECRET: clientSecret,
    GOOGLE_OAUTH_CALLBACK_URL: callback,
    GOOGLE_ALLOWED_DOMAIN: domain,
    SESSION_SECRET: sessionSecret = processSessionSecret,
  } = env;

  const url = new URL(callback);
  return {
    clientId,
    clientSecret,
    domain,
    callback,
    origin: url.origin,
    secure: url.protocol === 'https:',
    sessionSecret,
  };
}
