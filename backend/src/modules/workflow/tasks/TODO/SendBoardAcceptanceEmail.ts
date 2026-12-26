import {
  taskSuccess,
  type Task,
  type TaskPlan,
  type TaskResult,
} from '../../types/Task';

export default class SendBoardAcceptanceEmail implements Task<
  [],
  TaskPlan<never>,
  void,
  TaskResult
> {
  label = 'Send Board acceptance email';

  preview(): Promise<TaskPlan<never>> {
    return Promise.resolve({
      description:
        'No Board acceptance email will be sent; this task is not implemented yet.',
      requiresConfirmation: false,
    });
  }

  run(): Promise<TaskResult> {
    return Promise.resolve(taskSuccess(this.label, 'TODO'));
  }
}
