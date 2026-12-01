/** SQLite connection + schema. The only module that knows the driver. */
import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, goal TEXT, brief TEXT,
  start_date TEXT NOT NULL, deadline TEXT NOT NULL,
  status TEXT DEFAULT 'planning',
  deliverables TEXT DEFAULT '[]', constraints TEXT DEFAULT '[]',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS members(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL, role TEXT NOT NULL,
  skills TEXT DEFAULT '[]', hours_per_week REAL DEFAULT 30
);
CREATE TABLE IF NOT EXISTS tasks(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  ref_key TEXT, title TEXT NOT NULL, description TEXT DEFAULT '',
  milestone TEXT DEFAULT '', role_required TEXT DEFAULT '',
  estimated_hours REAL NOT NULL, priority INTEGER DEFAULT 2,
  assignee_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  start_date TEXT, end_date TEXT,
  status TEXT DEFAULT 'todo', percent_complete REAL DEFAULT 0,
  actual_hours REAL DEFAULT 0, is_critical INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS dependencies(
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  depends_on_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  PRIMARY KEY(task_id, depends_on_id)
);
CREATE TABLE IF NOT EXISTS progress_updates(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  update_date TEXT NOT NULL, status TEXT NOT NULL,
  percent_complete REAL NOT NULL, hours_spent REAL DEFAULT 0, note TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS recruitment_jobs(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  analysis_json TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS recruitment_candidates(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  job_id INTEGER NOT NULL REFERENCES recruitment_jobs(id) ON DELETE CASCADE,
  candidate_name TEXT NOT NULL,
  resume_text TEXT NOT NULL,
  profile_json TEXT,
  assessment_json TEXT,
  review_status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_recruitment_jobs_project ON recruitment_jobs(project_id, id);
CREATE INDEX IF NOT EXISTS idx_recruitment_candidates_job ON recruitment_candidates(job_id, id);
CREATE TABLE IF NOT EXISTS risks(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
  category TEXT NOT NULL, severity TEXT NOT NULL,
  description TEXT NOT NULL, recommendation TEXT DEFAULT '', detected_on TEXT
);
CREATE TABLE IF NOT EXISTS session_items(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL, item_json TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_session_items ON session_items(session_id, id);
CREATE TABLE IF NOT EXISTS agent_logs(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER, agent TEXT, message TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
`;

export type Param = string | number | null;

export class Db {
  readonly conn: Database.Database;
  constructor(path = "data/pm.db") {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.conn = new Database(path);
    this.conn.pragma("foreign_keys = ON");
    this.conn.exec(SCHEMA);
  }
  /** INSERT/UPDATE/DELETE. Returns the new row id for inserts. */
  run(sql: string, ...params: Param[]): number {
    return Number(this.conn.prepare(sql).run(...params).lastInsertRowid);
  }
  all<T>(sql: string, ...params: Param[]): T[] {
    return this.conn.prepare(sql).all(...params) as T[];
  }
  get<T>(sql: string, ...params: Param[]): T | undefined {
    return this.conn.prepare(sql).get(...params) as T | undefined;
  }
  close(): void {
    this.conn.close();
  }
}
