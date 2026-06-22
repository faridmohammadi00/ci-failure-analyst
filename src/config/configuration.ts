export interface AppConfig {
  port: number;
  anthropicApiKey: string;
  githubAppId: string;
  githubAppPrivateKey: string;
  githubWebhookSecret: string;
  auditLogPath: string;
  maxLogLinesPerJob: number;
  autoCreatePr: boolean;
  anthropicModel: string;
  maxAgentIterations: number;
}

export default (): AppConfig => ({
  port: parseInt(process.env.PORT ?? '3000', 10),
  anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? '',
  githubAppId: process.env.GITHUB_APP_ID ?? '',
  githubAppPrivateKey: (process.env.GITHUB_APP_PRIVATE_KEY ?? '').replace(
    /\\n/g,
    '\n',
  ),
  githubWebhookSecret: process.env.GITHUB_WEBHOOK_SECRET ?? '',
  auditLogPath: process.env.AUDIT_LOG_PATH ?? './logs/audit.jsonl',
  maxLogLinesPerJob: parseInt(process.env.MAX_LOG_LINES_PER_JOB ?? '200', 10),
  autoCreatePr: (process.env.AUTO_CREATE_PR ?? 'true').toLowerCase() === 'true',
  anthropicModel: 'claude-sonnet-4-6',
  maxAgentIterations: 6,
});
