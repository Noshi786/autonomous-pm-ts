# Autonomous Project Management System: TypeScript edition (Phase 1)

Same system as the Python version, ported to **TypeScript**: **LangGraph.js + Agents SDK + Gemini/OpenAI + React dashboard + SQLite**.
Given a project brief, a team of agents creates tasks, assigns owners, finds dependencies, schedules dates, computes the
critical path, tracks progress, flags delays and writes stakeholder reports. The local dashboard lets you manage that work.

## 1. Setup (Node 20+)
```bash
npm install
cp .env.example .env        # Windows: copy .env.example .env
# edit .env and set GEMINI_API_KEY (or select OpenAI with LLM_PROVIDER=openai)
```

### `.env` reference
| Variable | Required | Default | Meaning |
|---|---|---|---|
| `LLM_PROVIDER` | No | `gemini` in `.env.example` | `gemini` or `openai` |
| `GEMINI_API_KEY` | For Gemini real runs | - | Your Google AI Studio API key |
| `GEMINI_MODEL` | No | `gemini-3.5-flash-lite` | Gemini model ID |
| `GEMINI_BASE_URL` | No | Gemini OpenAI-compatible endpoint | Gemini API base URL |
| `OPENAI_API_KEY` | For OpenAI real runs | - | Your OpenAI key |
| `OPENAI_MODEL` | No | `gpt-4o-mini` | OpenAI model ID |
| `OPENAI_BASE_URL` | No | empty | Only for Azure / proxy / compatible servers |
| `OPENAI_MAX_RETRIES` | No | 3 | Retries on API failure or invalid output |
| `DB_PATH` | No | `data/pm.db` | SQLite file |
| `REPORTS_DIR` | No | `reports` | Where Markdown reports are written |
| `DEFAULT_HOURS_PER_WEEK` | No | 30 | Productive hours per person per week |
| `MAX_PLAN_ATTEMPTS` | No | 3 | Validator -> planner replan loop limit |
| `MAX_RECOVERY_ATTEMPTS` | No | 1 | Risk -> recovery loop limit |
| `RISK_REPLAN_THRESHOLD` | No | 3 | High/critical risks that trigger recovery |
| `LLM_BACKEND` | No | `agents` | `agents` = OpenAI Agents SDK, `openai` = plain structured outputs |
| `USE_SERVER_CONVERSATIONS` | No | `false` | `true` = OpenAI Conversations API (OpenAI provider only); otherwise SQLite |
| `AGENTS_MAX_TURNS` | No | 8 | Max model/tool turns per agent run |
| `TRACING_ENABLED` | No | `true` | Enable local console trace output |

## 2. Run
```bash
# Offline demo, no API key (mock LLM)
npm start -- run --brief-file briefs/recruitment.txt --simulate --mock

# Offline, but through the REAL OpenAI Agents SDK (tools, guardrails, sessions, handoffs) with a fake model
npm start -- run --brief-file briefs/recruitment.txt --simulate --mock-sdk

# Real run with OpenAI
npm start -- run --brief-file briefs/recruitment.txt --simulate
npm start -- run --brief-file briefs/mobile_app.txt --simulate
npm start -- run --brief "Build X in 8 weeks with 3 engineers..." --plan-only

# Gemini: set LLM_PROVIDER=gemini and GEMINI_API_KEY in .env
npm start -- run --brief-file briefs/recruitment.txt --plan-only

# Saved project
npm start -- show --project-id 1
npm start -- update --task-id 3 --percent 60 --hours 8 --note "API done"
npm start -- monitor --project-id 1 --as-of 2026-12-15
```
`--simulate` injects fake progress and delays so Monitor, Risk and Recovery have something to flag.
`--mock-overplan` (with `--mock`) shows the validator -> planner replan loop.
Gemini receives planning/workload data directly in context; optional read-only function tools are disabled for Gemini
to avoid repeated tool calls with the OpenAI-compatible endpoint. If Gemini returns HTTP 429, wait for the provider's
quota reset before running again.

## 3. Web dashboard
Run the API and React development server together:
```bash
npm run dev
# Open http://127.0.0.1:5173
```
The dashboard loads saved SQLite projects and separates work into **Overview**, **Tasks**, **Team**, **Recruitment**, and **Reports**.
Choose **New project** to give Gemini a brief and create a project plan; this plans the work but does not generate
application source code. Update task progress manually from **Tasks**, then download a Markdown report from **Reports**.
The Tasks page also shows the dependency graph: arrows run from prerequisite tasks to dependent tasks, with critical-path
tasks highlighted.
For a production build, run `npm run build` then `npm run serve:web` and open `http://127.0.0.1:3001`.

### Recruitment workflow
Choose a saved project, open **Recruitment**, and save a real job title and description. Select **Analyze job requirements**
to extract required/preferred skills and responsibilities. Add candidates by pasting resume text or loading a plain-text
`.txt` file (PDF/DOCX are not supported). After analyzing the job, add a candidate and choose **Analyze & assess** to
generate an evidence-based skill profile, role match, interview questions, and evaluation report. Mark the assessment as
human reviewed after checking it; this is decision support only and never an automatic accept/reject decision.

Job descriptions and resume text are stored in the local SQLite database at `DB_PATH`. The UI sends text to the configured
AI provider only after you check the authorization/processing consent and explicitly start job or candidate analysis.
Delete a candidate or job from the Recruitment page to remove its locally stored data; deleting a job also deletes its
candidates and assessments. Use authorized candidate data and follow your organization's retention requirements.

## 4. Tests and typecheck (no LLM, no API key)
```bash
npm test            # services, recruitment, graph and Agents SDK path (fake model)
npm run typecheck
```

