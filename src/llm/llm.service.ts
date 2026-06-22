import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';
import type {
  Message,
  MessageParam,
  Tool,
  ToolResultBlockParam,
  ToolUseBlock,
} from '@anthropic-ai/sdk/resources/messages';
import { AppConfig } from '../config/configuration';

export interface LlmCompleteOptions {
  system: string;
  messages: MessageParam[];
  tools?: Tool[];
  maxTokens?: number;
}

export interface LlmCompleteResult {
  message: Message;
  stopReason: string | null;
  toolUses: ToolUseBlock[];
  textBlocks: string[];
}

@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name);
  private readonly client: Anthropic;
  private readonly model: string;

  constructor(private readonly configService: ConfigService<AppConfig, true>) {
    const apiKey = this.configService.get('anthropicApiKey', { infer: true });
    this.model = this.configService.get('anthropicModel', { infer: true });
    this.client = new Anthropic({ apiKey });
  }

  async complete(options: LlmCompleteOptions): Promise<LlmCompleteResult> {
    try {
      const response = await this.client.messages.create({
        model: this.model,
        max_tokens: options.maxTokens ?? 4096,
        system: options.system,
        messages: options.messages,
        tools: options.tools,
      });

      const toolUses = response.content.filter(
        (block): block is ToolUseBlock => block.type === 'tool_use',
      );
      const textBlocks = response.content
        .filter((block) => block.type === 'text')
        .map((block) => block.text);

      return {
        message: response,
        stopReason: response.stop_reason,
        toolUses,
        textBlocks,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`LLM complete failed: ${message}`);
      throw error;
    }
  }

  async *stream(
    options: LlmCompleteOptions,
  ): AsyncGenerator<string, void, undefined> {
    try {
      const stream = this.client.messages.stream({
        model: this.model,
        max_tokens: options.maxTokens ?? 4096,
        system: options.system,
        messages: options.messages,
        tools: options.tools,
      });

      for await (const event of stream) {
        if (
          event.type === 'content_block_delta' &&
          event.delta.type === 'text_delta'
        ) {
          yield event.delta.text;
        }
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`LLM stream failed: ${message}`);
      throw error;
    }
  }

  buildToolResults(
    toolUses: ToolUseBlock[],
    results: Map<string, string>,
  ): ToolResultBlockParam[] {
    return toolUses.map((toolUse) => ({
      type: 'tool_result' as const,
      tool_use_id: toolUse.id,
      content: results.get(toolUse.id) ?? '{"error":"No result returned"}',
    }));
  }
}
