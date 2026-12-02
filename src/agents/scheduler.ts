import { BaseAgent } from "./base.js";
import type { PMState } from "../graph/state.js";

/** Deterministic agent (no LLM): dates are computed, not guessed. */
export class SchedulerAgent extends BaseAgent {
  readonly name = "scheduler";
  async run(state: PMState) {
    const pid = state.project_id;
    const s = await this.tools.schedule(pid);
    const cp = await this.tools.computeCriticalPath(pid);
    return { trace: [await this.log(pid, `Scheduled ${s.tasks_scheduled} tasks, finish ${s.project_end} (deadline ${s.deadline}, fits=${s.fits_deadline}); critical path ${cp.duration_workdays} workdays over ${cp.titles.length} tasks`)] };
  }
}
