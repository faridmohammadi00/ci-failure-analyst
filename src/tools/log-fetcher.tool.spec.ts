jest.mock('../github/github.service', () => ({
  GithubService: jest.fn(),
}));

import { ConfigService } from '@nestjs/config';
import AdmZip from 'adm-zip';
import { AppConfig } from '../config/configuration';
import { GithubService } from '../github/github.service';
import { LogFetcherTool } from './log-fetcher.tool';

describe('LogFetcherTool', () => {
  let tool: LogFetcherTool;
  let githubService: jest.Mocked<Pick<GithubService, 'downloadWorkflowRunLogs'>>;

  const buildZipBuffer = (): Buffer => {
    const zip = new AdmZip();
    const jobLog = [
      '##[group]Run npm test',
      'npm ERR! Test failed',
      '##[error]Process completed with exit code 1',
    ].join('\n');

    zip.addFile('build/1_Set up job.txt', Buffer.from('setup ok'));
    zip.addFile('build/2_Run npm test.txt', Buffer.from(jobLog));
    return zip.toBuffer();
  };

  beforeEach(() => {
    githubService = {
      downloadWorkflowRunLogs: jest.fn(),
    };

    const configService = {
      get: jest.fn().mockReturnValue(200),
    } as unknown as ConfigService<AppConfig, true>;

    tool = new LogFetcherTool(
      githubService as unknown as GithubService,
      configService,
    );
  });

  it('validates input shape', () => {
    expect(
      tool.validateInput({
        owner: 'org',
        repo: 'repo',
        runId: 1,
        installationId: 2,
      }),
    ).toBe(true);

    expect(tool.validateInput({ owner: 'org' })).toBe(false);
  });

  it('parses job logs from zip archive', async () => {
    githubService.downloadWorkflowRunLogs.mockResolvedValue(buildZipBuffer());

    const result = await tool.execute({
      owner: 'org',
      repo: 'repo',
      runId: 99,
      installationId: 1,
    });

    expect(result).toHaveLength(1);
    expect(result[0].jobName).toBe('build');
    expect(result[0].steps).toContain('Run npm test');
    expect(result[0].errorLines.some((line: string) => line.includes('npm ERR!'))).toBe(
      true,
    );
    expect(result[0].exitCode).toBe(1);
  });

  it('throws on invalid input', async () => {
    await expect(
      tool.execute({
        owner: '',
        repo: 'repo',
        runId: 1,
        installationId: 1,
      }),
    ).rejects.toThrow('Invalid fetch_logs input');
  });
});
