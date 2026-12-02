import { BaseAgent } from "./base.js";
import { ReportNarrative } from "./schemas.js";
import { today } from "../services/calendar.js";
import type { PMState } from "../graph/state.js";

const SYSTEM = `You are the Reporting agent writing for project stakeholders. Using ONLY the data provided, write:
an executive summary (3-4 sentences), achievements, key concerns, recommendations and next steps.
Be specific (names, dates, percentages), honest about delays, and concise.
If earlier reports appear in the conversation, mention what changed since the last one.`;

export class ReporterAgent extends BaseAgent {
  readonly name = "reporter";
  async run(state: PMState) {
    const pid = state.project_id;
    const asOf = state.as_of || today();
    const data = await this.tools.buildReportData(pid, asOf);
    const g = data.progress;
    const slim = { health: data.health, project: { name: data.project.name, goal: data.project.goal, deadline: data.project.deadline },
      progress: { planned_pct: g.planned_pct, actual_pct: g.actual_pct, spi: g.spi, status_counts: g.status_counts, milestones: g.milestones },
      risks: data.risks, workload: data.workload, critical_path: data.critical_path, recovery_actions: state.recovery_actions ?? [] };
    const narrative = await this.llm.structured(SYSTEM, "Write the stakeholder report narrative.", ReportNarrative, { report: slim },
      { agent: this.name, projectId: pid, session: "reporter" });
    const out = this.tools.renderAndSaveReport(data, narrative, state.recovery_actions ?? [], state.risks_history ?? []);
    return { report_path: out.path, report_markdown: out.markdown, trace: [await this.log(pid, `Report written to ${out.path} (health ${data.health})`)] };
  }
}
