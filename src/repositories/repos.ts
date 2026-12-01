/** CRUD only. No business rules live here. */
import type { Member, NewRisk, NewTask, ProgressUpdate, Project, Risk, Task } from "../models/schemas";
import { Db, type Param } from "./db";

const adapt = (v: unknown): Param => {
  if (typeof v === "boolean") return v ? 1 : 0;
  if (Array.isArray(v) || (v && typeof v === "object")) return JSON.stringify(v);
  return (v ?? null) as Param;
};

abstract class Base {
  protected abstract table: string;
  constructor(protected db: Db) {}
  update(id: number, fields: Record<string, unknown>): void {
    const keys = Object.keys(fields);
    if (!keys.length) return;
    this.db.run(
      `UPDATE ${this.table} SET ${keys.map((k) => `${k}=?`).join(", ")} WHERE id=?`,
      ...keys.map((k) => adapt(fields[k])),
      id,
    );
  }
}

export class ProjectRepo extends Base {
  protected table = "projects";
  private map = (r: any): Project => ({
    id: r.id, name: r.name, goal: r.goal ?? "", brief: r.brief ?? "", start_date: r.start_date,
    deadline: r.deadline, status: r.status, deliverables: JSON.parse(r.deliverables || "[]"),
    constraints: JSON.parse(r.constraints || "[]"),
  });
  create(p: Omit<Project, "id" | "status">): Project {
    const id = this.db.run(
      "INSERT INTO projects(name,goal,brief,start_date,deadline,deliverables,constraints) VALUES(?,?,?,?,?,?,?)",
      p.name, p.goal, p.brief, p.start_date, p.deadline, JSON.stringify(p.deliverables), JSON.stringify(p.constraints),
    );
    return this.get(id)!;
  }
  get(id: number): Project | undefined {
    const r = this.db.get<any>("SELECT * FROM projects WHERE id=?", id);
    return r ? this.map(r) : undefined;
  }
  list(): Project[] {
    return this.db.all<any>("SELECT * FROM projects ORDER BY id").map(this.map);
  }
}

export class MemberRepo extends Base {
  protected table = "members";
  private map = (r: any): Member => ({ ...r, skills: JSON.parse(r.skills || "[]") });
  create(m: Omit<Member, "id">): Member {
    const id = this.db.run(
      "INSERT INTO members(project_id,name,role,skills,hours_per_week) VALUES(?,?,?,?,?)",
      m.project_id, m.name, m.role, JSON.stringify(m.skills), m.hours_per_week,
    );
    return this.get(id)!;
  }
  get(id: number): Member | undefined {
    const r = this.db.get<any>("SELECT * FROM members WHERE id=?", id);
    return r ? this.map(r) : undefined;
  }
  listByProject(projectId: number): Member[] {
    return this.db.all<any>("SELECT * FROM members WHERE project_id=? ORDER BY id", projectId).map(this.map);
  }
}

export class TaskRepo extends Base {
  protected table = "tasks";
  private map = (r: any): Task => ({ ...r, is_critical: !!r.is_critical });
  create(t: NewTask): Task {
    const id = this.db.run(
      `INSERT INTO tasks(project_id,ref_key,title,description,milestone,role_required,estimated_hours,priority)
       VALUES(?,?,?,?,?,?,?,?)`,
      t.project_id, t.ref_key ?? null, t.title, t.description ?? "", t.milestone ?? "",
      t.role_required ?? "", t.estimated_hours, t.priority ?? 2,
    );
    return this.get(id)!;
  }
  get(id: number): Task | undefined {
    const r = this.db.get<any>("SELECT * FROM tasks WHERE id=?", id);
    return r ? this.map(r) : undefined;
  }
  getByKey(projectId: number, key: string): Task | undefined {
    const r = this.db.get<any>("SELECT * FROM tasks WHERE project_id=? AND ref_key=?", projectId, key);
    return r ? this.map(r) : undefined;
  }
  listByProject(projectId: number): Task[] {
    return this.db.all<any>("SELECT * FROM tasks WHERE project_id=? ORDER BY id", projectId).map(this.map);
  }
  deleteByProject(projectId: number): void {
    this.db.run("DELETE FROM tasks WHERE project_id=?", projectId);
  }
  addDependency(taskId: number, dependsOnId: number): void {
    this.db.run("INSERT OR IGNORE INTO dependencies(task_id,depends_on_id) VALUES(?,?)", taskId, dependsOnId);
  }
  listDependencies(projectId: number): Array<[number, number]> {
    return this.db
      .all<{ task_id: number; depends_on_id: number }>(
        `SELECT d.task_id, d.depends_on_id FROM dependencies d JOIN tasks t ON t.id=d.task_id
         WHERE t.project_id=? ORDER BY d.task_id, d.depends_on_id`, projectId)
      .map((r) => [r.task_id, r.depends_on_id]);
  }
}

