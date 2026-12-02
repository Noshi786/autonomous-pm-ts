/** Demo helper: fabricates plausible progress (with some delays) so monitoring has something to flag. */
import type { ISODate } from "../models/schemas.js";
import type { TaskRepo } from "../repositories/repos.js";
import type { DependencyService } from "./dependencyService.js";
import type { ProgressService } from "./progressService.js";

/** Small deterministic PRNG (mulberry32) so a given seed always gives the same demo. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class SimulationService {
  constructor(private tasks: TaskRepo, private deps: DependencyService, private progress: ProgressService) {}

  async simulate(projectId: number, asOf: ISODate, seed = 7, delayProbability = 0.3) {
    const rand = rng(seed);
    const uniform = (a: number, b: number) => a + (b - a) * rand();
    const byId = new Map((await this.tasks.listByProject(projectId)).map((t) => [t.id, t]));
    const graph = await this.deps.graph(projectId);
    const done = new Set<number>();
    let forced = false;
    const summary = { completed: 0, in_progress: 0, delayed: [] as string[], blocked: [] as string[] };
    for (const tid of await this.deps.topologicalOrder(projectId)) {
      const t = byId.get(tid)!;
      if (!t.start_date || t.start_date > asOf) continue;
      if ([...graph.get(tid)!].some((d) => !done.has(d))) { summary.blocked.push(t.title); continue; }
      let delayed = rand() < delayProbability;
      if (t.is_critical && !forced && t.end_date && t.end_date < asOf) { delayed = true; forced = true; } // guarantee one critical slip
      if (t.end_date! < asOf) {
        if (delayed) {
          const pct = [40, 55, 70, 85][Math.floor(rand() * 4)];
          await this.progress.recordUpdate(tid, { percent_complete: pct, status: "in_progress", hours_spent: (t.estimated_hours * pct) / 100 * 1.2, note: "simulated: behind plan", update_date: asOf });
          summary.delayed.push(t.title);
          summary.in_progress++;
        } else {
          await this.progress.recordUpdate(tid, { percent_complete: 100, status: "done", hours_spent: t.estimated_hours * uniform(0.9, 1.25), note: "simulated: completed", update_date: asOf });
          done.add(tid);
          summary.completed++;
        }
      } else {
        const planned = this.progress.plannedPercent(t, asOf);
        const pct = Math.min(95, Math.round(planned * uniform(0.6, 1.0) * (delayed ? 0.5 : 1)));
        if (pct > 0) {
          await this.progress.recordUpdate(tid, { percent_complete: pct, status: "in_progress", hours_spent: (t.estimated_hours * pct) / 100, note: "simulated: in progress", update_date: asOf });
          summary.in_progress++;
        }
      }
    }
    return summary;
  }
}
