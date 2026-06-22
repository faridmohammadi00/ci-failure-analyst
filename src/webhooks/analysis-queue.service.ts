import { Injectable, Logger } from '@nestjs/common';
import { WorkflowRunContext } from '../common/types';
import { AgentService } from '../agent/agent.service';

@Injectable()
export class AnalysisQueueService {
  private readonly logger = new Logger(AnalysisQueueService.name);
  private readonly queue: WorkflowRunContext[] = [];
  private processing = false;

  constructor(private readonly agentService: AgentService) {}

  enqueue(context: WorkflowRunContext): void {
    this.queue.push(context);
    this.logger.log(
      `Queued analysis for ${context.repoFullName} run ${context.runId}`,
    );
    void this.processQueue();
  }

  private async processQueue(): Promise<void> {
    if (this.processing) {
      return;
    }

    this.processing = true;

    while (this.queue.length > 0) {
      const context = this.queue.shift();
      if (!context) {
        continue;
      }

      try {
        const result = await this.agentService.analyzeFailure(context);
        this.logger.log(
          `Analysis complete for run ${context.runId}: confidence=${result.analysis?.confidence ?? 'none'} pr=${result.prUrl ?? 'none'}`,
        );
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(
          `Unhandled queue processing error for run ${context.runId}: ${message}`,
        );
      }
    }

    this.processing = false;
  }
}
