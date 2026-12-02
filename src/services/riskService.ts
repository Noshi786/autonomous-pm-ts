/** Deterministic delay / risk detection. The LLM only explains and recommends on top of this. */
import type { ISODate, NewRisk, Risk, Severity } from "../models/schemas.js";
import type { ProjectRepo, RiskRepo, TaskRepo } from "../repositories/repos.js";
import { addDays, countWorkdays } from "./calendar.js";
import type { ProgressService } from "./progressService.js";
import type { ResourceService } from "./resourceService.js";
import type { ScheduleService } from "./scheduleService.js";

export class RiskService {
  constructor(private projects: ProjectRepo, private tasks: TaskRepo, private risks: RiskRepo,
              private progress: ProgressService, private resources: ResourceService, private schedule: ScheduleService) {}

  async detectRisks(projectId: number, asOf: ISODate): Promise<Risk[]> {
    const tasks = new Map((await this.tasks.listByProject(projectId)).map((t) => [t.id, t]));
    const deps = new Map<number, number[]>([...tasks.keys()].map((i) => [i, []]));
    for (const [a, b] of await this.tasks.listDependencies(projectId)) deps.get(a)!.push(b);
    const prog = await this.progress.projectProgress(projectId, asOf);
    const found: NewRisk[] = [];
    const add = (category: string, severity: Severity, description: string, task_id: number | null = null) =>
      found.push({ project_id: projectId, task_id, category, severity, description, detected_on: asOf });

    for (const t of tasks.values()) {
      if (t.status === "done" || !t.start_date || !t.end_date) continue;
      const crit = t.is_critical;
      if (t.end_date < asOf) {
        const late = countWorkdays(addDays(t.end_date, 1), asOf);
        const sev: Severity = crit ? "critical" : late >= 3 ? "high" : "medium";
        add("overdue", sev, `'${t.title}' was due ${t.end_date} and is only ${t.percent_complete.toFixed(0)}% complete (${late} working days late)${crit ? " - ON THE CRITICAL PATH" : ""}.`, t.id);
      } else if (t.start_date <= asOf) {
        const blockers = deps.get(t.id)!.filter((d) => tasks.get(d)!.status !== "done").map((d) => tasks.get(d)!.title);
        const planned = this.progress.plannedPercent(t, asOf);
        if (t.status === "todo" && blockers.length)
          add("blocked", crit ? "high" : "medium", `'${t.title}' should have started on ${t.start_date} but is waiting on: ${blockers.join(", ")}.`, t.id);
        else if (planned - t.percent_complete >= 25)
          add("behind_schedule", crit ? "high" : "medium", `'${t.title}' is ${t.percent_complete.toFixed(0)}% complete vs ${planned.toFixed(0)}% planned.`, t.id);
      }
    }
    for (const w of await this.resources.remainingWorkload(projectId, asOf)) {
      if (w.utilization_pct > 100)
        add("overload", "high", `${w.name} has ${w.remaining_hours}h of remaining work but only ${w.remaining_capacity_hours}h capacity before the deadline.`);
      else if (w.utilization_pct > 85) add("overload", "medium", `${w.name} is at ${w.utilization_pct}% of remaining capacity.`);
    }
    const proj = await this.schedule.scheduleProject(projectId, asOf, false);
    if (!proj.fits_deadline)
      add("deadline", "critical", `Even with best-case rescheduling the project would finish on ${proj.project_end}, ${proj.overrun_workdays} working days after the deadline ${proj.deadline}.`);
    if (prog.planned_pct > 0 && prog.spi < 0.8)
      add("low_spi", "high", `Schedule performance index is ${prog.spi} (${prog.actual_pct}% actual vs ${prog.planned_pct}% planned).`);

    await this.risks.deleteByProject(projectId);
    return Promise.all(found.map((r) => this.risks.create(r)));
  }

  async setRecommendations(items: Array<{ risk_id: number; recommendation: string }>): Promise<void> {
    for (const it of items) await this.risks.update(it.risk_id, { recommendation: it.recommendation });
  }
  listRisks(projectId: number): Promise<Risk[]> {
    return this.risks.listByProject(projectId);
  }
}
