import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultSettings, type Settings } from "../src/config";
import { buildServices } from "../src/container";
import { PMTools } from "../src/tools/pmTools";

export const memSettings = (over: Partial<Settings> = {}): Settings =>
  ({ ...defaultSettings, dbPath: ":memory:", reportsDir: join(mkdtempSync(join(tmpdir(), "pm-")), "reports"), ...over });

/** Mon 2026-01-05 -> Fri 2026-02-13 (6 weeks = 30 working days), 2 backend devs + 1 designer. */
export async function setup(over: Partial<Settings> = {}) {
  const settings = memSettings(over);
  const svc = buildServices(settings);
  const project = await svc.projects.createProject({ name: "Demo", start_date: "2026-01-05", deadline: "2026-02-13", goal: "demo" });
  await svc.projects.addMember(project.id, "Dev A", "Backend Developer");
  await svc.projects.addMember(project.id, "Dev B", "Backend Developer");
  await svc.projects.addMember(project.id, "Des", "UI/UX Designer");
  return { svc, project, settings, tools: new PMTools(svc, settings) };
}
