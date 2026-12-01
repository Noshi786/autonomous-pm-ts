import type { LogRepo } from "../repositories/repos";

export class LogService {
  constructor(private logs: LogRepo) {}
  log(projectId: number | null, agent: string, message: string) {
    this.logs.add(projectId, agent, message);
  }
  listLogs(projectId: number) {
    return this.logs.listByProject(projectId);
  }
}
