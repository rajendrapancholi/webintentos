# WebIntentOS

**Intent-based web navigation.** You state a goal ("compare these three products", "find why this payment failed",
"prepare a report using last month's data"). The platform builds the shortest valid workflow over the real application,
checks permissions, executes it step by step against the real data, verifies every step, recovers from failures,
and keeps an auditable trail.

## Why this is not a chatbot overlay

| A chatbot overlay                         | WebIntentOS                                                                                                                                                           |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The LLM decides what to do and calls APIs | The LLM only **classifies** a sentence and extracts what the user wrote. A deterministic **BFS planner** builds the plan from each action's preconditions and effects |
| The plan depends on the model's mood      | The plan depends on the **current app state**: already on Products? The plan is one step shorter                                                                      |
| IDs come from the model                   | IDs only come from the **database**. A made-up `PAY-7777` is rejected (tested)                                                                                        |
| "The API returned 200"                    | Every step is **verified against the real state** (the DB), not against the API's answer                                                                              |
| Happy path only                           | Retry, alternate route, rollback, approvals, undo, and a hash-chained audit trail                                                                                     |

The app also works with the LLM turned off (`LLM_ENABLED=false`): a rule-based parser understands the demo intents offline.

## Requirement checklist

| Required capability                    | Where                                                                             | See it                                                                                                         |
| -------------------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Understand user intent                 | `src/engine/intent/` (rule parser, optional LLM, entity resolver, date phrases)   | Type any sentence in the top bar. Ambiguity ("Echo Beat", "which failed payment") opens a clarification dialog |
| Convert intent into executable actions | `src/engine/registry/` (14 actions), `planner/goals.ts`                           | `docs/architecture.md`                                                                                         |
| Validate permissions                   | `src/engine/permissions/` (3 roles, 11 permissions), re-checked again at run time | Switch role to Support or Viewer and ask for a refund                                                          |
| Construct a workflow                   | `src/engine/planner/` (BFS shortest path, validator with dry-run)                 | The plan graph in the right panel                                                                              |
| Execute permitted actions              | `src/engine/executor/`, same `services/` the pages use                            | The browser really navigates, data really changes                                                              |
| Detect failures                        | `verify()` per action, retries, preconditions                                     | Zap icon, "Gateway down"                                                                                       |
| Recover or ask for clarification       | Replan around a failed step, rollback, undo, clarification dialog                 | "Decline refunds", then "Cancel order ORD-2044 and refund it"                                                  |
| Auditable action trail                 | `src/engine/audit/` (append-only, hash chain), `/audit`                           | Audit trail page: "Trail verified"                                                                             |

Expected output: intent interpretation, workflow generation, permission validation, application execution, state verification,

## How it works

```mermaid
flowchart LR
  A[Sentence] --> B[Interpret<br/>LLM or rules]
  B --> C[Resolve entities<br/>DB lookups]
  C -->|ambiguous| Q[Ask the user]
  C --> D[Plan<br/>BFS over pre/effects]
  D --> E[Validate<br/>dry-run on state]
  E --> F[Permission check<br/>allow / needs approval / deny]
  F --> G[(Save workflow)]
  G --> H[Execute step]
  H --> I[Verify against the DB]
  I -->|ok| H
  I -->|fail| J{Alternative?}
  J -->|yes| D
  J -->|no| K[Roll back]
  G --> L[(Audit trail)]
  H --> L
  I --> L
  K --> L
```
![Workflow](docs/arch-and-workflow-webintentos.png)

More detail in [`docs/architecture.md`](docs/architecture.md).

## Tech stack

| Layer           | Choice                                                                                 |
| --------------- | -------------------------------------------------------------------------------------- |
| Package manager | **Bun** (`bun@1.4.5`, pinned in `packageManager`)                                      |
| Framework       | Next.js 16 (App Router), React 19                                                      |
| UI              | Tailwind CSS 4, `lucide-react`, `next-themes` (dark mode), `clsx` + `tailwind-merge`   |
| Plan graph      | `@xyflow/react`                                                                        |
| Client state    | `zustand` (workflow store)                                                             |
| Validation      | `zod` 4                                                                                |
| Database        | Postgres through `pg` and **Prisma ORM 8** (`@prisma/orm-postgres`, release candidate) |
| Tests           | Vitest 5                                                                               |

