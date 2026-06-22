import { Injectable, Logger } from '@nestjs/common';
import { GithubService } from '../github/github.service';

export interface SearchCodebaseInput {
  owner: string;
  repo: string;
  query: string;
  ref: string;
  installationId: number;
  limit?: number;
}

export interface SearchCodebaseResult {
  path: string;
  preview: string;
}

@Injectable()
export class CodebaseSearchTool {
  private readonly logger = new Logger(CodebaseSearchTool.name);

  constructor(private readonly githubService: GithubService) {}

  validateInput(input: unknown): input is SearchCodebaseInput {
    if (!input || typeof input !== 'object') {
      return false;
    }

    const record = input as Record<string, unknown>;
    const limitValid =
      record.limit === undefined ||
      (typeof record.limit === 'number' && record.limit > 0 && record.limit <= 20);

    return (
      typeof record.owner === 'string' &&
      record.owner.length > 0 &&
      typeof record.repo === 'string' &&
      record.repo.length > 0 &&
      typeof record.query === 'string' &&
      record.query.length > 0 &&
      typeof record.ref === 'string' &&
      record.ref.length > 0 &&
      typeof record.installationId === 'number' &&
      Number.isFinite(record.installationId) &&
      limitValid
    );
  }

  async execute(input: SearchCodebaseInput): Promise<SearchCodebaseResult[]> {
    if (!this.validateInput(input)) {
      throw new Error('Invalid search_codebase input');
    }

    try {
      const limit = input.limit ?? 5;
      const paths = await this.githubService.searchRepositoryFiles(
        input.owner,
        input.repo,
        input.query,
        input.ref,
        input.installationId,
      );

      const selectedPaths = paths.slice(0, limit);
      const results: SearchCodebaseResult[] = [];

      for (const filePath of selectedPaths) {
        try {
          const content = await this.githubService.getFileContent(
            input.owner,
            input.repo,
            filePath,
            input.ref,
            input.installationId,
          );

          const preview = content
            .split('\n')
            .slice(0, 30)
            .map((line, index) => `${index + 1}: ${line}`)
            .join('\n');

          results.push({ path: filePath, preview });
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : String(error);
          this.logger.warn(`Skipping ${filePath}: ${message}`);
        }
      }

      return results;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`search_codebase failed: ${message}`);
      throw error;
    }
  }
}
