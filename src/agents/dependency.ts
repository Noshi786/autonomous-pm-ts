import { BaseAgent } from "./base.js";
import { DependencyPlan } from "./schemas.js";
import type { PMState } from "../graph/state.js";

const SYSTEM = `You are the Task Dependency agent. Decide which tasks must FINISH before another can START
(finish-to-start only). Rules: only real technical/logical dependencies (design before implementation,
API before integration, build before testing, testing before release); avoid redundant edges and
never create cycles; independent work should stay parallel. Use the given task keys.`;

export class DependencyAgent extends BaseAgent {
  readonly name = "dependency";
  async run(state: PMState) {
    const pid = state.project_id;
    const tasks = (await this.tools.listTasks(pid)).map((t) => ({ key: t.ref_key, title: t.title, role_required: t.role_required, milestone: t.milestone }));
    const plan = await this.llm.structured(SYSTEM, "Identify task dependencies.", DependencyPlan, { tasks }, { agent: this.name, projectId: pid });
    const res = await this.tools.addDependencies(pid, plan.dependencies.map((d) => [d.task_key, d.depends_on_key]));
    const msg = await this.log(pid, `Proposed ${plan.dependencies.length} dependencies, accepted ${res.added}, rejected ${res.rejected.length} (cycles/unknown keys)`);
    for (const r of res.rejected) await this.log(pid, `Rejected ${r.task} -> ${r.depends_on}: ${r.reason}`);
    return { trace: [msg] };
  }
}
