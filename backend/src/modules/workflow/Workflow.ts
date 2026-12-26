import { TaskId, TaskRegistry, type MemberTaskId } from './taskRegistry';
import type {
  MemberPreviewContext,
  MemberApplyContext,
  MemberWorkflowPreview,
  MemberWorkflowTask,
} from './types/MemberWorkflow';

const memberWorkflowDefinitions = {
  create: [
    [TaskId.ProvisionWorkspaceAccount],
    [TaskId.ReconcileWorkspaceMember],
    [TaskId.AssignExternalMemberships],
  ],
  update: [
    [TaskId.ReconcileWorkspaceMember],
    [TaskId.AssignExternalMemberships],
  ],
  resync: [[TaskId.AssignExternalMemberships]],
  remove: [[TaskId.DeleteWorkspaceMember]],
} as const satisfies Record<string, readonly (readonly MemberTaskId[])[]>;

type WorkflowDefinition = keyof typeof memberWorkflowDefinitions;
export type ConfirmedRowWorkflow = MemberWorkflowPreview & {
  definition: WorkflowDefinition;
};

async function previewWorkflowDefinition(
  definition: WorkflowDefinition,
  context: MemberPreviewContext,
): Promise<ConfirmedRowWorkflow> {
  let preview: ConfirmedRowWorkflow = {
    definition,
    projected: context.before,
    assignments: [],
    external: [],
  };
  const stages: readonly (readonly MemberTaskId[])[] =
    memberWorkflowDefinitions[definition];
  for (const stage of stages) {
    const fragments: Partial<MemberWorkflowPreview>[] = await Promise.all(
      stage.map((taskId) => {
        const task: MemberWorkflowTask = TaskRegistry.getTask(taskId);
        return Promise.resolve(task.preview?.(context, preview) ?? {});
      }),
    );
    for (const { assignments = [], external = [], ...fragment } of fragments) {
      preview = {
        ...preview,
        ...fragment,
        assignments: [...preview.assignments, ...assignments],
        external: [...preview.external, ...external],
      };
    }
  }
  return preview;
}

async function runWorkflowDefinition(
  preview: ConfirmedRowWorkflow,
  context: Omit<MemberApplyContext, 'preview'>,
) {
  const state = { ...context, preview };
  for (const stage of memberWorkflowDefinitions[preview.definition]) {
    for (const taskId of stage) {
      await TaskRegistry.getTask(taskId).run(state);
    }
  }
}

export const Workflow = {
  getDefinition(definition: WorkflowDefinition) {
    return memberWorkflowDefinitions[definition];
  },
  preview: previewWorkflowDefinition,
  run: runWorkflowDefinition,
};
