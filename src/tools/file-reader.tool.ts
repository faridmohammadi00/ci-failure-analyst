import { Injectable, Logger } from '@nestjs/common';
import { GithubService } from '../github/github.service';

export interface GetFileContentInput {
  owner: string;
  repo: string;
  path: string;
  ref: string;
  installationId: number;
}

export interface GetFileContentResult {
  path: string;
  content: string;
  numberedContent: string;
}

@Injectable()
export class FileReaderTool {
  private readonly logger = new Logger(FileReaderTool.name);

  constructor(private readonly githubService: GithubService) {}

  validateInput(input: unknown): input is GetFileContentInput {
    if (!input || typeof input !== 'object') {
      return false;
    }

    const record = input as Record<string, unknown>;
    return (
      typeof record.owner === 'string' &&
      record.owner.length > 0 &&
      typeof record.repo === 'string' &&
      record.repo.length > 0 &&
      typeof record.path === 'string' &&
      record.path.length > 0 &&
      typeof record.ref === 'string' &&
      record.ref.length > 0 &&
      typeof record.installationId === 'number' &&
      Number.isFinite(record.installationId)
    );
  }

  async execute(input: GetFileContentInput): Promise<GetFileContentResult> {
    if (!this.validateInput(input)) {
      throw new Error('Invalid get_file_content input');
    }

    try {
      const content = await this.githubService.getFileContent(
        input.owner,
        input.repo,
        input.path,
        input.ref,
        input.installationId,
      );

      const numberedContent = content
        .split('\n')
        .map((line, index) => `${index + 1}: ${line}`)
        .join('\n');

      return {
        path: input.path,
        content,
        numberedContent,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`get_file_content failed: ${message}`);
      throw error;
    }
  }
}
