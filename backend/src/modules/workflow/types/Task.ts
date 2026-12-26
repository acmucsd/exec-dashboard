import { Logger } from '@nestjs/common';

export type TaskPlan<Payload, Details = never> = {
  description?: string;
  details?: Details;
  payload?: Payload;
  unavailable?: boolean;
  requiresConfirmation?: boolean;
};

export type TaskResult =
  | { success: true; feedback: string }
  | { success: false; feedback: string; error: Error };

export interface Task<
  PreviewArgs extends unknown[],
  PreviewResult,
  ApplyContext,
  ApplyResult = void,
> {
  preview?(...args: PreviewArgs): PreviewResult | Promise<PreviewResult>;
  run(context: ApplyContext): Promise<ApplyResult>;
}

const logger = new Logger('Task');

export function taskSuccess(label: string, feedback: string): TaskResult {
  logger.log(`[${label}] OK: ${feedback}`);
  return { success: true, feedback };
}

export function taskFailure(
  label: string,
  params: { error: Error; feedback: string },
): TaskResult {
  logger.error(`[${label}] FAIL: ${params.feedback}`, params.error);
  return { success: false, ...params };
}
