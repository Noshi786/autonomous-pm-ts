/** Domain models. Field names match the SQLite columns (snake_case) so JSON is identical to the Python version. */
export type ISODate = string; // "YYYY-MM-DD"
export type TaskStatus = "todo" | "in_progress" | "done" | "blocked";
export type Severity = "low" | "medium" | "high" | "critical";

export interface Project {
  id: number;
  name: string;
  goal: string;
  brief: string;
  start_date: ISODate;
  deadline: ISODate;
  status: string;
  deliverables: string[];
  constraints: string[];
}

export interface Member {
  id: number;
  project_id: number;
  name: string;
  role: string;
  skills: string[];
  hours_per_week: number;
}

export interface Task {
  id: number;
  project_id: number;
  ref_key: string | null; // planner key (T1, T2...) used to wire dependencies
  title: string;
  description: string;
  milestone: string;
  role_required: string;
  estimated_hours: number;
  priority: number; // 1 high, 2 normal, 3 low
  assignee_id: number | null;
  start_date: ISODate | null;
  end_date: ISODate | null;
  status: TaskStatus;
  percent_complete: number;
  actual_hours: number;
  is_critical: boolean;
}

export interface NewTask {
  project_id: number;
  title: string;
  estimated_hours: number;
  ref_key?: string | null;
  description?: string;
  milestone?: string;
  role_required?: string;
  priority?: number;
}

export interface ProgressUpdate {
  id: number;
  task_id: number;
  update_date: ISODate;
  status: TaskStatus;
  percent_complete: number;
  hours_spent: number;
  note: string;
}

export interface Risk {
  id: number;
  project_id: number;
  task_id: number | null;
  category: string;
  severity: Severity;
  description: string;
  recommendation: string;
  detected_on: ISODate | null;
}
export type NewRisk = Omit<Risk, "id" | "recommendation"> & { recommendation?: string };
