import {
  taskSuccess,
  type Task,
  type TaskPlan,
  type TaskResult,
} from '../../types/Task';

export default class SubscribeKartanaMeetingPings implements Task<
  [],
  TaskPlan<never>,
  void,
  TaskResult
> {
  label = 'Subscribe user to Kartana meeting pings';

  preview(): Promise<TaskPlan<never>> {
    return Promise.resolve({
      description: 'No meeting-ping subscription changes are implemented yet.',
      requiresConfirmation: false,
    });
  }

  run(): Promise<TaskResult> {
    return Promise.resolve(taskSuccess(this.label, 'TODO'));
  }
}
