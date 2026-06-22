import { Injectable, Logger } from '@nestjs/common';
import type { ToolUseBlock } from '@anthropic-ai/sdk/resources/messages';
import { ToolCallRecord, WorkflowRunContext } from '../common/types';
import { CodebaseSearchTool } from './codebase-search.tool';
import { FileReaderTool } from './file-reader.tool';
import { LogFetcherTool } from './log-fetcher.tool';
import { NpmErrorSearchTool } from './npm-error-search.tool';

@Injectable()
export class ToolsExecutorService {
  private readonly logger = new Logger(ToolsExecutorService.name);

  constructor(
    private readonly logFetcherTool: LogFetcherTool,
    private readonly codebaseSearchTool: CodebaseSearchTool,
    private readonly fileReaderTool: FileReaderTool,
    private readonly npmErrorSearchTool: NpmErrorSearchTool,
  ) {}

  async executeTool(
    toolUse: ToolUseBlock,
    context: WorkflowRunContext,
  ): Promise<{ result: string; record: ToolCallRecord }> {
    const start = Date.now();
    const input = toolUse.input as Record<string, unknown>;

    try {
      let output: unknown;

      switch (toolUse.name) {
        case 'fetch_logs':
          output = await this.logFetcherTool.execute({
            owner: context.owner,
            repo: context.repo,
            runId: context.runId,
            installationId: context.installationId,
          });
          break;

        case 'search_codebase':
          output = await this.codebaseSearchTool.execute({
            owner: context.owner,
            repo: context.repo,
            query: String(input.query ?? ''),
            ref: context.headSha,
            installationId: context.installationId,
            limit:
              typeof input.limit === 'number' ? input.limit : undefined,
          });
          break;

        case 'get_file_content':
          output = await this.fileReaderTool.execute({
            owner: context.owner,
            repo: context.repo,
            path: String(input.path ?? ''),
            ref: context.headSha,
            installationId: context.installationId,
          });
          break;

        case 'search_npm_errors':
          output = this.npmErrorSearchTool.execute({
            errorMessage: String(input.errorMessage ?? ''),
          });
          break;

        case 'submit_analysis':
          output = input;
          break;

        default:
          throw new Error(`Unknown tool: ${toolUse.name}`);
      }

      const durationMs = Date.now() - start;
      const record: ToolCallRecord = {
        name: toolUse.name,
        input,
        output,
        durationMs,
      };

      return {
        result: JSON.stringify(output),
        record,
      };
    } catch (error: unknown) {
      const durationMs = Date.now() - start;
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Tool ${toolUse.name} failed: ${message}`);

      const record: ToolCallRecord = {
        name: toolUse.name,
        input,
        output: { error: message },
        durationMs,
      };

      return {
        result: JSON.stringify({ error: message }),
        record,
      };
    }
  }
}
