export type ExternalAssignment<Service extends string, Payload> = {
  service: Service;
  payload: Payload;
};

export type ExternalAssignmentDetails = {
  add: string[];
  remove: string[];
};

export type ExternalPreview<Service extends string, Details> = {
  service: Service;
  label: string;
  account: string | null;
  status: 'planned' | 'no-work' | 'unavailable' | 'manual-review';
  description?: string;
  details?: Details;
};

export type ExternalOutcome<Service extends string, Details> = Omit<
  ExternalPreview<Service, Details>,
  'status'
> & {
  status:
    | Exclude<ExternalPreview<Service, Details>['status'], 'planned'>
    | 'completed'
    | 'failed-or-unknown'
    | 'not-attempted'
    | 'bypassed';
  partialChanges?: string[];
};

export function externalOutcomes<Service extends string, Details>(
  steps: ExternalPreview<Service, Details>[],
): ExternalOutcome<Service, Details>[] {
  return steps.map((step) => ({
    ...step,
    status: step.status === 'planned' ? 'not-attempted' : step.status,
  }));
}
