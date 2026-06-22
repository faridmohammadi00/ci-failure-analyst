import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { GithubModule } from '../github/github.module';
import { LlmModule } from '../llm/llm.module';
import { ToolsModule } from '../tools/tools.module';
import { AgentService } from './agent.service';

@Module({
  imports: [LlmModule, ToolsModule, GithubModule, AuditModule],
  providers: [AgentService],
  exports: [AgentService],
})
export class AgentModule {}
