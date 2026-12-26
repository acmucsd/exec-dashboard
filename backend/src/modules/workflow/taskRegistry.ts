import { AssignExternalMemberships } from './tasks/AssignExternalMemberships';
import { DeleteWorkspaceMember } from './tasks/DeleteWorkspaceMember';
import InviteToVaultwarden from './tasks/external-memberships/InviteToVaultwarden';
import { ProvisionWorkspaceAccount } from './tasks/ProvisionWorkspaceAccount';
import { ReconcileWorkspaceMember } from './tasks/ReconcileWorkspaceMember';
import GrantMembershipPortalPerms from './tasks/TODO/GrantMembershipPortalPerms';
import SendBoardAcceptanceEmail from './tasks/TODO/SendBoardAcceptanceEmail';
import SubscribeKartanaMeetingPings from './tasks/TODO/SubscribeKartanaMeetingPings';
import UpdateBoardGoogleSheet from './tasks/TODO/UpdateBoardGoogleSheet';
import type { MemberWorkflowTask } from './types/MemberWorkflow';
import type { Task } from './types/Task';

export enum TaskId {
  ProvisionWorkspaceAccount = 'provisionWorkspaceAccount',
  ReconcileWorkspaceMember = 'reconcileWorkspaceMember',
  AssignExternalMemberships = 'assignExternalMemberships',
  DeleteWorkspaceMember = 'deleteWorkspaceMember',
  InviteToVaultwarden = 'invite_to_vaultwarden',
  GrantMembershipPortalPerms = 'grantMembershipPortalPerms',
  SendBoardAcceptanceEmail = 'sendBoardAcceptanceEmail',
  SubscribeKartanaMeetingPings = 'subscribeKartanaMeetingPings',
  UpdateBoardGoogleSheet = 'updateBoardGoogleSheet',
}

const tasks = {
  [TaskId.ProvisionWorkspaceAccount]: new ProvisionWorkspaceAccount(),
  [TaskId.ReconcileWorkspaceMember]: new ReconcileWorkspaceMember(),
  [TaskId.AssignExternalMemberships]: new AssignExternalMemberships(),
  [TaskId.DeleteWorkspaceMember]: new DeleteWorkspaceMember(),
  [TaskId.InviteToVaultwarden]: new InviteToVaultwarden(),

  // TODO
  [TaskId.GrantMembershipPortalPerms]: new GrantMembershipPortalPerms(),
  [TaskId.SendBoardAcceptanceEmail]: new SendBoardAcceptanceEmail(),
  [TaskId.SubscribeKartanaMeetingPings]: new SubscribeKartanaMeetingPings(),
  [TaskId.UpdateBoardGoogleSheet]: new UpdateBoardGoogleSheet(),
} satisfies Record<TaskId, Task<never[], unknown, never, unknown>>;

type Tasks = typeof tasks;
export type MemberTaskId = {
  [Id in keyof Tasks]: Tasks[Id] extends MemberWorkflowTask ? Id : never;
}[keyof Tasks];

export const TaskRegistry = {
  getTask<Id extends TaskId>(taskId: Id): Tasks[Id] {
    if (!Object.hasOwn(tasks, taskId)) {
      throw new Error(`Unknown task id: ${taskId}`);
    }
    return tasks[taskId];
  },
  listTasks() {
    return Object.values(tasks);
  },
  hasTask(taskId: TaskId): boolean {
    return Object.hasOwn(tasks, taskId);
  },
};
