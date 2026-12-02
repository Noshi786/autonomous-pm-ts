import type { Task } from "../models/schemas.js";
import type { TaskRepo } from "../repositories/repos.js";
import { NotFoundError, ValidationError } from "./errors.js";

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

  async createTask(projectId: number, s: TaskSpec): Promise<Task> {
    if (!s.title.trim()) throw new ValidationError("Task title is required");
    if (!(s.estimated_hours > 0)) throw new ValidationError(`Task '${s.title}': estimated_hours must be positive`);
    const priority = [1, 2, 3].includes(s.priority ?? 2) ? s.priority ?? 2 : 2;
    return this.tasks.create({ ...s, title: s.title.trim(), project_id: projectId, priority });
  }
  async createTasksBulk(projectId: number, specs: TaskSpec[]): Promise<Task[]> {
    return Promise.all(specs.map((s) => this.createTask(projectId, s)));
  }
  async getTask(id: number): Promise<Task> {
    const t = await this.tasks.get(id);
    if (!t) throw new NotFoundError(`Task ${id} not found`);
    return t;
  }
  async getByKey(projectId: number, key: string): Promise<Task> {
    const t = await this.tasks.getByKey(projectId, key);
    if (!t) throw new NotFoundError(`Task key '${key}' not found in project ${projectId}`);
    return t;
  }
  listTasks(projectId: number): Promise<Task[]> {
    return this.tasks.listByProject(projectId);
  }
  async updateTask(id: number, fields: Record<string, unknown>): Promise<Task> {
    await this.getTask(id);
    await this.tasks.update(id, fields);
    return this.getTask(id);
  }
}
