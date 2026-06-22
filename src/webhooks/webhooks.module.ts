import { Module } from '@nestjs/common';
import { AgentModule } from '../agent/agent.module';
import { AnalysisQueueService } from './analysis-queue.service';
import { GithubSignatureGuard } from './github-signature.guard';
import { WebhooksController } from './webhooks.controller';

@Module({
  imports: [AgentModule],
  controllers: [WebhooksController],
  providers: [GithubSignatureGuard, AnalysisQueueService],
})
export class WebhooksModule {}
