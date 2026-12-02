import type { LogRepo } from "../repositories/repos.js";

export class LogService {
  constructor(private logs: LogRepo) {}
  log(projectId: number | null, agent: string, message: string) {
    return this.logs.add(projectId, agent, message);
  }
  listLogs(projectId: number) {
    return this.logs.listByProject(projectId);
  }
}
