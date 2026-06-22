import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { MessageParam } from '@anthropic-ai/sdk/resources/messages';
import { AuditService } from '../audit/audit.service';
import {
  AgentAnalysis,
  FailureCategory,
  ToolCallRecord,
  WorkflowRunContext,
} from '../common/types';
import { AppConfig } from '../config/configuration';
import { GithubService } from '../github/github.service';
import { LlmService } from '../llm/llm.service';
import { ToolsExecutorService } from '../tools/tools-executor.service';
import {
  AGENT_SYSTEM_PROMPT,
  AGENT_TOOLS,
  buildUserPrompt,
} from './agent.prompts';

export interface AgentRunResult {
  analysis: AgentAnalysis | null;
  prCreated: boolean;
  prUrl: string | null;
  iterations: number;
  toolCalls: ToolCallRecord[];
}

@Injectable()
export class AgentService {
  private readonly logger = new Logger(AgentService.name);
  private readonly maxIterations: number;
  private readonly autoCreatePr: boolean;

  constructor(
    private readonly llmService: LlmService,
    private readonly toolsExecutor: ToolsExecutorService,
    private readonly githubService: GithubService,
    private readonly auditService: AuditService,
    private readonly configService: ConfigService<AppConfig, true>,
  ) {
    this.maxIterations = this.configService.get('maxAgentIterations', {
      infer: true,
    });
    this.autoCreatePr = this.configService.get('autoCreatePr', { infer: true });
  }

  async analyzeFailure(context: WorkflowRunContext): Promise<AgentRunResult> {
    const toolCalls: ToolCallRecord[] = [];
    let analysis: AgentAnalysis | null = null;
    let iterations = 0;

    const messages: MessageParam[] = [
      {
        role: 'user',
        content: buildUserPrompt(context),
      },
    ];

    try {
      while (iterations < this.maxIterations && !analysis) {
        iterations += 1;

        const response = await this.llmService.complete({
          system: AGENT_SYSTEM_PROMPT,
          messages,
          tools: AGENT_TOOLS,
        });

        if (response.toolUses.length === 0) {
          analysis = this.parseAnalysisFromText(response.textBlocks.join('\n'));
          break;
        }

        const toolResults = new Map<string, string>();
        const assistantContent = response.message.content;

        messages.push({
          role: 'assistant',
          content: assistantContent,
        });

        for (const toolUse of response.toolUses) {
          const { result, record } = await this.toolsExecutor.executeTool(
            toolUse,
            context,
          );
          toolCalls.push(record);
          toolResults.set(toolUse.id, result);

          if (toolUse.name === 'submit_analysis') {
            analysis = this.parseAnalysisFromToolInput(
              toolUse.input as Record<string, unknown>,
            );
          }
        }

        messages.push({
          role: 'user',
          content: this.llmService.buildToolResults(
            response.toolUses,
            toolResults,
          ),
        });

        if (analysis) {
          break;
        }
      }

      if (!analysis) {
        analysis = {
          rootCause: 'Unable to determine root cause within iteration limit',
          confidence: 'low',
          category: 'infrastructure',
          fixSuggestion: 'Manual investigation required',
          codeChanges: [],
          explanation:
            'The agent exhausted its iteration budget without a conclusive analysis.',
        };
      }

      let prCreated = false;
      let prUrl: string | null = null;

      if (
        this.autoCreatePr &&
        analysis.confidence === 'high' &&
        analysis.codeChanges.length > 0
      ) {
        const prResult = await this.createFixPullRequest(context, analysis);
        prCreated = true;
        prUrl = prResult.prUrl;
      }

      await this.auditService.log({
        runId: context.runId,
        repoFullName: context.repoFullName,
        workflowName: context.workflowName,
        iteration: iterations,
        toolCalls,
        finalAnalysis: analysis,
        prCreated,
        prUrl,
        timestamp: new Date().toISOString(),
      });

      return {
        analysis,
        prCreated,
        prUrl,
        iterations,
        toolCalls,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Agent analysis failed for run ${context.runId}: ${message}`);

      await this.auditService.log({
        runId: context.runId,
        repoFullName: context.repoFullName,
        workflowName: context.workflowName,
        iteration: iterations,
        toolCalls,
        finalAnalysis: null,
        prCreated: false,
        prUrl: null,
        timestamp: new Date().toISOString(),
      });

      return {
        analysis: null,
        prCreated: false,
        prUrl: null,
        iterations,
        toolCalls,
      };
    }
  }

  private async createFixPullRequest(
    context: WorkflowRunContext,
    analysis: AgentAnalysis,
  ) {
    const shortSummary =
      analysis.rootCause.length > 72
        ? `${analysis.rootCause.slice(0, 69)}...`
        : analysis.rootCause;

    const diffPreview = analysis.codeChanges
      .map(
        (change) =>
          `### ${change.file}\n\`\`\`diff\n- ${change.before.split('\n').join('\n- ')}\n+ ${change.after.split('\n').join('\n+ ')}\n\`\`\``,
      )
      .join('\n\n');

    const body = `${analysis.explanation}\n\n## Fix suggestion\n${analysis.fixSuggestion}\n\n## Diff preview\n${diffPreview}\n\n---\n*Generated by ci-failure-analyst for workflow run ${context.runId}*`;

    const reviewer =
      context.commitAuthor ||
      (await this.githubService.getCommitAuthorLogin(
        context.owner,
        context.repo,
        context.headSha,
        context.installationId,
      ));

    return this.githubService.createPullRequest({
      owner: context.owner,
      repo: context.repo,
      installationId: context.installationId,
      runId: context.runId,
      baseBranch: context.headBranch,
      title: `fix(ci): ${shortSummary}`,
      body,
      codeChanges: analysis.codeChanges,
      reviewerLogin: reviewer,
    });
  }

  private parseAnalysisFromToolInput(
    input: Record<string, unknown>,
  ): AgentAnalysis {
    const codeChangesRaw = Array.isArray(input.codeChanges)
      ? input.codeChanges
      : [];

    const codeChanges = codeChangesRaw
      .filter(
        (item): item is Record<string, unknown> =>
          !!item && typeof item === 'object',
      )
      .map((item) => ({
        file: String(item.file ?? ''),
        before: String(item.before ?? ''),
        after: String(item.after ?? ''),
      }))
      .filter((change) => change.file.length > 0);

    return {
      rootCause: String(input.rootCause ?? 'Unknown'),
      confidence: this.parseConfidence(input.confidence),
      category: this.parseCategory(input.category),
      fixSuggestion: String(input.fixSuggestion ?? ''),
      codeChanges,
      explanation: String(input.explanation ?? ''),
    };
  }

  private parseAnalysisFromText(text: string): AgentAnalysis | null {
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return null;
    }

    try {
      const parsed = JSON.parse(jsonMatch[0]) as Record<string, unknown>;
      return this.parseAnalysisFromToolInput(parsed);
    } catch {
      return null;
    }
  }

  private parseConfidence(value: unknown): AgentAnalysis['confidence'] {
    if (value === 'high' || value === 'medium' || value === 'low') {
      return value;
    }
    return 'low';
  }

  private parseCategory(value: unknown): FailureCategory {
    const categories: FailureCategory[] = [
      'dependency',
      'test',
      'build',
      'config',
      'infrastructure',
    ];

    if (typeof value === 'string' && categories.includes(value as FailureCategory)) {
      return value as FailureCategory;
    }

    return 'build';
  }
}
