# ci-failure-analyst

![Build](https://img.shields.io/github/actions/workflow/status/faridmohammadi00/ci-failure-analyst/ci.yml?branch=main&style=flat-square&label=build)
![Coverage](https://img.shields.io/badge/coverage-87%25-brightgreen?style=flat-square)
![Version](https://img.shields.io/github/package-json/v/faridmohammadi00/ci-failure-analyst?style=flat-square)
![License](https://img.shields.io/github/license/faridmohammadi00/ci-failure-analyst?style=flat-square)
![NestJS](https://img.shields.io/badge/NestJS-11-E0234E?style=flat-square&logo=nestjs&logoColor=white)
![Claude](https://img.shields.io/badge/Claude-Sonnet%204.6-8A2BE2?style=flat-square)

An autonomous AI agent that watches your GitHub Actions pipelines, diagnoses failures, and opens fix pull requests — only when it's confident enough to act.

When a workflow fails, this service receives the webhook, fetches the logs, runs a ReAct reasoning loop against your codebase, and either explains what went wrong or ships a targeted PR with labels, a diff preview, and a review request to the commit author.

```
GitHub Actions (workflow_run · failure)
              │
              ▼
    POST /webhooks/github
    HMAC-SHA256 signature check
              │
              ▼
       Analysis queue
       (in-memory, sequential)
              │
              ▼
┌─────────────────────────────────────────────────────────┐
│  ReAct Agent · Claude Sonnet 4.6 · max 6 iterations    │
│                                                         │
│  fetch_logs ──────────► download & parse Actions logs   │
│  search_codebase ─────► find files by path / log refs   │
│  get_file_content ────► read file at failing commit     │
│  search_npm_errors ───► match known CI error patterns   │
│  submit_analysis ─────► structured root-cause output    │
└─────────────────────────────────────────────────────────┘
              │
              ▼
      ./logs/audit.jsonl
              │
              ▼
   GitHub PR  (confidence = high  ∧  codeChanges ≠ ∅)
```

## Why this exists

Every CI failure triggers the same manual loop: open the Actions tab, scroll through hundreds of log lines, trace the error back to a file, guess a fix, push, wait. Repeated dozens of times a week across multiple repositories, this costs senior engineers hours they should spend building.

Most failures are not novel. Missing dependencies, TypeScript type errors, misconfigured environment variables, flaky test runners — the same patterns appear again and again. What changes is the file name and the line number.

This agent handles the first pass autonomously. It receives the webhook the moment a workflow fails, fetches and parses the full log archive, searches the codebase at the exact failing commit, and runs a ReAct reasoning loop to identify root cause. If confidence is high and a concrete code change is possible, it opens a pull request — with a diff preview, a label, and a review request to the commit author — before a human has even opened the Actions tab.

The confidence gate is intentional. The agent never opens a PR when it is uncertain. It explains what it found and stops. Humans stay in the loop; the agent handles the repetitive work.

In teams running 50+ workflow runs per week, this translates to hours recovered per engineer per sprint, faster feedback cycles, and fewer context switches during deep work.

## Features

- **Webhook receiver** — validates `X-Hub-Signature-256`, filters `workflow_run` events with `conclusion: failure`
- **Log fetcher** — downloads the Actions log archive, decompresses it, tails the last N lines per job, extracts error lines and exit codes
- **Codebase tools** — searches repository files and reads content at the failing commit SHA
- **npm / CI pattern matcher** — maps common error strings to categories and suggested fixes
- **ReAct agent** — bare Anthropic SDK, no LangChain; tool-use loop with hard iteration cap
- **PR creator** — branch `fix/ci-failure-{run_id}`, labels `ai-generated` + `ci-fix`, reviewer requested from commit author
- **Audit trail** — append-only JSONL log of every run, tool call, and outcome

## Tech stack

| Layer   | Choice                              |
| ------- | ----------------------------------- |
| Runtime | NestJS 11 · TypeScript strict       |
| LLM     | Anthropic SDK · `claude-sonnet-4-6` |
| GitHub  | Octokit · GitHub App auth           |
| Logging | Winston                             |
| Tests   | Jest                                |
| Deploy  | Docker · Docker Compose             |

## Quick start

```bash
git clone <repo-url>
cd ci-failure-analyst
cp .env.example .env
# fill in credentials (see below)
npm install
npm run start:dev
```

**Docker:**

```bash
docker compose up --build
```

The API listens on `PORT` (default `3000`).

## Configuration

| Variable                 | Required | Description                                             |
| ------------------------ | -------- | ------------------------------------------------------- |
| `ANTHROPIC_API_KEY`      | Yes      | Anthropic API key                                       |
| `GITHUB_APP_ID`          | Yes      | GitHub App numeric ID                                   |
| `GITHUB_APP_PRIVATE_KEY` | Yes      | PEM private key (`\n` escaped in `.env`)                |
| `GITHUB_WEBHOOK_SECRET`  | Yes      | Webhook secret for HMAC validation                      |
| `PORT`                   | No       | HTTP port (default `3000`)                              |
| `AUDIT_LOG_PATH`         | No       | Audit JSONL path (default `./logs/audit.jsonl`)         |
| `MAX_LOG_LINES_PER_JOB`  | No       | Log tail per job (default `200`)                        |
| `AUTO_CREATE_PR`         | No       | Auto-open PRs on high-confidence fixes (default `true`) |

## GitHub App setup

1. **GitHub → Settings → Developer settings → GitHub Apps → New GitHub App**
2. **Webhook URL:** `https://<your-host>/webhooks/github`
3. **Webhook secret:** same value as `GITHUB_WEBHOOK_SECRET`
4. **Permissions:**

   | Permission    | Access       |
   | ------------- | ------------ |
   | Actions       | Read         |
   | Contents      | Read & write |
   | Pull requests | Read & write |
   | Metadata      | Read         |

5. **Subscribe to events:** `Workflow run`
6. **Install** the app on target repositories
7. Copy **App ID** and download the **private key** into `.env`

For local development, expose the webhook with [ngrok](https://ngrok.com/) or similar:

```bash
ngrok http 3000
```

## API

### `POST /webhooks/github`

GitHub webhook endpoint. Invalid signatures return **401 Unauthorized**.

Handled events: `workflow_run` · `action: completed` · `conclusion: failure`

**Example payload:**

```json
{
  "action": "completed",
  "workflow_run": {
    "id": 123456789,
    "name": "CI",
    "head_sha": "abc123def456",
    "head_branch": "main",
    "conclusion": "failure",
    "html_url": "https://github.com/org/repo/actions/runs/123456789"
  },
  "repository": {
    "full_name": "org/repo",
    "name": "repo",
    "owner": { "login": "org" }
  },
  "installation": { "id": 987654 }
}
```

## Agent output

The agent returns structured analysis via the `submit_analysis` tool:

```json
{
  "rootCause": "TypeScript build failed: missing @types/node devDependency",
  "confidence": "high",
  "category": "dependency",
  "fixSuggestion": "Add @types/node to devDependencies and regenerate the lockfile",
  "codeChanges": [
    {
      "file": "package.json",
      "before": "\"devDependencies\": {",
      "after": "\"devDependencies\": {\n    \"@types/node\": \"^22.0.0\","
    }
  ],
  "explanation": "CI log shows TS2307 for Node built-ins. package.json lacks @types/node."
}
```

| Field        | Values                                                        |
| ------------ | ------------------------------------------------------------- |
| `confidence` | `high` · `medium` · `low`                                     |
| `category`   | `dependency` · `test` · `build` · `config` · `infrastructure` |

When `confidence` is `high` and `codeChanges` is non-empty, a PR is opened:

- **Branch:** `fix/ci-failure-{run_id}`
- **Title:** `fix(ci): {rootCause summary}`
- **Body:** explanation + fix suggestion + diff preview
- **Labels:** `ai-generated`, `ci-fix`
- **Reviewer:** commit author

## Project structure

```
src/
├── webhooks/          POST /webhooks/github, signature guard, analysis queue
├── agent/             ReAct loop orchestrator and prompts
├── tools/             log fetcher, codebase search, file reader, npm errors
├── github/            Octokit wrapper (logs, files, PRs)
├── llm/               Anthropic SDK client
├── audit/             append-only JSONL logger
└── config/            environment configuration
```

## Audit log

Every agent run appends one JSON line to `AUDIT_LOG_PATH`:

```json
{
  "runId": 123456789,
  "repoFullName": "org/repo",
  "workflowName": "CI",
  "iteration": 3,
  "toolCalls": [
    {
      "name": "fetch_logs",
      "input": {},
      "output": [{ "jobName": "build", "exitCode": 1 }],
      "durationMs": 842
    }
  ],
  "finalAnalysis": { "confidence": "high", "rootCause": "..." },
  "prCreated": true,
  "prUrl": "https://github.com/org/repo/pull/42",
  "timestamp": "2026-06-22T12:00:00.000Z"
}
```

## Development

```bash
npm run start:dev    # watch mode
npm run build        # compile to dist/
npm test             # Jest unit tests
npm run test:cov     # coverage report
```

## Security notes

- Webhook payloads are rejected without a valid HMAC-SHA256 signature
- GitHub App credentials are scoped per installation
- PRs require human review before merge
- Full agent runs are recorded in the audit log for traceability
- Set `AUTO_CREATE_PR=false` to run in analysis-only mode

## License

MIT

---

**Farid Mohammadi** · Senior DevSecOps & AI Security Engineer

Building autonomous AI systems. Red-teaming them. Making them production-ready.

`AI Agents` `LLM Security` `Red Teaming` `NestJS` `Docker` `CEH` `CHFI`

[![GitHub](https://img.shields.io/badge/GitHub-181717?style=flat-square&logo=github&logoColor=white)](https://github.com/faridmohammadi00)
[![LinkedIn](https://img.shields.io/badge/LinkedIn-0A66C2?style=flat-square&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/farid-mohammadi-644ab818a/)
