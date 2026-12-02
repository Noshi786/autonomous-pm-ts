/** Collects report data and renders Markdown. The narrative text is supplied by the reporting agent. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ISODate, Risk } from "../models/schemas.js";
import type { MemberRepo, ProjectRepo, TaskRepo } from "../repositories/repos.js";
import type { ProgressService } from "./progressService.js";
import type { ResourceService } from "./resourceService.js";
import type { RiskService } from "./riskService.js";

export interface Narrative {
  executive_summary?: string; achievements?: string[]; concerns?: string[]; recommendations?: string[]; next_steps?: string[];
}
export type ReportData = Awaited<ReturnType<ReportService["buildReportData"]>>;

export class ReportService {
  constructor(private projects: ProjectRepo, private tasks: TaskRepo, private members: MemberRepo,
              private progress: ProgressService, private resources: ResourceService, private risks: RiskService) {}

  async buildReportData(projectId: number, asOf: ISODate) {
    const project = (await this.projects.get(projectId))!;
    const tasks = [...await this.tasks.listByProject(projectId)].sort((a, b) => (a.start_date ?? "9999").localeCompare(b.start_date ?? "9999") || a.id - b.id);
    const names = new Map((await this.members.listByProject(projectId)).map((m) => [m.id, m.name]));
    const prog = await this.progress.projectProgress(projectId, asOf);
    const rank: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
    const risks = [...await this.risks.listRisks(projectId)].sort((a, b) => rank[a.severity] - rank[b.severity]);
    const health = risks.some((r) => r.severity === "critical") ? "RED"
      : risks.some((r) => r.severity === "high") || prog.spi < 0.9 ? "AMBER" : "GREEN";
    return {
      project, as_of: asOf, health, progress: prog, workload: await this.resources.workload(projectId), risks,
      critical_path: tasks.filter((t) => t.is_critical).map((t) => t.title),
      tasks: tasks.map((t) => ({ id: t.id, title: t.title, milestone: t.milestone, assignee: names.get(t.assignee_id ?? -1) ?? "-",
        start: t.start_date ?? "-", end: t.end_date ?? "-", hours: t.estimated_hours, status: t.status, pct: t.percent_complete, critical: t.is_critical })),
    };
  }

  renderMarkdown(data: ReportData, n: Narrative = {}, recovery: string[] = [], earlierRisks: Risk[] = []): string {
    const p = data.project, g = data.progress, L: string[] = [];
    L.push(`# Status Report: ${p.name}`, "", `**As of:** ${data.as_of}  |  **Deadline:** ${p.deadline}  |  **Health:** ${data.health}`, "");
    L.push("## Executive summary", n.executive_summary || `Planned progress is ${g.planned_pct}% and actual progress is ${g.actual_pct}% (SPI ${g.spi}).`, "");
    L.push("## Progress", `- Planned: **${g.planned_pct}%**  |  Actual: **${g.actual_pct}%**  |  SPI: **${g.spi}**`,
      "- Tasks: " + Object.entries(g.status_counts).map(([k, v]) => `${k}=${v}`).join(", "), "");
    L.push("| Milestone | Planned % | Actual % |", "|---|---|---|");
    for (const [k, v] of Object.entries(g.milestones)) L.push(`| ${k} | ${v.planned_pct} | ${v.progress_pct} |`);
    if (n.achievements?.length) L.push("", "## Achievements", ...n.achievements.map((x) => `- ${x}`));
    if (n.concerns?.length) L.push("", "## Key concerns", ...n.concerns.map((x) => `- ${x}`));
    L.push("", "## Team workload", "| Member | Role | Tasks | Assigned h | Capacity h | Utilisation |", "|---|---|---|---|---|---|");
    for (const w of data.workload) L.push(`| ${w.name} | ${w.role} | ${w.task_count} | ${w.assigned_hours} | ${w.capacity_hours} | ${w.utilization_pct}% |`);
    L.push("", "## Critical path", data.critical_path.join(" -> ") || "n/a", "", "## Risks and delays");
    if (data.risks.length) {
      L.push("| Severity | Category | Description | Recommendation |", "|---|---|---|---|");
      for (const r of data.risks) L.push(`| ${r.severity.toUpperCase()} | ${r.category} | ${r.description} | ${r.recommendation || "-"} |`);
    } else L.push("No risks detected.");
    if (recovery.length) {
      L.push("", "## Recovery actions taken (schedule re-baselined)", ...recovery.map((x) => `- ${x}`));
      if (earlierRisks.length) L.push("", "Issues that triggered recovery:", ...earlierRisks.map((r) => `- [${r.severity}] ${r.description}`));
    }
    if (n.recommendations?.length) L.push("", "## Recommendations", ...n.recommendations.map((x) => `- ${x}`));
    if (n.next_steps?.length) L.push("", "## Next steps", ...n.next_steps.map((x) => `- ${x}`));
    L.push("", "## Schedule", "| # | Task | Milestone | Owner | Start | End | Hours | Status | % | CP |", "|---|---|---|---|---|---|---|---|---|---|");
    for (const t of data.tasks)
      L.push(`| ${t.id} | ${t.title} | ${t.milestone} | ${t.assignee} | ${t.start} | ${t.end} | ${t.hours.toFixed(0)} | ${t.status} | ${t.pct.toFixed(0)} | ${t.critical ? "*" : ""} |`);
    return L.join("\n") + "\n";
  }

  saveReport(markdown: string, reportsDir: string, projectId: number, asOf: string): string {
    mkdirSync(reportsDir, { recursive: true });
    const f = join(reportsDir, `project_${projectId}_report_${asOf}.md`);
    writeFileSync(f, markdown, "utf-8");
    return f;
  }
}
