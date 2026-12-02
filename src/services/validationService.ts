/** Plan realism checks. Output feeds the planner as feedback when the plan is not viable. */
import type { MemberRepo, ProjectRepo, TaskRepo } from "../repositories/repos.js";
import { addDays, countWorkdays } from "./calendar.js";
import type { DependencyService } from "./dependencyService.js";
import type { ResourceService } from "./resourceService.js";

export interface Issue { code: string; severity: "error" | "warning"; message: string }
export interface PlanValidation {
  valid: boolean; issues: Issue[];
  metrics: { total_hours?: number; total_capacity_hours?: number; project_end?: string | null; deadline?: string };
}

export function uncoveredDeliverables(
  deliverables: string[],
  tasks: Array<{ title: string; description: string }>,
): string[] {
  const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const taskText = tasks.map((task) => normalize(`${task.title} ${task.description}`));
  return deliverables.filter((deliverable) => {
    const phrase = normalize(deliverable);
    return phrase && !taskText.some((text) => text.includes(phrase));
  });
}

export class ValidationService {
  constructor(private projects: ProjectRepo, private tasks: TaskRepo, private members: MemberRepo,
              private resources: ResourceService, private deps: DependencyService) {}

  async validatePlan(projectId: number): Promise<PlanValidation> {
    const project = (await this.projects.get(projectId))!;
    const tasks = await this.tasks.listByProject(projectId);
    const issues: Issue[] = [];
    const add = (code: string, severity: Issue["severity"], message: string) => issues.push({ code, severity, message });

    if (!tasks.length) {
      add("NO_TASKS", "error", "The plan has no tasks.");
      return { valid: false, issues, metrics: {} };
    }
    for (const deliverable of uncoveredDeliverables(project.deliverables, tasks)) {
      add("DELIVERABLE_COVERAGE", "error",
        `Deliverable '${deliverable}' is not explicitly named in a task title or description.`);
    }
    if (await this.deps.hasCycle(projectId)) add("CYCLE", "error", "Dependency graph contains a cycle.");
    for (const t of tasks) {
      if (t.assignee_id === null) add("UNASSIGNED", "error", `Task '${t.title}' has no assignee.`);
      if (!t.end_date) add("UNSCHEDULED", "error", `Task '${t.title}' has no dates.`);
      if (t.estimated_hours > 80) add("TASK_TOO_LARGE", "warning", `Task '${t.title}' is ${t.estimated_hours.toFixed(0)}h; split into smaller tasks.`);
    }
    const wl = await this.resources.workload(projectId);
    for (const w of wl) {
      if (w.utilization_pct > 100)
        add("OVERLOAD", "error", `${w.name} (${w.role}) has ${w.assigned_hours}h assigned but only ${w.capacity_hours}h capacity (${w.utilization_pct}%). Reduce scope for this role.`);
      else if (w.task_count === 0) add("IDLE_MEMBER", "warning", `${w.name} (${w.role}) has no tasks.`);
    }
    const ends = tasks.map((t) => t.end_date).filter((d): d is string => !!d);
    const projectEnd = ends.length ? ends.reduce((a, b) => (a > b ? a : b)) : null;
    if (projectEnd && projectEnd > project.deadline) {
      const late = countWorkdays(addDays(project.deadline, 1), projectEnd);
      add("DEADLINE", "error", `Schedule ends ${projectEnd}, ${late} working days after the deadline ${project.deadline}. Cut scope or reduce sequential work.`);
    }
    const total = tasks.reduce((s, t) => s + t.estimated_hours, 0);
    const cap = wl.reduce((s, w) => s + w.capacity_hours, 0);
    return {
      valid: !issues.some((i) => i.severity === "error"), issues,
      metrics: { total_hours: Math.round(total * 10) / 10, total_capacity_hours: Math.round(cap * 10) / 10, project_end: projectEnd, deadline: project.deadline },
    };
  }
}
