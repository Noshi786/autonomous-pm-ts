import { BaseAgent } from "./base.js";
import { BriefAnalysis } from "./schemas.js";
import type { PMState } from "../graph/state.js";

const SYSTEM = `You are the Brief Analyzer agent of a project-management system.
Read a free-text project brief and extract structured facts. Rules:
- Convert any timeline (weeks, months, dates) into duration_weeks.
- Create ONE team entry per individual person (e.g. 'two backend developers' -> two entries).
- Use roles exactly as the brief implies; never invent roles unless no team is given. If no team is given,
  propose a minimal sensible team and record that as a constraint.
- List concrete deliverables and any constraints/assumptions. Do not plan tasks here.`;

export class BriefAnalyzerAgent extends BaseAgent {
  readonly name = "brief_analyzer";
  async run(state: PMState) {
    const a = await this.llm.structured(SYSTEM, "Analyze this project brief.", BriefAnalysis, { brief: state.brief },
      { agent: this.name, brief: state.brief, inputGuardrails: ["brief_quality"] });
    const p = await this.tools.createProject({ name: a.project_name, goal: a.goal, duration_weeks: a.duration_weeks, brief: state.brief,
      deliverables: a.deliverables, constraints: a.constraints, start_date: state.start_date });
    for (const m of a.team) await this.tools.addTeamMember(p.id, m.name, m.role, m.skills, m.hours_per_week);
    const msg = await this.log(p.id, `Created project #${p.id} '${p.name}' (${p.start_date} -> ${p.deadline}) with ${a.team.length} members`);
    return { project_id: p.id, analysis: a as Record<string, unknown>, plan_attempts: 0, recovery_attempts: 0, trace: [msg] };
  }
}
