/** Wires repositories -> services. Phase 2 (API / MCP / UI) can reuse buildServices() as-is. */
import { type Settings, hoursPerDay } from "./config";
import { Db } from "./repositories/db";
import { LogRepo, MemberRepo, ProgressRepo, ProjectRepo, RiskRepo, SessionRepo, TaskRepo } from "./repositories/repos";
import { RecruitmentRepo } from "./repositories/recruitmentRepo";
import { DependencyService } from "./services/dependencyService";
import { LogService } from "./services/logService";
import { ProgressService } from "./services/progressService";
import { ProjectService } from "./services/projectService";
import { RecruitmentService } from "./services/recruitmentService";
import { ReportService } from "./services/reportService";
import { ResourceService } from "./services/resourceService";
import { RiskService } from "./services/riskService";
import { ScheduleService } from "./services/scheduleService";
import { SimulationService } from "./services/simulationService";
import { TaskService } from "./services/taskService";
import { ValidationService } from "./services/validationService";

export interface Services {
  db: Db; projects: ProjectService; tasks: TaskService; deps: DependencyService; resources: ResourceService;
  schedule: ScheduleService; validation: ValidationService; progress: ProgressService; risks: RiskService;
  reports: ReportService; simulation: SimulationService; recruitment: RecruitmentService; logs: LogService; sessions: SessionRepo;
}

export function buildServices(settings: Settings): Services {
  const db = new Db(settings.dbPath);
  const pRepo = new ProjectRepo(db), mRepo = new MemberRepo(db), tRepo = new TaskRepo(db);
  const prRepo = new ProgressRepo(db), rRepo = new RiskRepo(db), lRepo = new LogRepo(db);
  const recruitmentRepo = new RecruitmentRepo(db);
  const hpd = hoursPerDay(settings);

  const tasks = new TaskService(tRepo);
  const projects = new ProjectService(pRepo, mRepo, tRepo, rRepo);
  const recruitment = new RecruitmentService(projects, recruitmentRepo);
  const deps = new DependencyService(tRepo, tasks, hpd);
  const resources = new ResourceService(pRepo, mRepo, tRepo);
  const schedule = new ScheduleService(pRepo, tRepo, mRepo, hpd);
  const validation = new ValidationService(pRepo, tRepo, mRepo, resources, deps);
  const progress = new ProgressService(tRepo, tasks, prRepo);
  const risks = new RiskService(pRepo, tRepo, rRepo, progress, resources, schedule);
  const reports = new ReportService(pRepo, tRepo, mRepo, progress, resources, risks);
  const simulation = new SimulationService(tRepo, deps, progress);
  return {
    db, projects, tasks, deps, resources, schedule, validation, progress, risks, reports, simulation,
    recruitment, logs: new LogService(lRepo), sessions: new SessionRepo(db),
  };
}
