import type { Task } from "../models/schemas";
import type { TaskRepo } from "../repositories/repos";
import { NotFoundError, ValidationError } from "./errors";

export interface TaskSpec {
  title: string;
  estimated_hours: number;
  role_required?: string;
  description?: string;
  milestone?: string;
  priority?: number;
  ref_key?: string | null;
}

export class TaskService {
  constructor(private tasks: TaskRepo) {}

  createTask(projectId: number, s: TaskSpec): Task {
    if (!s.title.trim()) throw new ValidationError("Task title is required");
    if (!(s.estimated_hours > 0)) throw new ValidationError(`Task '${s.title}': estimated_hours must be positive`);
    const priority = [1, 2, 3].includes(s.priority ?? 2) ? s.priority ?? 2 : 2;
    return this.tasks.create({ ...s, title: s.title.trim(), project_id: projectId, priority });
  }
  createTasksBulk(projectId: number, specs: TaskSpec[]): Task[] {
    return specs.map((s) => this.createTask(projectId, s));
  }
  getTask(id: number): Task {
    const t = this.tasks.get(id);
    if (!t) throw new NotFoundError(`Task ${id} not found`);
    return t;
  }
  getByKey(projectId: number, key: string): Task {
    const t = this.tasks.getByKey(projectId, key);
    if (!t) throw new NotFoundError(`Task key '${key}' not found in project ${projectId}`);
    return t;
  }
  listTasks(projectId: number): Task[] {
    return this.tasks.listByProject(projectId);
  }
  updateTask(id: number, fields: Record<string, unknown>): Task {
    this.getTask(id);
    this.tasks.update(id, fields);
    return this.getTask(id);
  }
}