## Quick start

Requirements: [Bun](https://bun.sh) 1.4+, Node.js 22+ (Next.js, Vitest and the Prisma CLI are Node programs, see [Working with Bun](#working-with-bun)), and a Postgres database (a free [Neon](https://neon.tech) project is fine).

```bash
bun install
cp .env.example .env            # set DATABASE_URL (Bun and Next.js read .env automatically)
bun run contract:emit           # write the emitted contract files (contract.json + contract.d.ts)
bun run db:migrate              # apply the committed migrations to your dev database
bun run db:seed                 # demo data: 8 products, 45 orders, a failed 3-D Secure payment
bun run dev                     # http://localhost:3000
```

Changed the data model? Re-emit, plan a migration, review it, then apply it:

```bash
bun run contract:emit
bun run db:plan                 # writes the migration for you to review
bun run db:migrate
```

On a database with no migration history yet, run `bun run db:plan` once before `bun run db:migrate`.

`package.json` scripts used by this project:

```json
"dev": "next dev",
"build": "next build",
"start": "next start",
"lint": "eslint",
"contract:emit": "prisma contract emit",
"db:plan": "prisma migration plan",
"db:migrate": "prisma db migrate --advance-ref db",
"db:deploy": "prisma db migrate",
"db:seed": "bun prisma/seed.ts",
"test": "vitest run",
"test:unit": "vitest run --exclude \"**/*.db.test.ts\""
```

There is deliberately **no** `postinstall: prisma generate`: Prisma 8 has no `generate` command (see below).

`.gitignore` must contain `.env` and `node_modules`. **Commit `bun.lock`** and the migrations that `db:plan` writes, the deploy needs them.
Delete any `package-lock.json`, `yarn.lock` or `pnpm-lock.yaml` so there is only one lockfile.

In `next.config.ts` remove `cacheComponents` and `partialPrefetching` if `create-next-app` added them: the routes here use `dynamic = "force-dynamic"`.

### Prisma 8 (release candidate)

This project uses Prisma ORM 8: `prisma` (the CLI) and `@prisma/orm-postgres` (the library) at `^8.0.0-rc`. They are versioned separately. `pg` and `@types/pg` are peer dependencies of the library and are listed in `package.json`.
There is no `@prisma/client` and no `@prisma/adapter-pg` here: Prisma 8 replaces them. Release candidates can still change their API between builds, so `bun.lock` is what keeps everyone on the same build.
To pin exactly: `bun add --exact @prisma/orm-postgres@<version>` and `bun add --dev --exact prisma@<version>`.

If a command from the Prisma 7 era fails with `No command registered for ...`, this is why:

| Prisma 7                | Prisma 8 (this repo)                                      |
| ----------------------- | --------------------------------------------------------- |
| `prisma generate`       | `bun run contract:emit`                                   |
| `prisma migrate dev`    | `bun run db:plan`, then `bun run db:migrate`              |
| `prisma migrate deploy` | `bun run db:deploy`                                       |
| `prisma db seed`        | `bun run db:seed` (a plain script that Bun runs directly) |
| `schema.prisma`         | the contract (`contract.prisma`)                          |

### Working with Bun

- **Use `bun run test`, not `bun test`.** `bun test` starts Bun's own test runner, not Vitest, and will not run this suite correctly.
- **Node is still needed.** `next`, `vitest` and `prisma` start with a Node shebang, so `bun run <script>` hands them to Node. You can try `bun --bun run dev` to run the dev server on Bun's runtime, but that is optional and not what the tests are run with.
- **Dependency install scripts are opt-in.** Bun skips lifecycle scripts of dependencies unless they are listed in `trustedDependencies`. `sharp` and `unrs-resolver` are listed. Trust another package with `bun pm trust <package>`. The project's own scripts are not affected.
- **CI and deploy:** `bun install --frozen-lockfile`, then `bun run build`. Apply migrations with `bun run db:deploy`.
- `bunx <tool>` replaces `npx <tool>`.

## Environment variables

| Variable                                                  | Purpose                                                                                                                                                         | Default                  |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `DATABASE_URL`                                            | Postgres connection string                                                                                                                                      | required                 |
| `DEMO_MODE`                                               | `true`: role switcher and gateway failure injection are on. Otherwise every request is a read-only Viewer and `/api/chaos` is a 404. There is **no real login** | `true` in `.env.example` |
| `LLM_ENABLED`, `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL` | Optional LLM for intent understanding (`anthropic` or `gemini`). Falls back to rules on any error                                                               | off                      |
| `GATEWAY_LATENCY_MS`, `GATEWAY_TIMEOUT_MS`                | Fake payment gateway timings                                                                                                                                    | 400, 1500                |
| `EXECUTOR_STEP_DELAY_MS`, `EXECUTOR_RETRY_DELAY_MS`       | Pause between steps so progress is visible                                                                                                                      | 500, 400                 |
| `RATE_LIMIT_INTENT_PER_MIN`, `RATE_LIMIT_EXECUTE_PER_MIN` | Per-IP limits (in memory)                                                                                                                                       | 30, 20                   |

## Try it

| Say this                                                     | What you see                                                                                            |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Compare Nimbus Air, Aster 14 and Vertex Studio               | 3 steps, live navigation to the comparison                                                              |
| Find why PAY-1042 failed                                     | Gateway logs, then the cause. With "Gateway down": retry, alternate route, answer from the local record |
| Prepare a report using last month's data                     | Open, save, export a CSV. The assumption "last month = 1 Oct to 31 Oct" is shown                        |
| refund PAY-1044 (as Support)                                 | Waits for an admin. Admin approves in the panel, runs, sees the before/after diff, can undo             |
| Cancel order ORD-2044 and refund it (with "Decline refunds") | The cancel is rolled back automatically                                                                 |
| Show failed payments                                         | One step                                                                                                |

## Tests

210 tests: `bun run test` (needs the seeded database) or `bun run test:unit` (135 tests, no database).

| Area                                      | Tests                                                                                                                                                  |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Planner, validator, permissions, pipeline | shortest plans per state, tampered plans, permission matrix, replanning around a denial                                                                |
| Intent                                    | 33 golden sentences, date phrases (IST, year rollover), LLM client with a mocked `fetch`, grounded entity resolution                                   |
| Executor (real Postgres)                  | happy paths, retry, alternate route, rollback, approvals, double-run guard, tampering, verification failure, failed undo, recovery of interrupted runs |
| Audit                                     | hash chain verifies; an edited or deleted event is detected                                                                                            |
| UI logic                                  | event reducer, SSE parser                                                                                                                              |

The UI was also driven in a real headless browser (12 flows: compare, gateway down, clarification, approval + undo, denial, rollback,
audit trail, dark mode, mobile drawer, reload restore) with zero console errors.

## Project structure

```
src/
  app/(app)/        pages: dashboard, products, orders, payments, reports, audit, approvals
  app/api/          intent, workflows (execute, approve, rollback), audit, session, chaos, health, ...
  engine/           the product
    intent/         rule parser, LLM client, entity resolver, date phrases
    registry/       14 actions (run, verify, compensate)
    planner/        goals, BFS planner, validator
    permissions/    policy, guard
    executor/       executor, recovery, approvals, stale-run recovery
    audit/          append-only log with hash chain
  components/       ui, shell, workflow (panel, plan graph, timeline), intent, audit, dev
  hooks/            workflow store and event reducer
  services/         domain logic the pages and the engine both use, plus the fake payment gateway
prisma/             contract, migrations, seed script
tests/              engine, intent, ui, lib
docs/               architecture, demo script, deploy
```

## Security notes and limits

- **No real authentication.** Roles come from a cookie and exist to demonstrate permissions. Do not use this for real data. `DEMO_MODE=false` makes every request a read-only Viewer.
- Permissions are checked when the plan is made **and again** when each step runs, always from the registry (a plan cannot grant itself permissions).
- Retries only apply to read-only steps. A refund is never retried automatically (a timeout does not prove it did not happen).
- The audit hash chain is tamper-evident, not tamper-proof: someone with database write access could rebuild it, and removing only the latest events is not detected.
- Rate limiting is in memory per server instance. Use Redis for real traffic.
- The UI checks navigation by changing the URL; the server does not receive an acknowledgement from the browser.
- A server crash in the exact moment between a step changing data and the step being saved cannot be undone automatically.
