import { BadRequestException } from '@nestjs/common';

export function createExclusiveRunner(onBusy: () => Error) {
  let busy = false;
  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (busy) {
      throw onBusy();
    }
    busy = true;
    try {
      return await work();
    } finally {
      busy = false;
    }
  };
}

export const confirmationHeader = 'x-workflow-confirmation';

export function rejectPreviewQuery(req: { originalUrl: string }) {
  const queryStart = req.originalUrl.indexOf('?');
  if (queryStart === -1) {
    return;
  }

  const query = new URLSearchParams(req.originalUrl.slice(queryStart));
  if ([...query.keys()].some((name) => /^preview(?:$|\[)/i.test(name.trim()))) {
    throw new BadRequestException('Use the dedicated preview route instead.');
  }
}

const EMAIL_PATTERN =
  /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export function isValidEmail(value: string): boolean {
  return (
    value.length <= 256 && value.trim() === value && EMAIL_PATTERN.test(value)
  );
}
