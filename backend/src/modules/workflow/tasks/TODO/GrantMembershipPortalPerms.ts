import {
  taskSuccess,
  type Task,
  type TaskPlan,
  type TaskResult,
} from '../../types/Task';

export default class GrantMembershipPortalPerms implements Task<
  [],
  TaskPlan<never>,
  void,
  TaskResult
> {
  label = "Grant permissions to user's acmucsd account in Membership Portal";

  preview(): Promise<TaskPlan<never>> {
    return Promise.resolve({
      description: 'No Membership Portal changes are implemented yet.',
      requiresConfirmation: false,
    });
  }

  run(): Promise<TaskResult> {
    return Promise.resolve(taskSuccess(this.label, 'TODO'));
  }
}
