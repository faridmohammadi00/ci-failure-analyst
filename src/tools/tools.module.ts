import { Module } from '@nestjs/common';
import { GithubModule } from '../github/github.module';
import { CodebaseSearchTool } from './codebase-search.tool';
import { FileReaderTool } from './file-reader.tool';
import { LogFetcherTool } from './log-fetcher.tool';
import { NpmErrorSearchTool } from './npm-error-search.tool';
import { ToolsExecutorService } from './tools-executor.service';

@Module({
  imports: [GithubModule],
  providers: [
    LogFetcherTool,
    CodebaseSearchTool,
    FileReaderTool,
    NpmErrorSearchTool,
    ToolsExecutorService,
  ],
  exports: [
    LogFetcherTool,
    CodebaseSearchTool,
    FileReaderTool,
    NpmErrorSearchTool,
    ToolsExecutorService,
  ],
})
export class ToolsModule {}
