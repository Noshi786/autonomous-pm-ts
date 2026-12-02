import { BaseAgent } from "./base.js";
import type { PMState } from "../graph/state.js";

/** Plan reviewer. Realism rules live in validationService; this agent routes on the verdict. */
export class ValidatorAgent extends BaseAgent {
  readonly name = "validator";
  async run(state: PMState) {
    const pid = state.project_id;
    const v = await this.tools.validatePlan(pid);
    const errs = v.issues.filter((i) => i.severity === "error");
    const msg = await this.log(pid, `Plan ${v.valid ? "VALID" : "INVALID"}: ${errs.length} errors, ${v.issues.length - errs.length} warnings; metrics=${JSON.stringify(v.metrics)}`);
    for (const i of v.issues) await this.log(pid, `[${i.severity}] ${i.code}: ${i.message}`);
    return { plan_valid: v.valid, issues: v.issues, trace: [msg] };
  }
}
