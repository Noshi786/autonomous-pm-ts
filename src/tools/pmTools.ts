/**
 * Tools layer: the ONLY thing agents may call. Thin, JSON-friendly wrappers over services.
 *   agent -> PMTools -> service -> repository -> libSQL
 * Every method takes/returns plain JSON-like values, so Phase 2 can expose them as OpenAI function tools,
 * MCP tools or REST endpoints without touching the services.
 */
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Settings } from "../config.js";
import type { Services } from "../container.js";
import type { TaskStatus } from "../models/schemas.js";
import { addDays, today } from "../services/calendar.js";
import type { Narrative, ReportData } from "../services/reportService.js";

export class PMTools {
  constructor(public s: Services, public settings: Settings) {}

  // --- project & team ---------------------------------------------------------
  async createProject(a: { name: string; goal: string; duration_weeks: number; brief: string; deliverables: string[]; constraints: string[]; start_date?: string | null }) {
    const start = a.start_date || today();
    const deadline = addDays(start, Math.max(1, a.duration_weeks) * 7 - 1);
    return this.s.projects.createProject({ name: a.name, goal: a.goal, brief: a.brief, start_date: start, deadline, deliverables: a.deliverables, constraints: a.constraints });
  }
  async addTeamMember(projectId: number, name: string, role: string, skills: string[], hoursPerWeek?: number | null) {
    const hrs = hoursPerWeek && hoursPerWeek > 0 ? hoursPerWeek : this.settings.defaultHoursPerWeek;
    return this.s.projects.addMember(projectId, name, role, skills, hrs);
  }
  getProject(projectId: number) {
    return this.s.projects.getProject(projectId);
  }
  async getCapacitySummary(projectId: number) {
    const p = await this.s.projects.getProject(projectId);
    const wl = await this.s.resources.workload(projectId);
    const roles = new Map<string, number>();
    for (const m of await this.s.projects.listMembers(projectId)) roles.set(m.role, (roles.get(m.role) ?? 0) + 1);
    return {
      start: p.start_date, deadline: p.deadline,
      roles: [...roles].map(([role, headcount]) => ({ role, headcount })),
      members: wl.map((w) => ({ name: w.name, role: w.role, capacity_hours: w.capacity_hours })),
      total_capacity_hours: Math.round(wl.reduce((s, w) => s + w.capacity_hours, 0) * 10) / 10,
    };
  }

  // --- planning ---------------------------------------------------------------
  async replacePlanTasks(projectId: number, tasks: Array<{ key: string; title: string; description?: string; milestone?: string; role_required?: string; estimated_hours: number; priority?: number }>) {
    await this.s.projects.clearPlan(projectId);
    const created = await this.s.tasks.createTasksBulk(projectId, tasks.map((t) => ({
      ref_key: t.key, title: t.title, description: t.description ?? "", milestone: t.milestone ?? "",
      role_required: t.role_required ?? "", estimated_hours: Number(t.estimated_hours), priority: Number(t.priority ?? 2) })));
    return { created: created.length };
  }
  listTasks(projectId: number) {
    return this.s.tasks.listTasks(projectId);
  }
  listMembers(projectId: number) {
    return this.s.projects.listMembers(projectId);
  }
  async assignByNames(projectId: number, assignments: Array<[string, string]>) {
    const byName = new Map((await this.s.projects.listMembers(projectId)).map((m) => [m.name.toLowerCase(), m]));
    let ok = 0;
    const unresolved: string[] = [];
    for (const [key, memberName] of assignments) {
      const m = byName.get(memberName.trim().toLowerCase());
      let task;
      try { task = await this.s.tasks.getByKey(projectId, key); } catch { unresolved.push(key); continue; }
      if (m) { await this.s.resources.assignTask(task.id, m.id); ok++; } else unresolved.push(key);
    }
    return { assigned: ok, unresolved };
  }
  async autoAssign(projectId: number) {
    return { auto_assigned: await this.s.resources.autoAssignUnassigned(projectId) };
  }
  async rebalance(projectId: number) {
    return { moves: await this.s.resources.rebalance(projectId) };
  }
  getWorkload(projectId: number) {
    return this.s.resources.workload(projectId);
  }
  addDependencies(projectId: number, pairs: Array<[string, string]>) {
    return this.s.deps.addDependenciesByKeys(projectId, pairs);
  }
  schedule(projectId: number, fromDate?: string) {
    return this.s.schedule.scheduleProject(projectId, fromDate);
  }
  async computeCriticalPath(projectId: number) {
    const cp = await this.s.deps.criticalPath(projectId);
    return { titles: cp.titles, duration_workdays: cp.duration_workdays };
  }
  validatePlan(projectId: number) {
    return this.s.validation.validatePlan(projectId);
  }

  // --- monitoring ---------------------------------------------------------------
  simulateProgress(projectId: number, asOf: string, seed = 7) {
    return this.s.simulation.simulate(projectId, asOf, seed);
  }
  recordProgress(taskId: number, a: { percent_complete?: number | null; status?: TaskStatus | null; hours_spent?: number; note?: string; update_date?: string | null } = {}) {
    return this.s.progress.recordUpdate(taskId, a);
  }
  getProgress(projectId: number, asOf: string) {
    return this.s.progress.projectProgress(projectId, asOf);
  }
  detectRisks(projectId: number, asOf: string) {
    return this.s.risks.detectRisks(projectId, asOf);
  }
  setRiskRecommendations(items: Array<{ risk_id: number; recommendation: string }>) {
    this.s.risks.setRecommendations(items);
  }
  listRisks(projectId: number) {
    return this.s.risks.listRisks(projectId);
  }
  /** Rebalance load and re-baseline the remaining work from `asOf`. */
  async recover(projectId: number, asOf: string) {
    const moves = await this.s.resources.rebalance(projectId);
    const sched = await this.s.schedule.scheduleProject(projectId, asOf);
    await this.s.deps.criticalPath(projectId);
    return { tasks_moved: moves, ...sched };
  }

  // --- reporting & logging ------------------------------------------------------
  buildReportData(projectId: number, asOf: string) {
    return this.s.reports.buildReportData(projectId, asOf);
  }
 renderAndSaveReport(data: ReportData, narrative: Narrative, recovery: string[], earlierRisks: import("../models/schemas.js").Risk[]) {
  const markdown = this.s.reports.renderMarkdown(data, narrative, recovery, earlierRisks);
  // Vercel's filesystem is read-only except /tmp, so write there when deployed.
  const dir = process.env.VERCEL ? join(tmpdir(), "reports") : this.settings.reportsDir;
  let path = "";
  try {
    path = this.s.reports.saveReport(markdown, dir, data.project.id, data.as_of);
  } catch (error) {
    // The report is still built from the database on demand, so a failed file save must not crash the run.
    console.warn("Could not save report file:", error instanceof Error ? error.message : error);
  }
  return { markdown, path };
 }}