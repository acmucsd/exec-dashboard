import { Octokit } from '@octokit/rest';
import { env } from '../../../env';

export const githubClient = new Octokit({ auth: env.GITHUB_TOKEN });
