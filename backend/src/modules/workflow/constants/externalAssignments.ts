export const externalAssignments = {
  github: {
    label: 'GitHub organization and teams',
    username: 'githubUsername',
    cleanup:
      'The dashboard cannot verify the linked GitHub account or distinguish managed grants from unrelated access.',
  },
  kartana: {
    label: 'Discord roles (Kartana)',
    username: 'discordUsername',
    cleanup:
      'Kartana cannot verify the linked Discord account ID or target an account with no managed roles.',
  },
  vaultwarden: {
    label: 'Vaultwarden access',
    cleanup:
      'The configured Vaultwarden integration is invite-only and cannot verify or revoke access.',
  },
} as const;
