/** Workload, role matching, assignment and rebalancing. Deterministic. */
import type { Member, Task } from "../models/schemas.js";
import type { MemberRepo, ProjectRepo, TaskRepo } from "../repositories/repos.js";
import { countWorkdays, maxDate } from "./calendar.js";
import { NotFoundError } from "./errors.js";

const STOP = new Set(["developer", "engineer", "dev", "senior", "junior", "lead", "and", "the", "a", "specialist"]);
const tokens = (role: string) =>
  new Set(role.toLowerCase().replace(/[/-]/g, " ").split(/\s+/).filter((w) => w && !STOP.has(w)));

export function rolesMatch(a: string, b: string): boolean {
  a = (a ?? "").trim().toLowerCase();
  b = (b ?? "").trim().toLowerCase();
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const tb = tokens(b);
  return [...tokens(a)].some((t) => tb.has(t));
}

export interface WorkloadRow {
  member_id: number; name: string; role: string; task_count: number;
  assigned_hours: number; capacity_hours: number; utilization_pct: number;
}
export interface RemainingRow {
  member_id: number; name: string; remaining_hours: number; remaining_capacity_hours: number; utilization_pct: number;
}
const r1 = (n: number) => Math.round(n * 10) / 10;

export class ResourceService {
  constructor(private projects: ProjectRepo, private members: MemberRepo, private tasks: TaskRepo) {}

  hoursPerDay = (m: Member) => m.hours_per_week / 5;

  async findCandidates(projectId: number, role: string): Promise<Member[]> {
    return (await this.members.listByProject(projectId)).filter((m) => rolesMatch(m.role, role));
  }

  async assignTask(taskId: number, memberId: number): Promise<Task> {
    if (!await this.members.get(memberId)) throw new NotFoundError(`Member ${memberId} not found`);
    await this.tasks.update(taskId, { assignee_id: memberId });
    return (await this.tasks.get(taskId))!;
  }

  async workload(projectId: number): Promise<WorkloadRow[]> {
    const p = (await this.projects.get(projectId))!;
    const window = countWorkdays(p.start_date, p.deadline);
    const tasks = await this.tasks.listByProject(projectId);
    return (await this.members.listByProject(projectId)).map((m) => {
      const mine = tasks.filter((t) => t.assignee_id === m.id);
      const assigned = mine.reduce((s, t) => s + t.estimated_hours, 0);
      const cap = window * this.hoursPerDay(m);
      return { member_id: m.id, name: m.name, role: m.role, task_count: mine.length, assigned_hours: r1(assigned),
               capacity_hours: r1(cap), utilization_pct: cap ? r1((assigned / cap) * 100) : 0 };
    });
  }

  async remainingWorkload(projectId: number, asOf: string): Promise<RemainingRow[]> {
    const p = (await this.projects.get(projectId))!;
    const capDays = countWorkdays(maxDate(asOf, p.start_date), p.deadline);
    const tasks = await this.tasks.listByProject(projectId);
    return (await this.members.listByProject(projectId)).map((m) => {
      const rem = tasks.filter((t) => t.assignee_id === m.id && t.status !== "done")
        .reduce((s, t) => s + t.estimated_hours * (1 - t.percent_complete / 100), 0);
      const cap = capDays * this.hoursPerDay(m);
      const util = cap > 0 ? (rem / cap) * 100 : rem > 0 ? 999 : 0;
      return { member_id: m.id, name: m.name, remaining_hours: r1(rem), remaining_capacity_hours: r1(cap), utilization_pct: r1(util) };
    });
  }

  /** Give every unassigned task to the least-loaded matching member. Returns count assigned. */
  async autoAssignUnassigned(projectId: number): Promise<number> {
    const members = await this.members.listByProject(projectId);
    if (!members.length) return 0;
    const tasks = await this.tasks.listByProject(projectId);
    const load = new Map(members.map((m) => [m.id, tasks.filter((t) => t.assignee_id === m.id).reduce((s, t) => s + t.estimated_hours, 0)]));
    let n = 0;
    for (const t of tasks.filter((x) => x.assignee_id === null).sort((a, b) => b.estimated_hours - a.estimated_hours)) {
      const matching = members.filter((m) => rolesMatch(m.role, t.role_required));
      const pool = matching.length ? matching : members;
      const best = pool.reduce((a, b) => (load.get(a.id)! / this.hoursPerDay(a) <= load.get(b.id)! / this.hoursPerDay(b) ? a : b));
      await this.tasks.update(t.id, { assignee_id: best.id });
      load.set(best.id, load.get(best.id)! + t.estimated_hours);
      n++;
    }
    return n;
  }

  /** Move not-started tasks from over-utilised members to under-utilised same-role members. */
  async rebalance(projectId: number): Promise<number> {
    let moves = 0;
    for (let i = 0; i < 50; i++) {
      const wl = new Map((await this.workload(projectId)).map((w) => [w.member_id, w]));
      const members = new Map((await this.members.listByProject(projectId)).map((m) => [m.id, m]));
      const tasks = await this.tasks.listByProject(projectId);
      let moved = false;
      for (const [mid, w] of [...wl].sort((a, b) => b[1].utilization_pct - a[1].utilization_pct)) {
        if (w.utilization_pct <= 100) break;
        const movable = tasks.filter((t) => t.assignee_id === mid && t.status === "todo")
          .sort((a, b) => a.estimated_hours - b.estimated_hours);
        for (const t of movable) {
          const alts = [...members.values()].filter((a) => a.id !== mid && rolesMatch(a.role, t.role_required || members.get(mid)!.role));
          if (!alts.length) continue;
          const alt = alts.reduce((a, b) => (wl.get(a.id)!.utilization_pct <= wl.get(b.id)!.utilization_pct ? a : b));
          const cap = wl.get(alt.id)!.capacity_hours || 1;
          const after = ((wl.get(alt.id)!.assigned_hours + t.estimated_hours) / cap) * 100;
          if (after < w.utilization_pct) {
            await this.tasks.update(t.id, { assignee_id: alt.id });
            moves++;
            moved = true;
            break;
          }
        }
        if (moved) break;
      }
      if (!moved) break;
    }
    return moves;
  }
}
