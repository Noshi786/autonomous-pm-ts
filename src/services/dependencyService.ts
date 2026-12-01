/** Dependency graph logic: cycle prevention, topological order, critical path (CPM). */
import type { Task } from "../models/schemas";
import type { TaskRepo } from "../repositories/repos";
import { countWorkdays } from "./calendar";
import { ValidationError } from "./errors";
import type { TaskService } from "./taskService";

export interface CriticalPath {
  task_ids: number[];
  titles: string[];
  duration_workdays: number;
  slack: Record<number, number>;
}

export class DependencyService {
  constructor(private repo: TaskRepo, private taskService: TaskService, private defaultHpd: number) {}

  /** task_id -> set of task_ids it depends on. */
  graph(projectId: number): Map<number, Set<number>> {
    const g = new Map<number, Set<number>>();
    for (const t of this.repo.listByProject(projectId)) g.set(t.id, new Set());
    for (const [a, b] of this.repo.listDependencies(projectId)) g.get(a)!.add(b);
    return g;
  }

  listEdges(projectId: number): Array<{ task_id: number; depends_on_id: number }> {
    return [...this.graph(projectId)].flatMap(([taskId, prerequisites]) =>
      [...prerequisites].map((depends_on_id) => ({ task_id: taskId, depends_on_id })),
    );
  }

  wouldCreateCycle(projectId: number, taskId: number, dependsOnId: number): boolean {
    const g = this.graph(projectId);
    const stack = [dependsOnId];
    const seen = new Set<number>();
    while (stack.length) {
      const n = stack.pop()!;
      if (n === taskId) return true;
      if (seen.has(n)) continue;
      seen.add(n);
      stack.push(...(g.get(n) ?? []));
    }
    return false;
  }

  addDependency(taskId: number, dependsOnId: number): void {
    const t = this.taskService.getTask(taskId);
    const d = this.taskService.getTask(dependsOnId);
    if (t.project_id !== d.project_id) throw new ValidationError("Tasks belong to different projects");
    if (taskId === dependsOnId) throw new ValidationError("A task cannot depend on itself");
    if (this.wouldCreateCycle(t.project_id, taskId, dependsOnId))
      throw new ValidationError(`'${t.title}' -> '${d.title}' would create a circular dependency`);
    this.repo.addDependency(taskId, dependsOnId);
  }

  /** Validate every proposed (task_key, depends_on_key) pair; keep good ones, report bad ones. */
  addDependenciesByKeys(projectId: number, pairs: Array<[string, string]>) {
    let added = 0;
    const rejected: Array<{ task: string; depends_on: string; reason: string }> = [];
    for (const [tk, dk] of pairs) {
      try {
        const t = this.taskService.getByKey(projectId, tk);
        const d = this.taskService.getByKey(projectId, dk);
        this.addDependency(t.id, d.id);
        added++;
      } catch (e) {
        rejected.push({ task: tk, depends_on: dk, reason: (e as Error).message });
      }
    }
    return { added, rejected };
  }

  hasCycle(projectId: number): boolean {
    try {
      this.topologicalOrder(projectId);
      return false;
    } catch {
      return true;
    }
  }

  topologicalOrder(projectId: number): number[] {
    const g = this.graph(projectId);
    const indeg = new Map([...g].map(([n, d]) => [n, d.size]));
    const succ = new Map<number, number[]>();
    for (const [n, ds] of g) for (const d of ds) succ.set(d, [...(succ.get(d) ?? []), n]);
    const queue = [...indeg].filter(([, k]) => k === 0).map(([n]) => n).sort((a, b) => a - b);
    const order: number[] = [];
    while (queue.length) {
      const n = queue.shift()!;
      order.push(n);
      for (const s of [...(succ.get(n) ?? [])].sort((a, b) => a - b)) {
        indeg.set(s, indeg.get(s)! - 1);
        if (indeg.get(s) === 0) queue.push(s);
      }
    }
    if (order.length !== g.size) throw new ValidationError("Dependency graph contains a cycle");
    return order;
  }

  private duration(t: Task): number {
    if (t.start_date && t.end_date) return Math.max(1, countWorkdays(t.start_date, t.end_date));
    return Math.max(1, Math.ceil(t.estimated_hours / this.defaultHpd - 1e-9));
  }

  /** Classic CPM on durations (working days). Persists `is_critical` flags. */
  criticalPath(projectId: number, persist = true): CriticalPath {
    const tasks = new Map(this.repo.listByProject(projectId).map((t) => [t.id, t]));
    if (!tasks.size) return { task_ids: [], titles: [], duration_workdays: 0, slack: {} };
    const g = this.graph(projectId);
    const order = this.topologicalOrder(projectId);
    const dur = new Map([...tasks].map(([i, t]) => [i, this.duration(t)]));
    const ef = new Map<number, number>();
    for (const n of order) ef.set(n, dur.get(n)! + Math.max(0, ...[...g.get(n)!].map((d) => ef.get(d)!)));
    const total = Math.max(...ef.values());
    const succ = new Map<number, number[]>();
    for (const [n, ds] of g) for (const d of ds) succ.set(d, [...(succ.get(d) ?? []), n]);
    const lf = new Map<number, number>();
    for (const n of [...order].reverse()) {
      const nexts = succ.get(n) ?? [];
      lf.set(n, nexts.length ? Math.min(...nexts.map((s) => lf.get(s)! - dur.get(s)!)) : total);
    }
    const slack: Record<number, number> = {};
    for (const n of order) slack[n] = lf.get(n)! - ef.get(n)!;
    const critical = order.filter((n) => slack[n] === 0).sort((a, b) => ef.get(a)! - ef.get(b)!);
    if (persist) for (const n of order) this.repo.update(n, { is_critical: slack[n] === 0 });
    return { task_ids: critical, titles: critical.map((n) => tasks.get(n)!.title), duration_workdays: total, slack };
  }
}
