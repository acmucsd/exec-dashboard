import {
  assertDeletionBaseline,
  cleanupDisclosures,
} from '@modules/domain/member/helpers';
import type {
  MemberPreviewContext,
  MemberApplyContext,
} from '../types/MemberWorkflow';

export class DeleteWorkspaceMember {
  preview({ before }: MemberPreviewContext) {
    return { external: cleanupDisclosures(before!) };
  }

  async run({
    before,
    preview,
    groupIds,
    external,
    directory,
    record,
  }: MemberApplyContext) {
    const current = await directory.readMutationMember(
      before!.workspaceUserId,
      before!.acmEmail,
      groupIds,
      { recheckProfile: true },
    );
    assertDeletionBaseline(current, before!, preview.external);
    for (const outcome of external) {
      outcome.status = 'bypassed';
    }
    await directory.deleteAccount(current);
    record('account-deleted');
  }
}
