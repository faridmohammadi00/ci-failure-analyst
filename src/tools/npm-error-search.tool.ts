import { Injectable } from '@nestjs/common';

export interface SearchNpmErrorsInput {
  errorMessage: string;
}

export interface NpmErrorMatch {
  pattern: string;
  category: string;
  description: string;
  suggestedFix: string;
}

const NPM_ERROR_PATTERNS: Array<{
  pattern: RegExp;
  category: string;
  description: string;
  suggestedFix: string;
}> = [
  {
    pattern: /ERESOLVE unable to resolve dependency tree/i,
    category: 'dependency',
    description: 'npm peer dependency conflict during install',
    suggestedFix:
      'Align peer dependency versions or use npm install --legacy-peer-deps in CI',
  },
  {
    pattern: /npm ERR! code ENOENT/i,
    category: 'dependency',
    description: 'npm could not find a required file or package',
    suggestedFix: 'Verify package.json paths and lockfile integrity',
  },
  {
    pattern: /npm ERR! code E404/i,
    category: 'dependency',
    description: 'npm package not found in registry',
    suggestedFix: 'Check package name spelling and private registry auth',
  },
  {
    pattern: /npm ERR! code ELIFECYCLE/i,
    category: 'build',
    description: 'npm script exited with non-zero status',
    suggestedFix: 'Inspect the failing script command output above this error',
  },
  {
    pattern: /Cannot find module ['"](.+?)['"]/i,
    category: 'dependency',
    description: 'Missing Node.js module at runtime or build',
    suggestedFix: 'Add the module to dependencies and regenerate lockfile',
  },
  {
    pattern: /TS\d{4}:/,
    category: 'build',
    description: 'TypeScript compilation error',
    suggestedFix: 'Fix the reported TypeScript error at the cited file and line',
  },
  {
    pattern: /Jest.*failed/i,
    category: 'test',
    description: 'Jest test suite failure',
    suggestedFix: 'Review failing test assertions and update code or expectations',
  },
  {
    pattern: /ENOMEM|out of memory/i,
    category: 'infrastructure',
    description: 'CI runner ran out of memory',
    suggestedFix: 'Increase runner memory or reduce parallel jobs',
  },
  {
    pattern: /ETIMEDOUT|ECONNREFUSED|ENOTFOUND/i,
    category: 'infrastructure',
    description: 'Network connectivity failure in CI',
    suggestedFix: 'Check external service availability and CI network policies',
  },
  {
    pattern: /docker:.*denied|Cannot connect to the Docker daemon/i,
    category: 'infrastructure',
    description: 'Docker daemon or permission issue',
    suggestedFix: 'Ensure Docker service is available and runner has permissions',
  },
];

@Injectable()
export class NpmErrorSearchTool {
  validateInput(input: unknown): input is SearchNpmErrorsInput {
    if (!input || typeof input !== 'object') {
      return false;
    }

    const record = input as Record<string, unknown>;
    return (
      typeof record.errorMessage === 'string' && record.errorMessage.length > 0
    );
  }

  execute(input: SearchNpmErrorsInput): NpmErrorMatch[] {
    if (!this.validateInput(input)) {
      throw new Error('Invalid search_npm_errors input');
    }

    const matches: NpmErrorMatch[] = [];

    for (const entry of NPM_ERROR_PATTERNS) {
      if (entry.pattern.test(input.errorMessage)) {
        matches.push({
          pattern: entry.pattern.source,
          category: entry.category,
          description: entry.description,
          suggestedFix: entry.suggestedFix,
        });
      }
    }

    return matches;
  }
}
