/** Turns effort + dependencies + assignees into dates (resource-levelled list scheduling). */
import type { ISODate } from "../models/schemas.js";
import type { MemberRepo, ProjectRepo, TaskRepo } from "../repositories/repos.js";
import { addDays, addWorkdays, countWorkdays, maxDate, nextWorkday } from "./calendar.js";
import { NotFoundError, ValidationError } from "./errors.js";

export interface ScheduleResult {
  project_end: ISODate; deadline: ISODate; fits_deadline: boolean; overrun_workdays: number; tasks_scheduled: number;
}

export class ScheduleService {
  constructor(private projects: ProjectRepo, private tasks: TaskRepo, private members: MemberRepo, private defaultHpd: number) {}

  async scheduleProject(projectId: number, fromDate?: ISODate, persist = true): Promise<ScheduleResult> {
    const project = await this.projects.get(projectId);
    if (!project) throw new NotFoundError(`Project ${projectId} not found`);
    const tasks = new Map((await this.tasks.listByProject(projectId)).map((t) => [t.id, t]));
    if (!tasks.size) throw new ValidationError("Nothing to schedule: project has no tasks");
    const members = new Map((await this.members.listByProject(projectId)).map((m) => [m.id, m]));
    const deps = new Map<number, Set<number>>([...tasks.keys()].map((i) => [i, new Set<number>()]));
    for (const [a, b] of await this.tasks.listDependencies(projectId)) deps.get(a)!.add(b);

    const base = nextWorkday(maxDate(fromDate ?? project.start_date, project.start_date));
    const endDates = new Map<number, ISODate>();
    for (const t of tasks.values()) if (t.status === "done") endDates.set(t.id, t.end_date ?? addDays(base, -1));
    const pending = new Set([...tasks.values()].filter((t) => t.status !== "done").map((t) => t.id));

    const hpd = (assignee: number | null) => {
      const m = assignee !== null ? members.get(assignee) : undefined;
      return m && m.hours_per_week > 0 ? m.hours_per_week / 5 : this.defaultHpd;
    };
    const dur = new Map<number, number>();
    for (const i of pending) {
      const t = tasks.get(i)!;
      dur.set(i, Math.max(1, Math.ceil((t.estimated_hours * (1 - t.percent_complete / 100)) / hpd(t.assignee_id) - 1e-9)));
    }

    const succ = new Map<number, Set<number>>();
    for (const [n, ds] of deps) for (const d of ds) succ.set(d, (succ.get(d) ?? new Set()).add(n));
    const tail = new Map<number, number>();
    const tailLen = (n: number, visiting: Set<number> = new Set()): number => {
      if (visiting.has(n)) throw new ValidationError("Dependency graph contains a cycle");
      if (!tail.has(n)) {
        const next = [...(succ.get(n) ?? [])].filter((s) => pending.has(s)).map((s) => tailLen(s, new Set([...visiting, n])));
        tail.set(n, (dur.get(n) ?? 0) + Math.max(0, ...next));
      }
      return tail.get(n)!;
    };
    for (const n of pending) tailLen(n);

    const memberFree = new Map<number, ISODate>();
    const result = new Map<number, [ISODate, ISODate]>();
    const todo = new Set(pending);
    while (todo.size) {
      const ready = [...todo].filter((i) => [...deps.get(i)!].every((d) => endDates.has(d)));
      if (!ready.length) throw new ValidationError("Dependency graph contains a cycle");
      ready.sort((a, b) => tail.get(b)! - tail.get(a)! || tasks.get(a)!.priority - tasks.get(b)!.priority || a - b);
      const i = ready[0];
      const t = tasks.get(i)!;
      let earliest = base;
      for (const d of deps.get(i)!) earliest = maxDate(earliest, addDays(endDates.get(d)!, 1));
      if (t.assignee_id !== null && memberFree.has(t.assignee_id)) earliest = maxDate(earliest, memberFree.get(t.assignee_id)!);
      const start = nextWorkday(earliest);
      const end = addWorkdays(start, dur.get(i)! - 1);
      if (t.assignee_id !== null) memberFree.set(t.assignee_id, addDays(end, 1));
      endDates.set(i, end);
      result.set(i, [start, end]);
      todo.delete(i);
    }

    if (persist) {
      for (const [i, [s, e]] of result) {
        const t = tasks.get(i)!;
        const fields: Record<string, unknown> = { end_date: e };
        if (!(t.start_date && t.percent_complete > 0)) fields.start_date = s; // keep original start of started work
        await this.tasks.update(i, fields);
      }
    }
    const projectEnd = [...endDates.values()].reduce((a, b) => (a > b ? a : b));
    return {
      project_end: projectEnd, deadline: project.deadline, fits_deadline: projectEnd <= project.deadline,
      overrun_workdays: countWorkdays(addDays(project.deadline, 1), projectEnd), tasks_scheduled: result.size,
    };
  }
}
