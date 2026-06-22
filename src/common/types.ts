export type ConfidenceLevel = 'high' | 'medium' | 'low';

export type FailureCategory =
  | 'dependency'
  | 'test'
  | 'build'
  | 'config'
  | 'infrastructure';

export interface CodeChange {
  file: string;
  before: string;
  after: string;
}

export interface AgentAnalysis {
  rootCause: string;
  confidence: ConfidenceLevel;
  category: FailureCategory;
  fixSuggestion: string;
  codeChanges: CodeChange[];
  explanation: string;
}

export interface JobLogData {
  jobName: string;
  steps: string[];
  errorLines: string[];
  exitCode: number | null;
}

export interface WorkflowRunContext {
  runId: number;
  repoFullName: string;
  owner: string;
  repo: string;
  workflowName: string;
  headSha: string;
  headBranch: string;
  installationId: number;
  commitAuthor: string;
}

export interface ToolCallRecord {
  name: string;
  input: Record<string, unknown>;
  output: unknown;
  durationMs: number;
}

export interface AuditEntry {
  runId: number;
  repoFullName: string;
  workflowName: string;
  iteration: number;
  toolCalls: ToolCallRecord[];
  finalAnalysis: AgentAnalysis | null;
  prCreated: boolean;
  prUrl: string | null;
  timestamp: string;
}

export interface WorkflowRunWebhookPayload {
  action: string;
  workflow_run: {
    id: number;
    name: string;
    head_sha: string;
    head_branch: string;
    conclusion: string | null;
    html_url: string;
  };
  repository: {
    full_name: string;
    name: string;
    owner: {
      login: string;
    };
  };
  installation?: {
    id: number;
  };
}
