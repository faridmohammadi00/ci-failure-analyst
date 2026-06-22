import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Logger,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  WorkflowRunContext,
  WorkflowRunWebhookPayload,
} from '../common/types';
import { AnalysisQueueService } from './analysis-queue.service';
import { GithubSignatureGuard } from './github-signature.guard';

@Controller('webhooks')
export class WebhooksController {
  private readonly logger = new Logger(WebhooksController.name);

  constructor(private readonly analysisQueue: AnalysisQueueService) {}

  @Post('github')
  @HttpCode(200)
  @UseGuards(GithubSignatureGuard)
  handleGithubWebhook(
    @Body() payload: WorkflowRunWebhookPayload,
    @Headers('x-github-event') event: string,
  ): { received: boolean } {
    try {
      if (event !== 'workflow_run') {
        this.logger.debug(`Ignoring event type: ${event}`);
        return { received: true };
      }

      if (payload.action !== 'completed') {
        this.logger.debug(`Ignoring workflow_run action: ${payload.action}`);
        return { received: true };
      }

      if (payload.workflow_run.conclusion !== 'failure') {
        this.logger.debug(
          `Ignoring workflow_run conclusion: ${payload.workflow_run.conclusion}`,
        );
        return { received: true };
      }

      if (!payload.installation?.id) {
        this.logger.warn('workflow_run payload missing installation id');
        return { received: true };
      }

      const context: WorkflowRunContext = {
        runId: payload.workflow_run.id,
        repoFullName: payload.repository.full_name,
        owner: payload.repository.owner.login,
        repo: payload.repository.name,
        workflowName: payload.workflow_run.name,
        headSha: payload.workflow_run.head_sha,
        headBranch: payload.workflow_run.head_branch,
        installationId: payload.installation.id,
        commitAuthor: '',
      };

      this.analysisQueue.enqueue(context);
      return { received: true };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Webhook handler error: ${message}`);
      return { received: true };
    }
  }
}
