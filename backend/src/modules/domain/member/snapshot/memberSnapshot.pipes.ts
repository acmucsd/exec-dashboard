import { BadRequestException, type PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import {
  memberSnapshotRecordSchema,
  snapshotLocation,
  validateMemberSnapshot,
  type MemberSnapshot,
  type MemberSnapshotRecord,
} from './memberSnapshot';

export const memberSnapshotRecordBodyPipe: PipeTransform<
  unknown,
  MemberSnapshotRecord
> = {
  transform(body) {
    const result = memberSnapshotRecordSchema.safeParse(body);
    if (!result.success) {
      throw new BadRequestException(
        `Member record is invalid:\n${z.prettifyError(result.error)}`,
      );
    }
    return result.data;
  },
};

export const memberSnapshotBodyPipe: PipeTransform<unknown, MemberSnapshot> = {
  transform(body) {
    const result = validateMemberSnapshot(body);
    if (result.valid && result.snapshot) {
      return result.snapshot;
    }

    const first = result.issues[0];
    const location = snapshotLocation(first?.path ?? '$', first?.accountEmail);
    const summary = `Snapshot is invalid (${result.issues.length} problem${result.issues.length === 1 ? '' : 's'}): ${location}: ${first?.message ?? 'unknown'}`;

    throw new BadRequestException({ message: summary, issues: result.issues });
  },
};
