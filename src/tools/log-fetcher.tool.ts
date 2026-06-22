import AdmZip from 'adm-zip';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JobLogData } from '../common/types';
import { AppConfig } from '../config/configuration';
import { GithubService } from '../github/github.service';

export interface FetchLogsInput {
  owner: string;
  repo: string;
  runId: number;
  installationId: number;
}

@Injectable()
export class LogFetcherTool {
  private readonly logger = new Logger(LogFetcherTool.name);
  private readonly maxLines: number;

  constructor(
    private readonly githubService: GithubService,
    private readonly configService: ConfigService<AppConfig, true>,
  ) {
    this.maxLines = this.configService.get('maxLogLinesPerJob', { infer: true });
  }

  validateInput(input: unknown): input is FetchLogsInput {
    if (!input || typeof input !== 'object') {
      return false;
    }

    const record = input as Record<string, unknown>;
    return (
      typeof record.owner === 'string' &&
      record.owner.length > 0 &&
      typeof record.repo === 'string' &&
      record.repo.length > 0 &&
      typeof record.runId === 'number' &&
      Number.isFinite(record.runId) &&
      typeof record.installationId === 'number' &&
      Number.isFinite(record.installationId)
    );
  }

  async execute(input: FetchLogsInput): Promise<JobLogData[]> {
    if (!this.validateInput(input)) {
      throw new Error('Invalid fetch_logs input');
    }

    try {
      const zipBuffer = await this.githubService.downloadWorkflowRunLogs(
        input.owner,
        input.repo,
        input.runId,
        input.installationId,
      );

      return this.parseLogArchive(zipBuffer);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`fetch_logs failed: ${message}`);
      throw error;
    }
  }

  private parseLogArchive(zipBuffer: Buffer): JobLogData[] {
    const zip = new AdmZip(zipBuffer);
    const entries = zip.getEntries();
    const jobLogs = new Map<string, string[]>();

    for (const entry of entries) {
      if (entry.isDirectory) {
        continue;
      }

      const parts = entry.entryName.split('/');
      if (parts.length < 2) {
        continue;
      }

      const jobName = parts[0];
      const content = entry.getData().toString('utf-8');
      const lines = content.split('\n');

      const existing = jobLogs.get(jobName) ?? [];
      jobLogs.set(jobName, existing.concat(lines));
    }

    const results: JobLogData[] = [];

    for (const [jobName, lines] of jobLogs.entries()) {
      const trimmedLines = lines.filter((line) => line.trim().length > 0);
      const tailLines = trimmedLines.slice(-this.maxLines);
      const steps = this.extractSteps(trimmedLines);
      const errorLines = this.extractErrorLines(tailLines);
      const exitCode = this.extractExitCode(trimmedLines);

      results.push({
        jobName,
        steps,
        errorLines,
        exitCode,
      });
    }

    return results;
  }

  private extractSteps(lines: string[]): string[] {
    const steps: string[] = [];
    const stepPattern = /^##\[group\](.+)$/;

    for (const line of lines) {
      const match = line.match(stepPattern);
      if (match?.[1]) {
        steps.push(match[1].trim());
      }
    }

    return steps;
  }

  private extractErrorLines(lines: string[]): string[] {
    const errorPatterns = [
      /error/i,
      /failed/i,
      /failure/i,
      /ERR!/,
      /exit code/i,
      /##\[error\]/,
    ];

    return lines.filter((line) =>
      errorPatterns.some((pattern) => pattern.test(line)),
    );
  }

  private extractExitCode(lines: string[]): number | null {
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      const match = lines[i].match(/exit code[:\s]+(\d+)/i);
      if (match?.[1]) {
        return parseInt(match[1], 10);
      }

      const processMatch = lines[i].match(/##\[error\]Process completed with exit code (\d+)/);
      if (processMatch?.[1]) {
        return parseInt(processMatch[1], 10);
      }
    }

    return null;
  }
}
