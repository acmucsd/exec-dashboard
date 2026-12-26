export class HttpError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

const errorMessageFrom = (body: unknown, fallback: string) => {
  if (typeof body === 'object' && body !== null && 'message' in body) {
    const message = body.message;
    if (typeof message === 'string') {
      const failures =
        'failures' in body && Array.isArray(body.failures)
          ? body.failures.flatMap((failure: unknown) =>
              typeof failure === 'object' &&
              failure !== null &&
              'email' in failure &&
              typeof failure.email === 'string' &&
              'error' in failure &&
              typeof failure.error === 'string'
                ? [`${failure.email}: ${failure.error}`]
                : [],
            )
          : [];
      return [message, ...failures].join('\n');
    }
    if (Array.isArray(message)) {
      return message.join(', ');
    }
  }
  return fallback;
};

let csrfToken: string | null = null;

export const setCsrfToken = (token: string | null) => {
  csrfToken = token;
};

const request = async (
  url: string,
  fallback: string,
  init?: RequestInit,
  emptyBody = false,
  onResponse?: (response: Response) => void,
): Promise<unknown> => {
  const headers = new Headers(init?.headers);
  if (init?.method && !['GET', 'HEAD', 'OPTIONS'].includes(init.method)) {
    if (!csrfToken) {
      throw new Error('Sign in again before making a request.');
    }
    headers.set('X-CSRF-Token', csrfToken);
  }
  const response = await fetch(url, {
    ...init,
    headers,
    credentials: 'same-origin',
  });

  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const code =
      typeof body === 'object' &&
      body !== null &&
      'code' in body &&
      typeof body.code === 'string'
        ? body.code
        : undefined;
    throw new HttpError(
      errorMessageFrom(body, fallback),
      response.status,
      code,
    );
  }

  onResponse?.(response);
  return emptyBody ? null : await response.json();
};

const jsonRequest = (
  method: 'POST' | 'PUT' | 'PATCH',
  url: string,
  fallback: string,
  body?: unknown,
  headers?: Record<string, string>,
) =>
  request(
    url,
    fallback,
    body === undefined
      ? { method, headers }
      : {
          method,
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify(body),
        },
  );

export const get = (
  url: string,
  fallback: string,
  onResponse?: (response: Response) => void,
) => request(url, fallback, undefined, false, onResponse);

export const logout = () =>
  request('/api/auth/logout', 'Unable to sign out', { method: 'POST' }, true);

export const post = jsonRequest.bind(null, 'POST');
export const put = jsonRequest.bind(null, 'PUT');
export const patch = jsonRequest.bind(null, 'PATCH');

// delete is a reserved keyword
export const httpDelete = (
  url: string,
  fallback: string,
  headers?: Record<string, string>,
) => request(url, fallback, { method: 'DELETE', headers });
