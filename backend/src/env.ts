import 'dotenv/config';
import { z } from 'zod';

const text = z.string().refine((value) => value.trim().length > 0);
const blankAsMissing = (value: unknown) => (value === '' ? undefined : value);
const optional = <Schema extends z.ZodType>(schema: Schema) =>
  z.preprocess(blankAsMissing, schema.optional());

const port = (min: number) =>
  text.pipe(z.coerce.number<string>().int().min(min).max(65535));

const json = <Schema extends z.ZodType>(schema: Schema) =>
  z.string().transform((value, ctx) => {
    try {
      const raw: unknown = JSON.parse(value);
      return schema.parse(raw);
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Invalid JSON configuration' });
      return z.NEVER;
    }
  });

const envSchema = z.object({
  HOST: z.preprocess(blankAsMissing, text.default('127.0.0.1')),
  PORT: port(0).default(3001).describe('an integer from 0 to 65535'),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'log', 'debug', 'verbose'])
    .optional()
    .describe('fatal, error, warn, log, debug, or verbose'),
  NODE_ENV: optional(text),
  POSTGRES_HOST: optional(text),
  POSTGRES_PORT: z
    .preprocess(blankAsMissing, port(1).default(5432))
    .describe('an integer from 1 to 65535'),
  POSTGRES_DB: optional(text),
  POSTGRES_USER: optional(text),
  POSTGRES_PASSWORD: z.string().optional(),
  GOOGLE_DIRECTORY_WRITES_ENABLED: optional(z.enum(['true', 'false']))
    .transform((value) => value === 'true')
    .describe('true or false'),
  GOOGLE_CREDENTIALS: json(
    z.looseObject({
      client_email: text,
      private_key: text,
    }),
  ).describe('a service account JSON object with client_email and private_key'),
  GOOGLE_WORKSPACE_ADMIN: text,
  SESSION_SECRET: z
    .string()
    .refine((value) => value.length >= 32 && value.trim().length > 0)
    .optional()
    .describe('nonblank text at least 32 characters long'),
  GOOGLE_OAUTH_CLIENT_ID: text,
  GOOGLE_OAUTH_CLIENT_SECRET: text,
  GOOGLE_OAUTH_CALLBACK_URL: z
    .string()
    .refine((value) => {
      try {
        const { protocol, hostname } = new URL(value);
        return (
          protocol === 'https:' ||
          (protocol === 'http:' &&
            ['localhost', '127.0.0.1', '[::1]'].includes(hostname))
        );
      } catch {
        return false;
      }
    })
    .describe('an HTTPS URL or an HTTP URL on localhost, 127.0.0.1, or [::1]'),
  GOOGLE_ALLOWED_DOMAIN: text.transform((value) => value.toLowerCase()),
  GITHUB_ORG: optional(text),
  GITHUB_TOKEN: optional(text),
  AWS_REGION: optional(text),
  SES_ACCESS_KEY_ID: optional(text),
  SES_SECRET_ACCESS_KEY: optional(text),
  SES_SENDER: optional(text),
  KARTANA_INTERNAL_URL: optional(text),
  KARTANA_API_SECRET: optional(text),
  VAULT_TEAM_CREDS: optional(
    json(
      z.record(
        z.string(),
        z.object({
          organizationId: text,
          collections: z.tuple([text]).rest(z.unknown()),
        }),
      ),
    ),
  ).describe('a JSON object mapping teams to organization and collection IDs'),
  VAULT_ADMIN_PASSWORD: optional(text),
  VAULT_ADMIN_USERNAME: optional(text),
  VAULTWARDEN_INTERNAL_URL: optional(text),
});

const result = envSchema.safeParse(process.env);
if (!result.success) {
  const invalid = result.error.issues.map(({ path }) => {
    const key = path[0] as keyof typeof envSchema.shape;
    return `${key}: expected ${envSchema.shape[key].description ?? 'nonblank text'}`;
  });
  throw new Error(`Invalid backend environment:\n${invalid.join('\n')}`);
}

export const env = result.data;
