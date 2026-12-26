import {
  taskSuccess,
  type Task,
  type TaskPlan,
  type TaskResult,
} from '../../types/Task';

export default class UpdateBoardGoogleSheet implements Task<
  [],
  TaskPlan<never>,
  void,
  TaskResult
> {
  label = "Updates member's row in Board Google Sheet";

  preview(): Promise<TaskPlan<never>> {
    return Promise.resolve({
      description: 'No Board Google Sheet changes are implemented yet.',
      requiresConfirmation: false,
    });
  }

  run(): Promise<TaskResult> {
    return Promise.resolve(taskSuccess(this.label, 'TODO'));
  }
}
