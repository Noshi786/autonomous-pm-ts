import { BaseAgent } from "./base.js";
import { ProgressInsight } from "./schemas.js";
import { today } from "../services/calendar.js";
import type { PMState } from "../graph/state.js";

const SYSTEM = `You are the Progress Monitor agent. You receive computed planned-vs-actual metrics (do not recompute
them). Summarise progress in 2-3 sentences and list the specific concerns (tasks/milestones falling behind).
If the schedule performance index (SPI) is below 0.8, hand off to the escalation_analyst.`;

export class MonitorAgent extends BaseAgent {
  readonly name = "monitor";
  async run(state: PMState) {
    const pid = state.project_id;
    const asOf = state.as_of || today();
    const prog = await this.tools.getProgress(pid, asOf);
    const slim = { as_of: prog.as_of, planned_pct: prog.planned_pct, actual_pct: prog.actual_pct, spi: prog.spi, status_counts: prog.status_counts,
      milestones: prog.milestones, tasks: prog.tasks.filter((t) => Math.abs(t.variance_pct) >= 10 || t.status !== "todo") };
    const insight = await this.llm.structured(SYSTEM, "Interpret the progress metrics.", ProgressInsight, { progress: slim },
      { agent: this.name, projectId: pid, asOf, handoffs: ["escalation_analyst"], session: "monitor" });
    const msg = await this.log(pid, `As of ${asOf}: planned ${prog.planned_pct}%, actual ${prog.actual_pct}%, SPI ${prog.spi}`);
    return { as_of: asOf, progress: prog, insight, trace: [msg] };
  }
}
