import { BaseAgent } from "./base.js";
import { AllocationPlan } from "./schemas.js";
import type { PMState } from "../graph/state.js";

const SYSTEM = `You are the Resource Allocator agent. Assign every task to exactly one team member.
Rules: match task.role_required to the member's role and skills; spread hours evenly between members of the
same role; never exceed a member's capacity; use exact member names. You may call get_workload to check current load.`;

export class AllocatorAgent extends BaseAgent {
  readonly name = "allocator";
  async run(state: PMState) {
    const pid = state.project_id;
    const tasks = (await this.tools.listTasks(pid)).map((t) => ({ key: t.ref_key, title: t.title, role_required: t.role_required, hours: t.estimated_hours }));
    const wl = await this.tools.getWorkload(pid);
    const members = (await this.tools.listMembers(pid)).map((m, i) => ({ name: m.name, role: m.role, skills: m.skills, capacity_hours: wl[i].capacity_hours }));
    const plan = await this.llm.structured(SYSTEM, "Assign tasks to members.", AllocationPlan, { tasks, members },
      { agent: this.name, projectId: pid, tools: ["get_workload"] });
    const r1 = await this.tools.assignByNames(pid, plan.assignments.map((a) => [a.task_key, a.member_name]));
    const r2 = await this.tools.autoAssign(pid); // deterministic safety net for anything the LLM missed
    const r3 = await this.tools.rebalance(pid); // deterministic load levelling
    return { trace: [await this.log(pid, `LLM assigned ${r1.assigned}, auto-assigned ${r2.auto_assigned}, rebalanced ${r3.moves} tasks`)] };
  }
}
