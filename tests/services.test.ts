/** Business logic tested with NO LLM and NO LangGraph: plain TypeScript against in-memory SQLite. */
import { describe, expect, it } from "vitest";
import { rolesMatch } from "../src/services/resourceService";
import { setup } from "./helpers";

type Env = ReturnType<typeof setup>;
const mk = (e: Env, key: string, hours: number, role = "Backend Developer", assignee?: number) => {
  const t = e.svc.tasks.createTask(e.project.id, { title: key, estimated_hours: hours, role_required: role, ref_key: key });
  if (assignee) e.svc.resources.assignTask(t.id, assignee);
  return t;
};

describe("services", () => {
  it("validates task creation", () => {
    const e = setup();
    expect(() => e.svc.tasks.createTask(e.project.id, { title: "x", estimated_hours: 0 })).toThrow();
    expect(() => e.svc.tasks.createTask(e.project.id, { title: " ", estimated_hours: 5 })).toThrow();
  });

  it("detects cycles", () => {
    const e = setup();
    const [a, b, c] = ["a", "b", "c"].map((k) => mk(e, k, 6));
    e.svc.deps.addDependency(b.id, a.id);
    e.svc.deps.addDependency(c.id, b.id);
    expect(() => e.svc.deps.addDependency(a.id, c.id)).toThrow(/circular/);
    expect(() => e.svc.deps.addDependency(a.id, a.id)).toThrow();
    const res = e.svc.deps.addDependenciesByKeys(e.project.id, [["a", "c"], ["a", "zzz"]]);
    expect(res.added).toBe(0);
    expect(res.rejected).toHaveLength(2);
    expect(e.svc.deps.hasCycle(e.project.id)).toBe(false);
  });

  it("computes the critical path", () => {
    const e = setup();
    const [a, b, c, d] = [mk(e, "a", 12), mk(e, "b", 30), mk(e, "c", 6), mk(e, "d", 6)];
    e.svc.deps.addDependency(b.id, a.id);
    e.svc.deps.addDependency(c.id, a.id);
    e.svc.deps.addDependency(d.id, b.id);
    e.svc.deps.addDependency(d.id, c.id);
    const cp = e.svc.deps.criticalPath(e.project.id); // 6h/day: a=2d b=5d c=1d d=1d
    expect(cp.titles).toEqual(["a", "b", "d"]);
    expect(cp.duration_workdays).toBe(8);
    expect(e.svc.tasks.getTask(c.id).is_critical).toBe(false);
    expect(e.svc.tasks.getTask(b.id).is_critical).toBe(true);
  });

  it("schedules respecting dependencies, resources and weekdays", () => {
    const e = setup();
    const m = e.svc.projects.listMembers(e.project.id)[0];
    const [a, b, c] = ["a", "b", "c"].map((k) => mk(e, k, 12, "Backend Developer", m.id));
    e.svc.deps.addDependency(c.id, a.id);
    const res = e.svc.schedule.scheduleProject(e.project.id);
    const [ta, tb, tc] = [a, b, c].map((x) => e.svc.tasks.getTask(x.id));
    expect(ta.start_date).toBe("2026-01-05");
    expect(tc.start_date! > ta.end_date!).toBe(true);
    const spans = [ta, tb, tc].map((t) => [t.start_date!, t.end_date!]).sort();
    for (let i = 0; i < 2; i++) expect(spans[i][1] < spans[i + 1][0]).toBe(true); // never double-booked
    expect(res.fits_deadline).toBe(true);
  });

  it("auto-assigns and rebalances", () => {
    const e = setup();
    const devs = e.svc.projects.listMembers(e.project.id).slice(0, 2);
    for (let i = 0; i < 5; i++) mk(e, `t${i}`, 40, "Backend Developer", devs[0].id); // 200h on a 180h capacity
    mk(e, "u", 40);
    expect(e.svc.resources.autoAssignUnassigned(e.project.id)).toBe(1);
    const max = () => Math.max(...e.svc.resources.workload(e.project.id).map((w) => w.utilization_pct));
    const before = max();
    e.svc.resources.rebalance(e.project.id);
    expect(max()).toBeLessThan(before);
  });

  it("matches roles fuzzily", () => {
    expect(rolesMatch("Frontend Developer", "frontend")).toBe(true);
    expect(rolesMatch("UI/UX Designer", "UX designer")).toBe(true);
    expect(rolesMatch("Backend Developer", "UI/UX Designer")).toBe(false);
  });

  it("flags overload and deadline overrun", () => {
    const e = setup();
    const m = e.svc.projects.listMembers(e.project.id)[0];
    mk(e, "big", 400, "Backend Developer", m.id); // capacity is 180h
    e.svc.schedule.scheduleProject(e.project.id);
    const v = e.svc.validation.validatePlan(e.project.id);
    const codes = v.issues.map((i) => i.code);
    expect(v.valid).toBe(false);
    expect(codes).toEqual(expect.arrayContaining(["OVERLOAD", "DEADLINE", "TASK_TOO_LARGE"]));
  });

  it("passes a reasonable plan", () => {
    const e = setup();
    e.svc.projects.listMembers(e.project.id).forEach((m, i) => mk(e, `t${i}`, 36, m.role, m.id));
    e.svc.schedule.scheduleProject(e.project.id);
    expect(e.svc.validation.validatePlan(e.project.id).valid).toBe(true);
  });

  it("requires every brief deliverable to be named in a task", () => {
    const e = setup();
    const project = e.svc.projects.createProject({
      name: "Coverage check", start_date: "2026-01-05", deadline: "2026-02-13",
      deliverables: ["Candidate-requirement comparison engine", "Interview question generator"],
    });
    const member = e.svc.projects.addMember(project.id, "Dev", "Backend Developer");
    const task = e.svc.tasks.createTask(project.id, {
      title: "Build candidate comparison", description: "Implement the Candidate-requirement comparison engine.",
      estimated_hours: 8, role_required: member.role,
    });
    e.svc.resources.assignTask(task.id, member.id);
    e.svc.schedule.scheduleProject(project.id);

    expect(e.svc.validation.validatePlan(project.id).issues.filter((i) => i.code === "DELIVERABLE_COVERAGE"))
      .toEqual([expect.objectContaining({ message: expect.stringContaining("Interview question generator") })]);

    e.svc.tasks.updateTask(task.id, {
      description: "Implement the Candidate-requirement comparison engine and Interview question generator.",
    });
    expect(e.svc.validation.validatePlan(project.id).issues.some((i) => i.code === "DELIVERABLE_COVERAGE")).toBe(false);
  });

  it("tracks planned vs actual progress", () => {
    const e = setup();
    const m = e.svc.projects.listMembers(e.project.id)[0];
    const t = mk(e, "a", 30, "Backend Developer", m.id); // 5 working days from Jan 5
    e.svc.schedule.scheduleProject(e.project.id);
    expect(Math.round(e.svc.progress.plannedPercent(e.svc.tasks.getTask(t.id), "2026-01-07"))).toBe(40);
    e.svc.progress.recordUpdate(t.id, { percent_complete: 20, hours_spent: 5 });
    const got = e.svc.tasks.getTask(t.id);
    expect(got.status).toBe("in_progress");
    expect(got.actual_hours).toBe(5);
    e.svc.progress.recordUpdate(t.id, { percent_complete: 100 });
    expect(e.svc.tasks.getTask(t.id).status).toBe("done");
    expect(() => e.svc.progress.recordUpdate(t.id, { percent_complete: 150 })).toThrow();
  });

  it("flags an overdue critical-path task", () => {
    const e = setup();
    const m = e.svc.projects.listMembers(e.project.id)[0];
    const a = mk(e, "a", 30, "Backend Developer", m.id), b = mk(e, "b", 30, "Backend Developer", m.id);
    e.svc.deps.addDependency(b.id, a.id);
    e.svc.schedule.scheduleProject(e.project.id);
    e.svc.deps.criticalPath(e.project.id);
    e.svc.progress.recordUpdate(a.id, { percent_complete: 30 });
    const risks = e.svc.risks.detectRisks(e.project.id, "2026-01-16");
    expect(risks.some((r) => r.category === "overdue" && r.severity === "critical")).toBe(true);
    expect(e.svc.risks.listRisks(e.project.id).length).toBeGreaterThan(0);
  });

  it("re-schedules remaining work from a date", () => {
    const e = setup();
    const m = e.svc.projects.listMembers(e.project.id)[0];
    const a = mk(e, "a", 30, "Backend Developer", m.id);
    e.svc.schedule.scheduleProject(e.project.id);
    e.svc.progress.recordUpdate(a.id, { percent_complete: 20 });
    const res = e.svc.schedule.scheduleProject(e.project.id, "2026-01-19");
    expect(e.svc.tasks.getTask(a.id).end_date! >= "2026-01-19").toBe(true);
    expect(res.tasks_scheduled).toBe(1);
  });
});
