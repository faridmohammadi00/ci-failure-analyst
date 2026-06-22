jest.mock('../github/github.service', () => ({
  GithubService: jest.fn(),
}));

import { ConfigService } from '@nestjs/config';
import { AuditService } from '../audit/audit.service';
import { AgentService } from './agent.service';
import { WorkflowRunContext } from '../common/types';
import { AppConfig } from '../config/configuration';
import { GithubService } from '../github/github.service';
import { LlmService } from '../llm/llm.service';
import { ToolsExecutorService } from '../tools/tools-executor.service';

const mockUsage = {
  input_tokens: 1,
  output_tokens: 1,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
};

describe('AgentService', () => {
  let agentService: AgentService;
  let llmService: jest.Mocked<Pick<LlmService, 'complete' | 'buildToolResults'>>;
  let toolsExecutor: jest.Mocked<Pick<ToolsExecutorService, 'executeTool'>>;
  let githubService: jest.Mocked<Pick<GithubService, 'createPullRequest' | 'getCommitAuthorLogin'>>;
  let auditService: jest.Mocked<Pick<AuditService, 'log'>>;

  const context: WorkflowRunContext = {
    runId: 42,
    repoFullName: 'org/repo',
    owner: 'org',
    repo: 'repo',
    workflowName: 'CI',
    headSha: 'sha123',
    headBranch: 'main',
    installationId: 7,
    commitAuthor: 'dev-user',
  };

  beforeEach(() => {
    llmService = {
      complete: jest.fn(),
      buildToolResults: jest.fn().mockReturnValue([]),
    };

    toolsExecutor = {
      executeTool: jest.fn(),
    };

    githubService = {
      createPullRequest: jest.fn().mockResolvedValue({
        prUrl: 'https://github.com/org/repo/pull/1',
        prNumber: 1,
        branchName: 'fix/ci-failure-42',
      }),
      getCommitAuthorLogin: jest.fn(),
    };

    auditService = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'maxAgentIterations') return 6;
        if (key === 'autoCreatePr') return true;
        return undefined;
      }),
    } as unknown as ConfigService<AppConfig, true>;

    agentService = new AgentService(
      llmService as unknown as LlmService,
      toolsExecutor as unknown as ToolsExecutorService,
      githubService as unknown as GithubService,
      auditService as unknown as AuditService,
      configService,
    );
  });

  it('creates a PR when confidence is high and code changes exist', async () => {
    llmService.complete.mockResolvedValue({
      message: {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-sonnet-4-6',
        content: [
          {
            type: 'tool_use',
            id: 'tool_1',
            name: 'submit_analysis',
            input: {
              rootCause: 'Missing dependency',
              confidence: 'high',
              category: 'dependency',
              fixSuggestion: 'Add dependency',
              codeChanges: [
                {
                  file: 'package.json',
                  before: '"dependencies": {}',
                  after: '"dependencies": { "lodash": "^4.0.0" }',
                },
              ],
              explanation: 'npm install failed due to missing package',
            },
          },
        ],
        stop_reason: 'tool_use',
        stop_sequence: null,
        usage: mockUsage,
      },
      stopReason: 'tool_use',
      toolUses: [
        {
          type: 'tool_use',
          id: 'tool_1',
          name: 'submit_analysis',
          input: {
            rootCause: 'Missing dependency',
            confidence: 'high',
            category: 'dependency',
            fixSuggestion: 'Add dependency',
            codeChanges: [
              {
                file: 'package.json',
                before: '"dependencies": {}',
                after: '"dependencies": { "lodash": "^4.0.0" }',
              },
            ],
            explanation: 'npm install failed due to missing package',
          },
        },
      ],
      textBlocks: [],
    });

    toolsExecutor.executeTool.mockResolvedValue({
      result: '{}',
      record: {
        name: 'submit_analysis',
        input: {},
        output: {},
        durationMs: 1,
      },
    });

    const result = await agentService.analyzeFailure(context);

    expect(result.prCreated).toBe(true);
    expect(result.prUrl).toBe('https://github.com/org/repo/pull/1');
    expect(githubService.createPullRequest).toHaveBeenCalled();
    expect(auditService.log).toHaveBeenCalled();
  });

  it('does not create a PR when confidence is not high', async () => {
    llmService.complete.mockResolvedValue({
      message: {
        id: 'msg_2',
        type: 'message',
        role: 'assistant',
        model: 'claude-sonnet-4-6',
        content: [],
        stop_reason: 'tool_use',
        stop_sequence: null,
        usage: mockUsage,
      },
      stopReason: 'tool_use',
      toolUses: [
        {
          type: 'tool_use',
          id: 'tool_2',
          name: 'submit_analysis',
          input: {
            rootCause: 'Unclear failure',
            confidence: 'medium',
            category: 'build',
            fixSuggestion: 'Investigate manually',
            codeChanges: [],
            explanation: 'Not enough evidence',
          },
        },
      ],
      textBlocks: [],
    });

    toolsExecutor.executeTool.mockResolvedValue({
      result: '{}',
      record: {
        name: 'submit_analysis',
        input: {},
        output: {},
        durationMs: 1,
      },
    });

    const result = await agentService.analyzeFailure(context);

    expect(result.prCreated).toBe(false);
    expect(result.prUrl).toBeNull();
    expect(githubService.createPullRequest).not.toHaveBeenCalled();
  });
});