## 5. Architecture
```
agent  ->  tool  ->  service  ->  repository  ->  SQLite
(LLM)     (PMTools)  (business    (CRUD only)
                      logic)
```
| Layer | Folder | Rule |
|---|---|---|
| Agents | `src/agents/` | Prompts + orchestration only |
| Graph | `src/graph/` | LangGraph state, nodes, conditional edges (supervisor routing) |
| Tools | `src/tools/pmTools.ts` | Thin JSON-friendly wrappers; the only thing agents call |
| Services | `src/services/` | **All business logic**; no LLM, no LangGraph |
| Repositories | `src/repositories/` | SQLite CRUD only |
| Models | `src/models/` | Domain types (field names match DB columns) |
| LLM | `src/llm/` | OpenAI wrapper (Zod structured outputs + retries) and offline mock |
| Container | `src/container.ts` | `buildServices()`; shared by CLI and API |
| Web | `web/src/` | Responsive React project dashboard |
| API | `src/apiServer.ts` | Local API for project, task updates and reports |
| Recruitment | `src/agents/recruitment.ts`, `src/services/recruitmentService.ts`, `src/repositories/recruitmentRepo.ts` | Explicit job/resume analysis workflow; SQLite business logic stays outside the agent |

Services run in a plain script with no LLM:
```ts
import { loadSettings } from "./src/config";
import { buildServices } from "./src/container";
const svc = buildServices(loadSettings());
svc.tasks.createTask(1, { title: "Design DB", estimated_hours: 12, role_required: "Backend" });
```

See **docs/AGENTS.md** for the 11 agents, their responsibilities and the graph flow.

## 6. OpenAI Agents SDK concepts used (where to find them)
The video series teaches the OpenAI Agents SDK for TypeScript (`@openai/agents`). Each concept is used for a real purpose here:

| Concept | What it means | Where in this project |
|---|---|---|
| **Agent** | LLM + instructions + (tools, guardrails, handoffs, output type) | `src/llm/agentsSdk.ts` builds an `Agent` for every agent call |
| **run()** | Runs an agent until it produces a final answer | `run(agent, input, { context, session })` in `agentsSdk.ts` |
| **Instructions** | The system prompt of an agent | `SYSTEM` constant at the top of each file in `src/agents/` |
| **Structured output (`outputType`)** | Final answer must match a Zod schema | `src/agents/schemas.ts` |
| **Tools (`tool()`)** | Functions the model can call | `src/sdk/tools.ts`: wrappers over `PMTools` (agent -> tool -> service -> SQLite) |
| **Context** | App data passed to tools/guardrails, never sent to the model | `src/sdk/context.ts` (`PMContext`: tools, project id, as-of date, brief) |
| **Input guardrail** | Validate user input in parallel with the agent | `brief_quality` in `src/sdk/guardrails.ts` (blocks meaningless briefs) |
| **Output guardrail** | Validate the agent's final answer | `plan_sanity` (rejects 0-hour or duplicate tasks; the agent retries) |
| **Handoffs** | One agent passes the conversation to a specialist | Monitor -> `escalation_analyst` when SPI < 0.8 (`src/sdk/specialists.ts`) |
| **Sessions / threads** | Conversation memory across runs | `SqliteSession` (`src/sdk/sqliteSession.ts`, table `session_items`); or OpenAI **Conversations API** with `USE_SERVER_CONVERSATIONS=true` |
| **Tracing** | Records every run for debugging | Console span exporter, controlled by `TRACING_ENABLED` |
| **Custom model** | Plug in any `Model` implementation | `src/llm/fakeModel.ts`: offline model used by `--mock-sdk` and tests |

Agents declare what they need (`tools`, `guardrails`, `session`, `handoffs`) in a small options object. The backend decides how to
provide it, so agents stay independent of the SDK. The plain `openai` backend and the mock simply ignore these options.

Note: this list follows the SDK's official concepts and the video description (context, tools, agents, conversations,
sessions, guardrails). It was not checked against the video's full transcript.

## 7. How SQLite is connected
- Driver: `better-sqlite3` (synchronous, no server, no install, no password). `src/repositories/db.ts` is the ONLY file that opens the database.
- `new Db(settings.dbPath)` opens `data/pm.db`. The file and all tables are created automatically on first run (`CREATE TABLE IF NOT EXISTS`).
- Repositories (`src/repositories/repos.ts`) run SQL. Services call repositories. Tools call services. Agents call tools.
- Change the file location with `DB_PATH` in `.env`. Use `:memory:` for throw-away test databases.
- View the data: VS Code extension **SQLite Viewer**, the app **DB Browser for SQLite**, or `sqlite3 data/pm.db` then `.tables` and `SELECT * FROM tasks;`.

Tables: `projects`, `members`, `tasks`, `dependencies`, `progress_updates`, `risks`, `agent_logs`, `session_items`,
`recruitment_jobs`, and `recruitment_candidates`.

## 8. Python vs TypeScript notes
- Same layers, same agents, same graph, same SQLite schema and JSON field names.
- Pydantic -> Zod (`zodResponseFormat` gives OpenAI Structured Outputs); `TypedDict` state -> LangGraph `Annotation`.
- Dates are ISO strings (`YYYY-MM-DD`) handled in UTC, so no timezone bugs.
- Services are synchronous (better-sqlite3); only LLM calls are async.

## 9. Limitations / Phase 2 ideas
- Recovery re-baselines planned dates; a separate baseline vs forecast would be better.
- Mon-Fri calendar only (no holidays/leave).
- Phase 2: expose the local API more broadly as an authenticated remote service or MCP server.
