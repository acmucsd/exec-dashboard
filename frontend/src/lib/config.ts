const config = {
  api: {
    baseUrl: '/api',
    endpoints: {
      member: {
        member: '/members',
      },
    },
  },
  header: {
    workflowConfirmation: 'X-Workflow-Confirmation',
  },
};

export default config;
