import { BaseAgent } from "./base.js";
import type { PMState } from "../graph/state.js";

/** Replanner: rebalances load and re-baselines remaining work when risks exceed the threshold. */
export class RecoveryAgent extends BaseAgent {
  readonly name = "recovery";
  async run(state: PMState) {
    const pid = state.project_id;
    const res = await this.tools.recover(pid, state.as_of);
    const action = `Rebalanced ${res.tasks_moved} tasks and re-scheduled remaining work from ${state.as_of}; new finish ${res.project_end} (deadline ${res.deadline}, fits=${res.fits_deadline})`;
    return { recovery_attempts: (state.recovery_attempts ?? 0) + 1, recovery_actions: [action], risks_history: state.risks ?? [], trace: [await this.log(pid, action)] };
  }
}
