# Architecture

## Principles

1. **The LLM is an untrusted parser.** It classifies a sentence and extracts what the user wrote. It never picks actions, IDs, dates or permissions.
2. **The plan is computed, not generated.** Actions declare preconditions and effects; a BFS finds the shortest valid sequence from the current state.
3. **Everything is verified against real state.** Each action has a `verify()` that reads the database.
4. **Every mutating action can be undone** (`compensate()`), enforced when the registry is built.
5. **The UI and the engine use the same services.** The engine changes the app by calling the same functions the pages use and by navigating to real URLs.

## Pipeline

```mermaid
sequenceDiagram
  participant U as User
  participant API as POST /api/intent
  participant E as Engine
  participant DB as Postgres
  participant X as POST /execute (SSE)
  U->>API: sentence + current URL
  API->>E: interpret (LLM or rules)
  E->>DB: resolve names to IDs
  E-->>API: entities, or clarification questions
  API->>E: plan (BFS), validate, permission check
  API->>DB: save workflow + audit events
  API-->>U: plan, verdict, workflowId
  U->>X: Run
  loop each step
    X->>E: re-check permission, run action
    E->>DB: change state
    X->>E: verify against DB
    X-->>U: step.ui (navigate) + step.verified
  end
  X-->>U: workflow.completed
```

## Interpretation (`src/engine/intent/`)

- `rule-parser.ts`: offline classifier and extractor (also understands a few Hinglish words). 33 golden sentences are tests.
- `llm-client.ts`: optional. Anthropic uses a forced tool call for structured output; Gemini uses JSON mode. The answer is validated with zod; an invented intent kind, bad JSON, a timeout or an HTTP error falls back to the rule parser and the reason is shown in the UI.
- `date-phrases.ts`: "last month", "last 30 days", "October" become concrete IST ranges **in code**, so the model never computes dates.
- `entity-resolver.ts`: turns mentions into IDs with database lookups. It uses the current URL ("these" means the selected products, "this payment" means the open one), asks a clarification question instead of guessing, and rejects impossible requests ("PAY-1044 did not fail").

## Planner (`src/engine/planner/`)

State is a map of finite-domain facts, for example `view = payment:PAY-1042`, `logs.loaded = PAY-1042`.

```ts
// payments.fetchLogs
pre: { view: "payment:PAY-1042" }
eff: { "logs.loaded": "PAY-1042" }
```

BFS expands actions in a fixed order: lower risk first, then registry order. That makes plans deterministic and puts reversible steps before risky ones (cancel before refund).

| Current page             | Goal                     | Plan                              |
| ------------------------ | ------------------------ | --------------------------------- |
| Dashboard                | compare 3 products       | open Products, select, compare    |
| Products                 | compare 3 products       | select, compare                   |
| Products, all 3 selected | compare 3 products       | compare                           |
| Dashboard                | explain a failed payment | open payment, fetch logs, explain |

Fallback actions (`explainFromRecord`) are excluded from normal planning. Recovery re-plans with the failed action excluded and fallbacks allowed.

`validator.ts` re-checks a plan against the registry by simulating it. It ignores the `pre`, `eff`, `risk` and `requires` stored in the plan, so a tampered plan is caught.

## Permissions (`src/engine/permissions/`)

| Action               | Admin | Support        | Viewer |
| -------------------- | ----- | -------------- | ------ |
| Browse pages         | allow | allow          | allow  |
| Gateway logs         | allow | allow          | deny   |
| Cancel order         | allow | allow          | deny   |
| Refund               | allow | needs approval | deny   |
| Save / export report | allow | allow          | deny   |
| Decide approvals     | allow | deny           | deny   |

A high-risk step also needs approval for any non-admin. If a step is denied, the pipeline re-plans with permitted actions only (a viewer asking "why did PAY-1042 fail" is routed to the local record). The guard reads risk and permissions from the registry, never from the plan.

## Executor (`src/engine/executor/`)

The executor loads the plan **from the database**, then re-validates it and re-checks permissions before running anything. A single atomic `PLANNED -> RUNNING` claim stops double runs.

| What happens                                         | Response                                                                 |
| ---------------------------------------------------- | ------------------------------------------------------------------------ |
| Read-only step times out                             | retry once                                                               |
| Step fails (or retry fails) and no mutation happened | re-plan around it, for example gateway logs fail so use the local record |
| Verification fails after a mutation                  | roll back this step and all earlier mutating steps, newest first         |
| No alternative route                                 | roll back everything the workflow changed                                |
| An undo itself fails                                 | status `FAILED`, flagged for manual review                               |
| Server stops mid-run                                 | after 2 minutes without progress the next read undoes the verified steps |

Mutating steps are never retried automatically. Events stream over SSE and the run continues on the server even if the browser disconnects.

Event types: `workflow.started`, `step.started`, `step.retrying`, `step.ui`, `step.verified`, `step.failed`, `workflow.replanned`, `rollback.started`, `step.rolled_back`, `step.rollback_failed`, `workflow.completed`, `workflow.failed`, `workflow.rolled_back`, `workflow.rejected`.

## Audit (`src/engine/audit/`)

Only this module writes `AuditEvent`, and it only inserts. Each event stores the previous event's hash (SHA-256 over the canonical content), so `verifyAuditChain` detects an edited or removed event in the middle of a trail. The audit page shows every event with its before/after state diff and the chain status.

Recorded per workflow: `intent.interpreted`, `plan.created`, `permission.decided`, `approval.requested/approved/rejected`, `workflow.started`, `step.started/retrying/verified/failed`, `workflow.replanned`, `rollback.started`, `step.rolled_back`, `workflow.completed/failed`. Denied requests are saved too.

## Data model (the Prisma contract, `contract.prisma`)

Commerce: `User`, `Product`, `Order`, `OrderItem`, `Payment`, `GatewayLog`, `Report`. Engine: `Workflow` (the whole workflow document is stored in the `plan` JSON column), `Approval`, `AuditEvent`, `Setting`. Amounts are integers in paise.

## UI

`use-workflow-store.ts` (zustand) holds the panel state. Server events go through the pure reducer in `workflow-reducer.ts`; the same view is rebuilt from the saved workflow after a reload. On `step.ui` the browser navigates, and after data-changing steps the open page refreshes.

## Decisions and trade-offs

| Decision                                   | Why                                                                       | Cost                                            |
| ------------------------------------------ | ------------------------------------------------------------------------- | ----------------------------------------------- |
| BFS planner instead of LLM planning        | deterministic, shortest, testable                                         | every capability needs declared pre and effects |
| Workflow stored in an existing JSON column | no schema change between sections                                         | no SQL queries on steps                         |
| URL as app state                           | the engine can drive the app with real navigations, filters are shareable | state shapes are limited to what a URL can hold |
| No retry for mutations                     | a timeout does not prove nothing happened                                 | a flaky refund fails instead of retrying        |
| Roles from a cookie                        | the hackathon needs permission demos, not auth                            | not secure, hence `DEMO_MODE`                   |

## Not done

Real authentication, a browser acknowledgement for navigation steps, a shared rate limiter, an anchored audit head (to detect removal of the newest events), more capabilities beyond the commerce demo.
