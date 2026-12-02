import type { Member, Project } from "../models/schemas.js";
import type { MemberRepo, ProjectRepo, RiskRepo, TaskRepo } from "../repositories/repos.js";
import { NotFoundError, ValidationError } from "./errors.js";

export class ProjectService {
  constructor(private projects: ProjectRepo, private members: MemberRepo, private tasks: TaskRepo, private risks: RiskRepo) {}

  async createProject(a: { name: string; start_date: string; deadline: string; goal?: string; brief?: string;
                     deliverables?: string[]; constraints?: string[] }): Promise<Project> {
    if (!a.name.trim()) throw new ValidationError("Project name is required");
    if (a.deadline <= a.start_date) throw new ValidationError("Deadline must be after the start date");
    return this.projects.create({
      name: a.name.trim(), goal: a.goal ?? "", brief: a.brief ?? "", start_date: a.start_date,
      deadline: a.deadline, deliverables: a.deliverables ?? [], constraints: a.constraints ?? [],
    });
  }
  async getProject(id: number): Promise<Project> {
    const p = await this.projects.get(id);
    if (!p) throw new NotFoundError(`Project ${id} not found`);
    return p;
  }
  listProjects(): Promise<Project[]> {
    return this.projects.list();
  }
  async addMember(projectId: number, name: string, role: string, skills: string[] = [], hoursPerWeek = 30): Promise<Member> {
    await this.getProject(projectId);
    if (hoursPerWeek <= 0) throw new ValidationError("hours_per_week must be positive");
    return this.members.create({ project_id: projectId, name, role, skills, hours_per_week: hoursPerWeek });
  }
  listMembers(projectId: number): Promise<Member[]> {
    return this.members.listByProject(projectId);
  }
  /** Remove tasks (cascades dependencies/progress) and risks, e.g. before a replan. */
  async clearPlan(projectId: number): Promise<void> {
    await this.tasks.deleteByProject(projectId);
    await this.risks.deleteByProject(projectId);
  }
}
