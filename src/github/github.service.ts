import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createAppAuth } from '@octokit/auth-app';
import { Octokit } from '@octokit/rest';
import { AppConfig } from '../config/configuration';
import { CodeChange } from '../common/types';

export interface CreatePullRequestParams {
  owner: string;
  repo: string;
  installationId: number;
  runId: number;
  baseBranch: string;
  title: string;
  body: string;
  codeChanges: CodeChange[];
  reviewerLogin: string;
}

export interface CreatePullRequestResult {
  prUrl: string;
  prNumber: number;
  branchName: string;
}

@Injectable()
export class GithubService implements OnModuleInit {
  private readonly logger = new Logger(GithubService.name);
  private appOctokit!: Octokit;

  constructor(private readonly configService: ConfigService<AppConfig, true>) {}

  onModuleInit(): void {
    const appId = this.configService.get('githubAppId', { infer: true });
    const privateKey = this.configService.get('githubAppPrivateKey', {
      infer: true,
    });

    this.appOctokit = new Octokit({
      authStrategy: createAppAuth,
      auth: {
        appId,
        privateKey,
      },
    });
  }

  async getInstallationOctokit(installationId: number): Promise<Octokit> {
    const auth = createAppAuth({
      appId: this.configService.get('githubAppId', { infer: true }),
      privateKey: this.configService.get('githubAppPrivateKey', {
        infer: true,
      }),
    });

    const installationAuth = await auth({
      type: 'installation',
      installationId,
    });

    return new Octokit({ auth: installationAuth.token });
  }

  async downloadWorkflowRunLogs(
    owner: string,
    repo: string,
    runId: number,
    installationId: number,
  ): Promise<Buffer> {
    const octokit = await this.getInstallationOctokit(installationId);

    const response = await octokit.request(
      'GET /repos/{owner}/{repo}/actions/runs/{run_id}/logs',
      {
        owner,
        repo,
        run_id: runId,
        request: {
          followRedirects: false,
        },
      },
    );

    const redirectUrl = this.extractRedirectUrl(response.headers);
    if (!redirectUrl) {
      throw new Error(`No log archive URL for workflow run ${runId}`);
    }

    const logResponse = await fetch(redirectUrl);
    if (!logResponse.ok) {
      throw new Error(
        `Failed to download logs: ${logResponse.status} ${logResponse.statusText}`,
      );
    }

    const arrayBuffer = await logResponse.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  async getFileContent(
    owner: string,
    repo: string,
    path: string,
    ref: string,
    installationId: number,
  ): Promise<string> {
    const octokit = await this.getInstallationOctokit(installationId);

    const response = await octokit.repos.getContent({
      owner,
      repo,
      path,
      ref,
    });

    if (Array.isArray(response.data) || response.data.type !== 'file') {
      throw new Error(`Path ${path} is not a file`);
    }

    if ('content' in response.data && response.data.content) {
      return Buffer.from(response.data.content, 'base64').toString('utf-8');
    }

    throw new Error(`Unable to read content for ${path}`);
  }

  async searchRepositoryFiles(
    owner: string,
    repo: string,
    query: string,
    ref: string,
    installationId: number,
  ): Promise<string[]> {
    const octokit = await this.getInstallationOctokit(installationId);
    const commit = await octokit.repos.getCommit({ owner, repo, ref });
    const treeSha = commit.data.commit.tree.sha;

    const tree = await octokit.git.getTree({
      owner,
      repo,
      tree_sha: treeSha,
      recursive: '1',
    });

    const normalizedQuery = query.toLowerCase();
    return tree.data.tree
      .filter((item) => item.type === 'blob' && item.path)
      .map((item) => item.path as string)
      .filter((path) => path.toLowerCase().includes(normalizedQuery));
  }

  async getCommitAuthorLogin(
    owner: string,
    repo: string,
    sha: string,
    installationId: number,
  ): Promise<string> {
    const octokit = await this.getInstallationOctokit(installationId);
    const commit = await octokit.repos.getCommit({ owner, repo, ref: sha });
    const author = commit.data.commit.author?.name;
    const login = commit.data.author?.login;

    if (login) {
      return login;
    }

    return author ?? 'unknown';
  }

  async createPullRequest(
    params: CreatePullRequestParams,
  ): Promise<CreatePullRequestResult> {
    const octokit = await this.getInstallationOctokit(params.installationId);
    const branchName = `fix/ci-failure-${params.runId}`;

    const baseRef = await octokit.git.getRef({
      owner: params.owner,
      repo: params.repo,
      ref: `heads/${params.baseBranch}`,
    });

    const baseSha = baseRef.data.object.sha;

    await octokit.git.createRef({
      owner: params.owner,
      repo: params.repo,
      ref: `refs/heads/${branchName}`,
      sha: baseSha,
    });

    for (const change of params.codeChanges) {
      let currentContent = '';
      try {
        currentContent = await this.getFileContent(
          params.owner,
          params.repo,
          change.file,
          baseSha,
          params.installationId,
        );
      } catch {
        currentContent = '';
      }

      if (change.before && currentContent && !currentContent.includes(change.before)) {
        this.logger.warn(
          `Expected content not found in ${change.file}, applying full replacement`,
        );
      }

      const newContent =
        change.before && currentContent.includes(change.before)
          ? currentContent.replace(change.before, change.after)
          : change.after;

      await octokit.repos.createOrUpdateFileContents({
        owner: params.owner,
        repo: params.repo,
        path: change.file,
        message: `fix(ci): update ${change.file} for run ${params.runId}`,
        content: Buffer.from(newContent).toString('base64'),
        branch: branchName,
      });
    }

    const pr = await octokit.pulls.create({
      owner: params.owner,
      repo: params.repo,
      title: params.title,
      body: params.body,
      head: branchName,
      base: params.baseBranch,
    });

    await this.ensureLabels(octokit, params.owner, params.repo, [
      'ai-generated',
      'ci-fix',
    ]);

    await octokit.issues.addLabels({
      owner: params.owner,
      repo: params.repo,
      issue_number: pr.data.number,
      labels: ['ai-generated', 'ci-fix'],
    });

    if (params.reviewerLogin && params.reviewerLogin !== 'unknown') {
      try {
        await octokit.pulls.requestReviewers({
          owner: params.owner,
          repo: params.repo,
          pull_number: pr.data.number,
          reviewers: [params.reviewerLogin],
        });
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn(`Could not request reviewer: ${message}`);
      }
    }

    return {
      prUrl: pr.data.html_url,
      prNumber: pr.data.number,
      branchName,
    };
  }

  private extractRedirectUrl(
    headers: Record<string, unknown>,
  ): string | null {
    const location = headers.location ?? headers.Location;
    if (typeof location === 'string') {
      return location;
    }
    return null;
  }

  private async ensureLabels(
    octokit: Octokit,
    owner: string,
    repo: string,
    labels: string[],
  ): Promise<void> {
    const existing = await octokit.issues.listLabelsForRepo({ owner, repo });
    const existingNames = new Set(existing.data.map((label) => label.name));

    for (const label of labels) {
      if (!existingNames.has(label)) {
        try {
          await octokit.issues.createLabel({
            owner,
            repo,
            name: label,
            color: label === 'ai-generated' ? '6f42c1' : '1d76db',
          });
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : String(error);
          this.logger.warn(`Could not create label ${label}: ${message}`);
        }
      }
    }
  }
}
