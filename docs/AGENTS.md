# Agents and their responsibilities

The core project-management pipeline has **11 agents**. Each agent is thin: it builds a prompt (if it uses an LLM), calls the OpenAI SDK
with a **Pydantic structured-output schema**, then calls **tools** (`src/tools/pmTools.ts`). It never touches
SQLite or business rules directly.

| # | Agent | Type | Responsibility | Inputs -> Outputs | Tools / services used |
|---|---|---|---|---|---|
| 1 | **Brief Analyzer** | LLM | Parses the free-text brief into goal, duration (weeks), deliverables, constraints and one entry per team member. Creates the project and team. | brief -> `project_id`, analysis | `create_project`, `add_team_member` |
| 2 | **Project Planner** | LLM | Breaks the project into milestones and tasks with role, priority and effort estimates. Each brief deliverable must be explicitly named in a specific task; avoid vague umbrella tasks. On a replan, receives the validator's feedback and fixes it. | project, capacity, feedback -> tasks | `get_capacity_summary`, `replace_plan_tasks` |
| 3 | **Resource Allocator** | LLM + deterministic | LLM proposes who does what (role + skills). Code then assigns anything missed and rebalances overloaded members. | tasks, members -> assignees | `assign_by_names`, `auto_assign`, `rebalance` |
| 4 | **Task Dependency** | LLM + deterministic | LLM proposes finish-to-start dependencies. `dependencyService` rejects self-links and anything that would create a cycle. | tasks -> dependency edges | `add_dependencies` |
| 5 | **Scheduler / Estimator** | Deterministic | Converts effort + dependencies + assignees into working-day start/end dates (resource-levelled list scheduling), and computes the **critical path** (CPM). | tasks, deps -> dates, `is_critical` | `schedule`, `compute_critical_path` |
| 6 | **Validator / Reviewer** | Deterministic | Checks that every project deliverable is named in a task title or description, as well as plan realism: unassigned tasks, overloaded people, finish after deadline, cycles, and oversized tasks. Its verdict drives the **replan loop**. | plan -> `plan_valid`, issues | `validate_plan` |
| 7 | **Progress Simulator** | Deterministic (demo only) | Fabricates status updates (done / partial / delayed / blocked) so monitoring has something to flag. Replace with real updates in production. | plan -> progress rows | `simulate_progress` |
| 8 | **Progress Monitor** | LLM + deterministic | Computes planned vs actual % (hours-weighted), SPI and milestone progress in code; the LLM summarises and points out concerns. | as_of -> progress, insight | `get_progress` |
| 9 | **Risk & Delay** | LLM + deterministic | Rules flag overdue tasks, behind-schedule work, blocked tasks, overloaded members, projected deadline miss, low SPI, and critical-path slips. The LLM writes a mitigation per risk. | progress -> risks | `detect_risks`, `set_risk_recommendations` |
| 10 | **Recovery (Replanner)** | Deterministic | When high/critical risks reach a threshold: rebalances load and re-baselines the remaining work from today, then loops back to monitoring. | risks -> new schedule | `recover` |
| 11 | **Reporting** | LLM + deterministic | Builds the report data in code (health RAG, progress, workload, critical path, risks); the LLM writes the executive summary, concerns, recommendations and next steps; a template renders Markdown. | everything -> report `.md` | `build_report_data`, `render_and_save_report` |

**Supervisor / Orchestrator**: implemented as the LangGraph conditional edges in `src/graph/routing.ts`
(`route_start`, `route_after_validation`, `route_after_risk`). It decides: replan, simulate/monitor, recover, or report.

## Why a mix of LLM and deterministic agents?
The LLM is used where judgement and language matter (understanding a brief, decomposing work, proposing dependencies,
explaining risks). Anything that must be **correct and repeatable** (dates, cycles, critical path, utilisation, delays)
is plain code, so the LLM cannot hallucinate a schedule. The LLM *proposes*; services *validate and persist*.

## Graph flow
```
START -> brief_analyzer -> planner -> allocator -> dependency -> scheduler -> validator
validator --(invalid and attempts < MAX_PLAN_ATTEMPTS)--> planner            (replan loop)
validator --(plan_only)--> reporter
validator --(simulate)--> simulate_progress -> monitor     |  --(else)--> monitor
monitor -> risk
risk --(>= RISK_REPLAN_THRESHOLD high/critical and recovery left)--> recovery -> monitor
risk --(else)--> reporter -> END
START --(mode=monitor and project_id given)--> monitor      (re-monitor a saved project)
```

## Integrated recruitment workflow

The dashboard also provides a separate, project-scoped recruitment workflow; it does not replace or specialize the generic
project planner. The **Job Description Analyzer** extracts role requirements, and the **Candidate Assessment** extracts
resume skills and evidence, compares them with the saved job analysis, and prepares interview questions and an evaluation
report. Both use structured Zod output through `src/agents/recruitment.ts`.

The user explicitly starts each AI analysis after confirming authorization. Job descriptions and resume text are stored
in SQLite by `RecruitmentService` and `RecruitmentRepo`; API list responses omit raw resume text. Candidate assessments
are advisory and require human review. The dashboard supports pasted text and `.txt` files; PDF/DOCX parsing is not
implemented. Deleting a candidate removes its resume and assessment; deleting a job cascades to its candidates.
These operations are exposed through the local API and are independent of the LangGraph planning run.

## Agents SDK capabilities per agent (TypeScript edition)
| Agent | Tools | Guardrails | Memory (session) | Handoff |
|---|---|---|---|---|
| Brief Analyzer | - | input: `brief_quality` | - | - |
| Planner | `get_capacity_summary` | output: `plan_sanity` | `planner` thread (remembers failed attempts) | - |
| Resource Allocator | `get_workload` | - | - | - |
| Dependency | - | - | - | - |
| Progress Monitor | - | - | `monitor` thread | -> `escalation_analyst` when SPI < 0.8 |
| Risk & Delay | - | - | - | - |
| Reporting | - | - | `reporter` thread (can say what changed since the last report) | - |
