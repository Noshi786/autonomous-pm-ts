import { BaseAgent } from "./base.js";
import { PlanOutput } from "./schemas.js";
import type { PMState } from "../graph/state.js";

export const PLANNER_INSTRUCTIONS = `You are the Project Planner agent. Break the project into milestones and concrete tasks.
Rules:
- Each task is 4-60 hours of effort, has a unique key (T1, T2, ...), a milestone, a priority and ONE required role.
- role_required MUST exactly equal one of the team roles provided.
- Map every project.deliverables item explicitly to at least one task title or description; repeat its exact wording.
- Give each deliverable a specific implementation task. Do not hide distinct deliverables inside vague umbrella tasks such as "modules", "generators" or "frontend implementation".
- Make task descriptions testable: state the concrete output and how completion will be verified.
- Include separate user-facing workflow tasks where the brief requires a UI, plus testing, integration and release work.
- Be realistic: total hours must stay at or below 75% of the team's total capacity and each role's hours below
  75% of that role's capacity (capacity numbers are given). Leave room for sequential dependencies.
- If FEEDBACK from the validator is provided, the previous plan failed: fix exactly those problems
  (typically by reducing/merging scope for the overloaded roles).
- You may call get_capacity_summary to re-check capacity. If earlier attempts appear in the conversation, do not repeat their mistakes.`;

export class PlannerAgent extends BaseAgent {
  readonly name = "planner";
  async run(state: PMState) {
    const pid = state.project_id, attempt = state.plan_attempts ?? 0;
    const cap = await this.tools.getCapacitySummary(pid);
    const feedback = (state.issues ?? []).filter((i) => i.severity === "error").map((i) => i.message);
    const p = await this.tools.getProject(pid);
    const ctx = { project: { name: p.name, goal: p.goal, deliverables: p.deliverables, constraints: p.constraints, start_date: p.start_date, deadline: p.deadline },
      roles: cap.roles, members: cap.members, total_capacity_hours: cap.total_capacity_hours, feedback, attempt };
    const plan = await this.llm.structured(PLANNER_INSTRUCTIONS, "Create the task plan.", PlanOutput, ctx,
      { agent: this.name, projectId: pid, tools: ["get_capacity_summary"], outputGuardrails: ["plan_sanity"], session: "planner" });
    const res = await this.tools.replacePlanTasks(pid, plan.tasks);
    const msg = await this.log(pid, `Attempt ${attempt + 1}: created ${res.created} tasks in ${plan.milestones.length} milestones` +
      (feedback.length ? ` (addressing ${feedback.length} validator issues)` : ""));
    return { plan_attempts: attempt + 1, issues: [], trace: [msg] };
  }
}
