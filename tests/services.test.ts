/** Business logic tested with NO LLM and NO LangGraph: plain TypeScript against libSQL. */
import { describe, expect, it } from "vitest";
import { rolesMatch } from "../src/services/resourceService";
import { setup } from "./helpers";

type Env = Awaited<ReturnType<typeof setup>>;
const mk = async (e: Env, key: string, hours: number, role = "Backend Developer", assignee?: number) => {
  const task = await e.svc.tasks.createTask(e.project.id, { title: key, estimated_hours: hours, role_required: role, ref_key: key });
  if (assignee) await e.svc.resources.assignTask(task.id, assignee);
  return task;
};

describe("services", () => {
  it("validates task creation", async () => {
    const e = await setup();
    await expect(e.svc.tasks.createTask(e.project.id, { title: "x", estimated_hours: 0 })).rejects.toThrow();
    await expect(e.svc.tasks.createTask(e.project.id, { title: " ", estimated_hours: 5 })).rejects.toThrow();
  });

  it("detects cycles", async () => {
    const e = await setup();
    const [a, b, c] = await Promise.all(["a", "b", "c"].map((key) => mk(e, key, 6)));
    await e.svc.deps.addDependency(b.id, a.id);
    await e.svc.deps.addDependency(c.id, b.id);
    await expect(e.svc.deps.addDependency(a.id, c.id)).rejects.toThrow(/circular/);
    await expect(e.svc.deps.addDependency(a.id, a.id)).rejects.toThrow();
    const res = await e.svc.deps.addDependenciesByKeys(e.project.id, [["a", "c"], ["a", "zzz"]]);
    expect(res.added).toBe(0);
    expect(res.rejected).toHaveLength(2);
    expect(await e.svc.deps.hasCycle(e.project.id)).toBe(false);
  });

  it("computes the critical path", async () => {
    const e = await setup();
    const [a, b, c, d] = await Promise.all([mk(e, "a", 12), mk(e, "b", 30), mk(e, "c", 6), mk(e, "d", 6)]);
    await e.svc.deps.addDependency(b.id, a.id);
    await e.svc.deps.addDependency(c.id, a.id);
    await e.svc.deps.addDependency(d.id, b.id);
    await e.svc.deps.addDependency(d.id, c.id);
    const cp = await e.svc.deps.criticalPath(e.project.id);
    expect(cp.titles).toEqual(["a", "b", "d"]);
    expect(cp.duration_workdays).toBe(8);
    expect((await e.svc.tasks.getTask(c.id)).is_critical).toBe(false);
    expect((await e.svc.tasks.getTask(b.id)).is_critical).toBe(true);
  });

  it("schedules respecting dependencies, resources and weekdays", async () => {
    const e = await setup();
    const m = (await e.svc.projects.listMembers(e.project.id))[0];
    const [a, b, c] = await Promise.all(["a", "b", "c"].map((key) => mk(e, key, 12, "Backend Developer", m.id)));
    await e.svc.deps.addDependency(c.id, a.id);
    const res = await e.svc.schedule.scheduleProject(e.project.id);
    const [ta, tb, tc] = await Promise.all([a, b, c].map((task) => e.svc.tasks.getTask(task.id)));
    expect(ta.start_date).toBe("2026-01-05");
    expect(tc.start_date! > ta.end_date!).toBe(true);
    const spans = [ta, tb, tc].map((task) => [task.start_date!, task.end_date!]).sort();
    for (let i = 0; i < 2; i++) expect(spans[i][1] < spans[i + 1][0]).toBe(true);
    expect(res.fits_deadline).toBe(true);
  });

  it("auto-assigns and rebalances", async () => {
    const e = await setup();
    const devs = (await e.svc.projects.listMembers(e.project.id)).slice(0, 2);
    for (let i = 0; i < 5; i++) await mk(e, `t${i}`, 40, "Backend Developer", devs[0].id);
    await mk(e, "u", 40);
    expect(await e.svc.resources.autoAssignUnassigned(e.project.id)).toBe(1);
    const max = async () => Math.max(...(await e.svc.resources.workload(e.project.id)).map((w) => w.utilization_pct));
    const before = await max();
    await e.svc.resources.rebalance(e.project.id);
    expect(await max()).toBeLessThan(before);
  });

  it("matches roles fuzzily", () => {
    expect(rolesMatch("Frontend Developer", "frontend")).toBe(true);
    expect(rolesMatch("UI/UX Designer", "UX designer")).toBe(true);
    expect(rolesMatch("Backend Developer", "UI/UX Designer")).toBe(false);
  });

  it("flags overload and deadline overrun", async () => {
    const e = await setup();
    const m = (await e.svc.projects.listMembers(e.project.id))[0];
    await mk(e, "big", 400, "Backend Developer", m.id);
    await e.svc.schedule.scheduleProject(e.project.id);
    const v = await e.svc.validation.validatePlan(e.project.id);
    const codes = v.issues.map((i) => i.code);
    expect(v.valid).toBe(false);
    expect(codes).toEqual(expect.arrayContaining(["OVERLOAD", "DEADLINE", "TASK_TOO_LARGE"]));
  });

  it("passes a reasonable plan", async () => {
    const e = await setup();
    const members = await e.svc.projects.listMembers(e.project.id);
    for (const [i, member] of members.entries()) await mk(e, `t${i}`, 36, member.role, member.id);
    await e.svc.schedule.scheduleProject(e.project.id);
    expect((await e.svc.validation.validatePlan(e.project.id)).valid).toBe(true);
  });

  it("requires every brief deliverable to be named in a task", async () => {
    const e = await setup();
    const project = await e.svc.projects.createProject({
      name: "Coverage check", start_date: "2026-01-05", deadline: "2026-02-13",
      deliverables: ["Candidate-requirement comparison engine", "Interview question generator"],
    });
    const member = await e.svc.projects.addMember(project.id, "Dev", "Backend Developer");
    const task = await e.svc.tasks.createTask(project.id, {
      title: "Build candidate comparison", description: "Implement the Candidate-requirement comparison engine.",
      estimated_hours: 8, role_required: member.role,
    });
    await e.svc.resources.assignTask(task.id, member.id);
    await e.svc.schedule.scheduleProject(project.id);

    expect((await e.svc.validation.validatePlan(project.id)).issues.filter((i) => i.code === "DELIVERABLE_COVERAGE"))
      .toEqual([expect.objectContaining({ message: expect.stringContaining("Interview question generator") })]);

    await e.svc.tasks.updateTask(task.id, {
      description: "Implement the Candidate-requirement comparison engine and Interview question generator.",
    });
    expect((await e.svc.validation.validatePlan(project.id)).issues.some((i) => i.code === "DELIVERABLE_COVERAGE")).toBe(false);
  });

  it("tracks planned vs actual progress", async () => {
    const e = await setup();
    const m = (await e.svc.projects.listMembers(e.project.id))[0];
    const task = await mk(e, "a", 30, "Backend Developer", m.id);
    await e.svc.schedule.scheduleProject(e.project.id);
    expect(Math.round(e.svc.progress.plannedPercent(await e.svc.tasks.getTask(task.id), "2026-01-07"))).toBe(40);
    await e.svc.progress.recordUpdate(task.id, { percent_complete: 20, hours_spent: 5 });
    const got = await e.svc.tasks.getTask(task.id);
    expect(got.status).toBe("in_progress");
    expect(got.actual_hours).toBe(5);
    await e.svc.progress.recordUpdate(task.id, { percent_complete: 100 });
    expect((await e.svc.tasks.getTask(task.id)).status).toBe("done");
    await expect(e.svc.progress.recordUpdate(task.id, { percent_complete: 150 })).rejects.toThrow();
  });

  it("flags an overdue critical-path task", async () => {
    const e = await setup();
    const m = (await e.svc.projects.listMembers(e.project.id))[0];
    const [a, b] = await Promise.all([mk(e, "a", 30, "Backend Developer", m.id), mk(e, "b", 30, "Backend Developer", m.id)]);
    await e.svc.deps.addDependency(b.id, a.id);
    await e.svc.schedule.scheduleProject(e.project.id);
    await e.svc.deps.criticalPath(e.project.id);
    await e.svc.progress.recordUpdate(a.id, { percent_complete: 30 });
    const risks = await e.svc.risks.detectRisks(e.project.id, "2026-01-16");
    expect(risks.some((r) => r.category === "overdue" && r.severity === "critical")).toBe(true);
    expect((await e.svc.risks.listRisks(e.project.id)).length).toBeGreaterThan(0);
  });

  it("re-schedules remaining work from a date", async () => {
    const e = await setup();
    const m = (await e.svc.projects.listMembers(e.project.id))[0];
    const task = await mk(e, "a", 30, "Backend Developer", m.id);
    await e.svc.schedule.scheduleProject(e.project.id);
    await e.svc.progress.recordUpdate(task.id, { percent_complete: 20 });
    const res = await e.svc.schedule.scheduleProject(e.project.id, "2026-01-19");
    expect((await e.svc.tasks.getTask(task.id)).end_date! >= "2026-01-19").toBe(true);
    expect(res.tasks_scheduled).toBe(1);
  });
});
