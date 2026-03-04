# ADO API Task CLI

Simple TypeScript CLI for Azure DevOps (ADO) that:

- Lists your assigned active tasks.
- Lists your assigned tasks in the current sprint (`@CurrentIteration`).
- Shows detailed info for a specific work item ID, including Description.
- Exposes a local JSON API server for tools like Excel Power Query.

## Prerequisites

- Node.js 18+ (required for built-in `fetch`).
- An Azure DevOps Personal Access Token (PAT).
- Access to the target ADO organization and project.

## 1) Install

```bash
npm install
```

## 2) Configure Environment

Copy `.env.example` to `.env`, then fill values:

```bash
cp .env.example .env
```

PowerShell:

```powershell
Copy-Item .env.example .env
```

Create/update `.env` in the project root:

```env
ORG_NAME=YourOrgName
ADO_PROJECT=YourProjectName
ADO_PAT=your_pat_here

# Optional
ADO_TEAM=Your Team Name
ADO_API_VERSION=7.0
API_HOST=127.0.0.1
API_PORT=3000
```

Supported variable aliases:

- Org: `ORG_NAME`, `ADO_ORG`, or `ADO_ORGANIZATION`
- Project: `ADO_PROJECT` or `PROJECT_NAME`
- PAT: `ADO_PAT` or `AZDO_PAT`
- Team: `ADO_TEAM` or `TEAM_NAME`

Legacy compatibility:

- `Jeff_PAT` still works, but is deprecated and not recommended for shared setups.

PAT guidance:

- Minimum recommended scope: `Work Items (Read)`.
- If you see authorization errors, verify PAT is active, not expired, and allowed for the correct org.

## 3) Run Commands

List your assigned active tasks:

```bash
npm start
```

List your assigned tasks in the current sprint:

```bash
npm run sprint
```

List current sprint tasks for a specific team context:

```bash
npm start -- --current-sprint --team "Web Marketing"
```

Get details for one task/work item:

```bash
npm start -- --id 301775
```

You can also pass a bare numeric ID:

```bash
npm start -- 301775
```

Compile TypeScript:

```bash
npm run build
```

Start JSON API server:

```bash
npm run server
```

## Behavior Summary

Default task query (`npm start`) filters by:

- `System.TeamProject = <project>`
- `System.WorkItemType = Task`
- `System.AssignedTo = @Me`
- `System.State <> Closed`

Current sprint mode (`--current-sprint`) adds:

- `System.IterationPath = @CurrentIteration`
- If `--team` or `ADO_TEAM` is provided, it uses team context:
- `@CurrentIteration('[Project]\\[Team]')`

Single work-item mode (`--id`) includes extra fields:

- Area Path, Iteration Path, Tags, Priority, Severity, Due Date, Description

## JSON API Endpoints

Run server:

```bash
npm run server
```

Base URL:

- `http://127.0.0.1:3000` (or your `API_HOST`/`API_PORT`)

If port `3000` is already in use, set `API_PORT` in `.env` (for example `API_PORT=3010`).

Endpoints:

- `GET /health`
- `GET /tasks`
- `GET /tasks?currentSprint=true`
- `GET /tasks?currentSprint=true&team=Web%20Marketing`
- `GET /tasks?iterationPath=Melaleuca%5CWeb%20Marketing%5C2026%5C2026.03`
- `GET /tasks-flat?currentSprint=true`
- `GET /tasks/301775`

Query params for `/tasks` and `/tasks-flat`:

- `currentSprint=true|false` (default false)
- `team=<team name>` (optional)
- `iterationPath=<path>` (optional, overrides `currentSprint`)

Response notes:

- `/tasks` returns `{ generatedAt, count, filters, items }`
- `/tasks-flat` returns just an array of task objects (easier for Excel table import)

## Excel Connection (Power Query)

1. Start the API server: `npm run server`
2. Open Excel.
3. Go to `Data` -> `Get Data` -> `From Other Sources` -> `From Web`.
4. Enter URL:
- `http://127.0.0.1:3000/tasks-flat?currentSprint=true`
5. If prompted for auth, choose `Anonymous`.
6. In Power Query, click `To Table` if needed, then expand columns.
7. Click `Close & Load`.

Tips:

- Use `/tasks-flat` to avoid extra wrapper objects.
- Use `team` query param if your current iteration must be team-scoped.
- Use `Data -> Refresh All` to pull latest ADO data.

## Typical Daily Workflow

1. Run `npm run sprint` to see current sprint workload.
2. Pick a task ID and inspect details with `npm start -- --id <id>`.
3. Update status/comments in ADO as work progresses.
4. Re-run sprint query before end of day to confirm remaining items.

## Troubleshooting

`Missing required env vars`:

- Ensure `.env` exists at the project root and includes org, project, and PAT keys.

`401 Unauthorized`:

- PAT expired/revoked, wrong org, or insufficient scope.
- Regenerate PAT and update `.env`.

`No tasks found`:

- You may have no matching tasks for the current filters.
- Check assignment, state, and work item type in ADO.

Current sprint returns unexpected iteration:

- Set explicit team context with `--team "Team Name"` or `ADO_TEAM`.

## Security Notes

- `.env` is gitignored and should never be committed.
- Do not paste PAT values in tickets, chats, or docs.
- Rotate PAT immediately if it is ever exposed.

## Project Files

- `src/list-work-items.ts`: CLI implementation and ADO API calls
- `package.json`: scripts and dependencies
- `tsconfig.json`: TypeScript config
