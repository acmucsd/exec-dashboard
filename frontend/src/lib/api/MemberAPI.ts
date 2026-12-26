import type {
  MemberRoster,
  MemberSnapshot,
  SnapshotApplyResult,
  SnapshotRecord,
  SnapshotPreview,
} from '../../types';
import config from '@/lib/config';
import { get, httpDelete, patch, post } from '../clients/requests';

const membersUrl = `${config.api.baseUrl}${config.api.endpoints.member.member}`;
const headers = (token: string) => ({
  [config.header.workflowConfirmation]: token,
});
const memberUrl = (id: string) => `${membersUrl}/${encodeURIComponent(id)}`;

/** Fetch the current member roster. */
export const listMembers = () =>
  get(membersUrl, 'Unable to load members') as Promise<MemberRoster>;

/** Export the current member snapshot. */
export const exportMemberSnapshot = async () => {
  let warningCount = 0;
  const snapshot = (await get(
    `${membersUrl}/snapshot`,
    'Unable to export member snapshot',
    (response) => {
      warningCount = Number(
        response.headers.get('X-Directory-Warning-Count') ?? 0,
      );
    },
  )) as MemberSnapshot;
  return { snapshot, warningCount };
};

/**
 * Preview changes from importing a member snapshot without applying them.
 * @param snapshot Snapshot to import
 * @returns Preview with a confirmation token if the import can be applied
 */
export const previewMemberSnapshot = (snapshot: MemberSnapshot) =>
  post(
    `${membersUrl}/snapshot/preview`,
    'Unable to preview snapshot',
    snapshot,
  ) as Promise<SnapshotPreview>;

/**
 * Preview the changes that would create a member.
 * @param record Proposed member details
 * @returns Preview with a confirmation token if the change can be applied
 */
export const previewCreateMember = (record: SnapshotRecord) =>
  post(
    `${membersUrl}/preview`,
    'Unable to preview member',
    record,
  ) as Promise<SnapshotPreview>;

/**
 * Preview changes to an existing member.
 * @param id Member ID
 * @param record Proposed member details
 * @returns Preview with a confirmation token if the change can be applied
 */
export const previewUpdateMember = (id: string, record: SnapshotRecord) =>
  post(
    `${memberUrl(id)}/preview`,
    'Unable to preview member',
    record,
  ) as Promise<SnapshotPreview>;

/**
 * Preview resynchronizing a member's external assignments.
 * @param id Member ID
 * @returns Preview with a confirmation token if the resync can be applied
 */
export const previewResyncMember = (id: string) =>
  post(
    `${memberUrl(id)}/resync/preview`,
    'Unable to preview assignment resync',
  ) as Promise<SnapshotPreview>;

/**
 * Apply a confirmed assignment resync.
 * @param id Member ID
 * @param token Confirmation token from the resync preview
 * @returns Apply result
 */
export const applyResyncMember = (id: string, token: string) =>
  post(
    `${memberUrl(id)}/resync`,
    'Unable to resync assignments',
    undefined,
    headers(token),
  ) as Promise<SnapshotApplyResult>;

/**
 * Preview the effects of removing a member.
 * @param id Member ID
 * @returns Preview with a confirmation token if the removal can be applied
 */
export const previewRemoveMember = (id: string) =>
  post(
    `${memberUrl(id)}/delete/preview`,
    'Unable to preview removal',
  ) as Promise<SnapshotPreview>;

/**
 * Apply a confirmed snapshot import.
 * @param snapshot Snapshot used in the preview
 * @param token Confirmation token from the snapshot preview
 * @returns Apply result
 */
export const applyMemberSnapshot = (snapshot: MemberSnapshot, token: string) =>
  post(
    `${membersUrl}/snapshot`,
    'Unable to apply snapshot',
    snapshot,
    headers(token),
  ) as Promise<SnapshotApplyResult>;

/**
 * Create a member using a confirmed preview.
 * @param record Member details used in the preview
 * @param token Confirmation token from the create preview
 * @returns Apply result
 */
export const createMember = (record: SnapshotRecord, token: string) =>
  post(
    membersUrl,
    'Unable to add member',
    record,
    headers(token),
  ) as Promise<SnapshotApplyResult>;

/**
 * Update a member using a confirmed preview.
 * @param id Member ID
 * @param record Member details used in the preview
 * @param token Confirmation token from the update preview
 * @returns Apply result
 */
export const updateMember = (
  id: string,
  record: SnapshotRecord,
  token: string,
) =>
  patch(
    memberUrl(id),
    'Unable to update member',
    record,
    headers(token),
  ) as Promise<SnapshotApplyResult>;

/**
 * Remove a member using a confirmed preview.
 * @param id Member ID
 * @param token Confirmation token from the removal preview
 * @returns Apply result
 */
export const removeMember = (id: string, token: string) =>
  httpDelete(
    memberUrl(id),
    'Unable to remove member',
    headers(token),
  ) as Promise<SnapshotApplyResult>;
