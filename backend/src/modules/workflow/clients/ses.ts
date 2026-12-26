import { SESClient } from '@aws-sdk/client-ses';
import { env } from '../../../env';

export const sesClient =
  env.SES_ACCESS_KEY_ID && env.SES_SECRET_ACCESS_KEY
    ? new SESClient({
        region: env.AWS_REGION,
        credentials: {
          accessKeyId: env.SES_ACCESS_KEY_ID,
          secretAccessKey: env.SES_SECRET_ACCESS_KEY,
        },
      })
    : undefined;