export class ProgressRepo extends Base {
  protected table = "progress_updates";
  create(u: Omit<ProgressUpdate, "id">): ProgressUpdate {
    const id = this.db.run(
      "INSERT INTO progress_updates(task_id,update_date,status,percent_complete,hours_spent,note) VALUES(?,?,?,?,?,?)",
      u.task_id, u.update_date, u.status, u.percent_complete, u.hours_spent, u.note,
    );
    return { id, ...u };
  }
  listByTask(taskId: number): ProgressUpdate[] {
    return this.db.all<ProgressUpdate>("SELECT * FROM progress_updates WHERE task_id=? ORDER BY id", taskId);
  }
}

export class RiskRepo extends Base {
  protected table = "risks";
  create(r: NewRisk): Risk {
    const rec = r.recommendation ?? "";
    const id = this.db.run(
      "INSERT INTO risks(project_id,task_id,category,severity,description,recommendation,detected_on) VALUES(?,?,?,?,?,?,?)",
      r.project_id, r.task_id, r.category, r.severity, r.description, rec, r.detected_on,
    );
    return { id, ...r, recommendation: rec };
  }
  listByProject(projectId: number): Risk[] {
    return this.db.all<Risk>("SELECT * FROM risks WHERE project_id=? ORDER BY id", projectId);
  }
  deleteByProject(projectId: number): void {
    this.db.run("DELETE FROM risks WHERE project_id=?", projectId);
  }
}

export class LogRepo extends Base {
  protected table = "agent_logs";
  add(projectId: number | null, agent: string, message: string): void {
    this.db.run("INSERT INTO agent_logs(project_id,agent,message) VALUES(?,?,?)", projectId, agent, message);
  }
  listByProject(projectId: number) {
    return this.db.all<{ id: number; agent: string; message: string; created_at: string }>(
      "SELECT * FROM agent_logs WHERE project_id=? ORDER BY id", projectId);
  }
}

/** Conversation memory for agents (Agents SDK "sessions" / chat threads), stored in SQLite. */
export class SessionRepo extends Base {
  protected table = "session_items";
  add(sessionId: string, itemJson: string): void {
    this.db.run("INSERT INTO session_items(session_id,item_json) VALUES(?,?)", sessionId, itemJson);
  }
  /** Most recent `limit` items (all if omitted), in chronological order. */
  list(sessionId: string, limit?: number): string[] {
    const rows = limit
      ? this.db.all<{ item_json: string }>("SELECT item_json FROM (SELECT id,item_json FROM session_items WHERE session_id=? ORDER BY id DESC LIMIT ?) ORDER BY id", sessionId, limit)
      : this.db.all<{ item_json: string }>("SELECT item_json FROM session_items WHERE session_id=? ORDER BY id", sessionId);
    return rows.map((r) => r.item_json);
  }
  pop(sessionId: string): string | undefined {
    const r = this.db.get<{ id: number; item_json: string }>("SELECT id,item_json FROM session_items WHERE session_id=? ORDER BY id DESC LIMIT 1", sessionId);
    if (!r) return undefined;
    this.db.run("DELETE FROM session_items WHERE id=?", r.id);
    return r.item_json;
  }
  clear(sessionId: string): void {
    this.db.run("DELETE FROM session_items WHERE session_id=?", sessionId);
  }
  count(sessionId?: string): number {
    return (sessionId
      ? this.db.get<{ n: number }>("SELECT COUNT(*) n FROM session_items WHERE session_id=?", sessionId)
      : this.db.get<{ n: number }>("SELECT COUNT(*) n FROM session_items"))!.n;
  }
}
