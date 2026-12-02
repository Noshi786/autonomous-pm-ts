/** Progress updates and planned-vs-actual computation. */
import type { ISODate, Task, TaskStatus } from "../models/schemas.js";
import type { ProgressRepo, TaskRepo } from "../repositories/repos.js";
import { addDays, countWorkdays, today } from "./calendar.js";
import { ValidationError } from "./errors.js";
import type { TaskService } from "./taskService.js";

const STATUSES: TaskStatus[] = ["todo", "in_progress", "done", "blocked"];
const r1 = (n: number) => Math.round(n * 10) / 10;

export interface ProgressSummary {
  as_of: ISODate; planned_pct: number; actual_pct: number; spi: number;
  status_counts: Record<string, number>;
  tasks: Array<{ task_id: number; title: string; status: string; planned_pct: number; actual_pct: number; variance_pct: number; is_critical: boolean }>;
  milestones: Record<string, { progress_pct: number; planned_pct: number }>;
}

export class ProgressService {
  constructor(private tasks: TaskRepo, private taskService: TaskService, private progress: ProgressRepo) {}

  async recordUpdate(taskId: number, u: { percent_complete?: number | null; status?: TaskStatus | null; hours_spent?: number; note?: string; update_date?: ISODate | null } = {}): Promise<Task> {
    const t = await this.taskService.getTask(taskId);
    let pct = u.percent_complete ?? t.percent_complete;
    if (pct < 0 || pct > 100) throw new ValidationError("percent_complete must be between 0 and 100");
    let st: TaskStatus = u.status ?? t.status;
    if (!STATUSES.includes(st)) throw new ValidationError(`Unknown status '${st}'`);
    const hours = Math.max(0, u.hours_spent ?? 0);
    if (st === "done" || pct >= 100) { st = "done"; pct = 100; }
    else if (pct > 0 && st === "todo") st = "in_progress";
    await this.tasks.update(taskId, { status: st, percent_complete: pct, actual_hours: t.actual_hours + hours });
    await this.progress.create({ task_id: taskId, update_date: u.update_date ?? today(), status: st, percent_complete: pct, hours_spent: hours, note: u.note ?? "" });
    return this.taskService.getTask(taskId);
  }

  plannedPercent(t: Task, asOf: ISODate): number {
    if (!t.start_date || !t.end_date || asOf < t.start_date) return 0;
    if (asOf > t.end_date) return 100;
    const total = Math.max(1, countWorkdays(t.start_date, t.end_date));
    const elapsed = countWorkdays(t.start_date, addDays(asOf, -1));
    return Math.min(100, (elapsed / total) * 100);
  }

  async projectProgress(projectId: number, asOf: ISODate): Promise<ProgressSummary> {
    const tasks = await this.taskService.listTasks(projectId);
    const total = tasks.reduce((s, t) => s + t.estimated_hours, 0) || 1;
    let plannedH = 0, actualH = 0;
    const ms: Record<string, { hours: number; done: number; planned: number }> = {};
    const rows = tasks.map((t) => {
      const p = this.plannedPercent(t, asOf);
      plannedH += (t.estimated_hours * p) / 100;
      actualH += (t.estimated_hours * t.percent_complete) / 100;
      const m = (ms[t.milestone || "Unassigned"] ??= { hours: 0, done: 0, planned: 0 });
      m.hours += t.estimated_hours;
      m.done += (t.estimated_hours * t.percent_complete) / 100;
      m.planned += (t.estimated_hours * p) / 100;
      return { task_id: t.id, title: t.title, status: t.status, planned_pct: r1(p), actual_pct: r1(t.percent_complete),
               variance_pct: r1(t.percent_complete - p), is_critical: t.is_critical };
    });
    const plannedPct = (plannedH / total) * 100, actualPct = (actualH / total) * 100;
    return {
      as_of: asOf, planned_pct: r1(plannedPct), actual_pct: r1(actualPct),
      spi: plannedPct > 0 ? Math.round((actualPct / plannedPct) * 100) / 100 : 1.0,
      status_counts: Object.fromEntries(STATUSES.map((s) => [s, tasks.filter((t) => t.status === s).length])),
      tasks: rows,
      milestones: Object.fromEntries(Object.entries(ms).map(([k, v]) => [k, { progress_pct: r1((v.done / v.hours) * 100), planned_pct: r1((v.planned / v.hours) * 100) }])),
    };
  }
}
