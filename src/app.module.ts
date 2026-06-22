import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AgentModule } from './agent/agent.module';
import { AuditModule } from './audit/audit.module';
import configuration from './config/configuration';
import { GithubModule } from './github/github.module';
import { LlmModule } from './llm/llm.module';
import { ToolsModule } from './tools/tools.module';
import { WebhooksModule } from './webhooks/webhooks.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
    }),
    LlmModule,
    GithubModule,
    ToolsModule,
    AuditModule,
    AgentModule,
    WebhooksModule,
  ],
})
export class AppModule {}
