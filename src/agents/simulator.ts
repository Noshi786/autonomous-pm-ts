import { BaseAgent } from "./base.js";
import { addDays } from "../services/calendar.js";
import type { PMState } from "../graph/state.js";

/** Demo-only: injects fake status updates so Monitor/Risk have something to flag. */
export class ProgressSimulatorAgent extends BaseAgent {
  readonly name = "progress_simulator";
  async run(state: PMState) {
    const pid = state.project_id;
    const project = await this.tools.getProject(pid);
    const asOf = state.as_of || addDays(project.start_date, state.simulate_days ?? 21);
    const s = await this.tools.simulateProgress(pid, asOf, state.seed ?? 7);
    return { as_of: asOf, trace: [await this.log(pid, `Simulated progress as of ${asOf}: ${s.completed} done, ${s.in_progress} in progress, ${s.delayed.length} delayed, ${s.blocked.length} blocked`)] };
  }
}
